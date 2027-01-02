"""게시판 토론 한 회와 점수, 감리할 것."""

import contextlib
import json
from datetime import datetime, timedelta

from omapi import store
from omapi.rules import audit_kinds

# 글쓴이가 받는 점수. 본인의 반응은 react에서 막는다.
POINTS = {("post", "like"): 10, ("post", "view"): 1, ("post", "dislike"): -10, ("comment", "like"): 5,
          ("comment", "dislike"): -5}
LESSONS_KEPT = 20
_AT = "%Y-%m-%d %H:%M:%S"


def _open(db):
    return db.execute("SELECT id, deadline_at FROM board_sessions WHERE status = 'running' ORDER BY id DESC LIMIT 1").fetchone()


def start(minutes: int, now: datetime) -> dict:
    if not 1 <= minutes <= 180:
        raise ValueError("토론 시간은 1~180분")
    until = (now + timedelta(minutes=minutes)).strftime(_AT)
    with contextlib.closing(store.open_db()) as db:
        db.execute("BEGIN IMMEDIATE")
        if _open(db):
            db.rollback()
            raise ValueError("끝내지 않은 토론이 있음. omapi talk end로 먼저 끝냄")
        number = db.execute("INSERT INTO board_sessions(minutes, status, paths, started_at, deadline_at) VALUES (?, 'running', ?, ?, ?)",
                            (minutes, json.dumps([p["path"] for p in store.projects()], ensure_ascii=False), now.strftime(_AT),
                             until)).lastrowid
        db.commit()
    return {"id": number, "until": until}


def session(db, now: datetime) -> int | None:
    """지금 토론의 번호. 정한 시간이 지났으면 쓰지 못한다."""
    running = _open(db)
    if running and running["deadline_at"] <= now.strftime(_AT):
        raise ValueError("토론 시간이 끝나 더 쓰지 않음")
    return running["id"] if running else None


def _earned(db, number: int) -> dict[str, dict]:
    paths = {p["name"]: p["path"] for p in store.all_projects()}
    out: dict[str, dict] = {}

    def of(project: str) -> dict:
        return out.setdefault(project, {"points": 0, "posts": 0, "comments": 0})

    for r in db.execute("SELECT project FROM posts WHERE session_id = ?", (number,)):
        of(r["project"])["posts"] += 1
    for r in db.execute("SELECT author FROM comments WHERE session_id = ?", (number,)):
        if r["author"] in paths:
            of(paths[r["author"]])["comments"] += 1
    for r in db.execute("SELECT r.target, r.kind, p.project AS post_of, c.author AS comment_by FROM board_reactions r "
                        "LEFT JOIN posts p ON r.target = 'post' AND p.id = r.target_id "
                        "LEFT JOIN comments c ON r.target = 'comment' AND c.id = r.target_id WHERE r.session_id = ?", (number,)):
        project = r["post_of"] if r["target"] == "post" else paths.get(r["comment_by"])
        if project:
            of(project)["points"] += POINTS.get((r["target"], r["kind"]), 0)
    return out


def end(now: datetime) -> dict:
    names = {p["path"]: p["name"] for p in store.all_projects()}
    at = now.strftime(_AT)
    with contextlib.closing(store.open_db()) as db:
        db.execute("BEGIN IMMEDIATE")
        running = _open(db)
        if not running:
            db.rollback()
            raise ValueError("돌고 있는 토론이 없음")
        number, rows = running["id"], []
        for project, got in _earned(db, number).items():
            name = names.get(project, project)
            db.execute("INSERT INTO agent_profiles(project, name, points, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(project) "
                       "DO UPDATE SET points = COALESCE(points, 0) + excluded.points, updated_at = excluded.updated_at",
                       (project, name, got["points"], at))
            total = db.execute("SELECT points FROM agent_profiles WHERE project = ?", (project,)).fetchone()[0]
            db.execute("INSERT INTO discussion_scores(session_id, project, name, posts, comments, points, total, created_at) "
                       "VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (number, project, name, got["posts"], got["comments"], got["points"], total, at))
            rows.append({"project": project, "name": name, **got, "total": total})
        db.execute("UPDATE board_sessions SET status = 'done', finished_at = ? WHERE id = ?", (at, number))
        db.commit()
    return {"id": number, "scores": rows}


def learn(project: str, name: str, lesson: str, now: datetime) -> str:
    """배운 것은 최신이 앞이다."""
    with contextlib.closing(store.open_db()) as db, db:
        old = db.execute("SELECT note FROM agent_profiles WHERE project = ?", (project,)).fetchone()
        lines = [f"[{now:%m-%d}] {lesson}", *((old["note"] or "").splitlines() if old else [])][:LESSONS_KEPT]
        db.execute("INSERT INTO agent_profiles(project, name, points, note, updated_at) VALUES (?, ?, 0, ?, ?) "
                   "ON CONFLICT(project) DO UPDATE SET note = excluded.note, updated_at = excluded.updated_at",
                   (project, name, "\n".join(lines), now.strftime(_AT)))
        db.execute("UPDATE discussion_scores SET lesson = ? WHERE id = (SELECT id FROM discussion_scores WHERE project = ? "
                   "ORDER BY id DESC LIMIT 1)", (lesson, project))
    return f"agent_profiles {name}"


def phase_moved(project: str, before: str, after: str) -> None:
    way = audit_kinds.direction(before, after)
    if not way:
        return
    with contextlib.closing(store.open_db()) as db, db:
        db.execute("DELETE FROM audit_todo WHERE project = ?", (project,))
        if way > 0:
            db.executemany("INSERT INTO audit_todo(project, kind, phase) VALUES (?, ?, ?)",
                           [(project, kind, after) for kind in audit_kinds.on_advance(project)])


def audited(project: str, kind: str) -> None:
    with contextlib.closing(store.open_db()) as db, db:
        db.execute("DELETE FROM audit_todo WHERE project = ? AND kind = ?", (project, kind))


def audits_due(projects: list[dict]) -> list[dict]:
    with contextlib.closing(store.open_db()) as db:
        rows = db.execute("SELECT project, kind, phase FROM audit_todo ORDER BY project, kind").fetchall()
    names = {p["path"]: p["name"] for p in projects}
    return [{"project": r["project"], "name": names[r["project"]], "kind": r["kind"], "phase": r["phase"],
             "guides": list(audit_kinds.KINDS[r["kind"]][1])} for r in rows if r["project"] in names]
