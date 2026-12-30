"""게시판, 감리, 랩실, 전체 주간보고 적기."""

import contextlib
import json
import re
from datetime import datetime
from pathlib import Path

from omapi import store
from omapi.records import talks
from omapi.rules import audit_kinds

COUNTERS = {("post", "view"): "views", ("post", "like"): "likes", ("post", "dislike"): "dislikes",
            ("comment", "like"): "likes", ("comment", "dislike"): "dislikes"}
ME = "나"
FINDING_KEYS = {"title", "severity", "where", "why", "fix"}


def _insert(table: str, **values) -> int:
    with contextlib.closing(store.open_db()) as db, db:
        return db.execute(f"INSERT INTO {table} ({', '.join(values)}) VALUES ({', '.join('?' * len(values))})",
                          tuple(values.values())).lastrowid


def _exists(target: str, number: int) -> bool:
    with contextlib.closing(store.open_db()) as db:
        table = {"post": "posts", "comment": "comments"}[target]
        return db.execute(f"SELECT 1 FROM {table} WHERE id = ?", (number,)).fetchone() is not None


def _session(author: str) -> int | None:
    """사용자의 댓글과 반응은 토론 점수에 넣지 않고, 시간이 지나도 받는다."""
    if author == ME:
        return None
    with contextlib.closing(store.open_db()) as db:
        return talks.session(db, datetime.now())


def _is_own(target: str, number: int, author: str) -> bool:
    with contextlib.closing(store.open_db()) as db:
        return db.execute(f"SELECT author FROM {target}s WHERE id = ?", (number,)).fetchone()[0] == author


def add_post(project: str, author: str, title: str, body: str, day: str) -> str:
    return f"posts {_insert('posts', project=project, author=author, title=title, body=body, day=day, session_id=_session(author))}"


def add_comment(post: int, author: str, body: str, parent: int | None = None) -> str:
    if not _exists("post", post):
        raise ValueError(f"게시글 {post}이 없음")
    if parent is not None and not _exists("comment", parent):
        raise ValueError(f"댓글 {parent}이 없음")
    return f"comments {_insert('comments', post_id=post, author=author, body=body, parent_id=parent, session_id=_session(author))}"


def react(target: str, number: int, author: str, kind: str) -> str:
    """같은 사람이 같은 글에 같은 반응을 두 번 내면 한 번만 센다."""
    if not _exists(target, number):
        raise ValueError(f"{target} {number}이 없음")
    if author != ME and _is_own(target, number, author):
        raise ValueError("자기 글과 댓글에는 반응하지 않음")
    session = _session(author)
    column = COUNTERS[(target, kind)]
    with contextlib.closing(store.open_db()) as db, db:
        got = db.execute("INSERT OR IGNORE INTO board_reactions(author, target, target_id, kind, session_id) VALUES (?,?,?,?,?)",
                         (author, target, number, kind, session))
        if got.rowcount:
            db.execute(f"UPDATE {target}s SET {column} = COALESCE({column}, 0) + 1 WHERE id = ?", (number,))
    return f"{target}s {number}"


def check_findings(text: str) -> list[dict]:
    try:
        got = json.loads(text)
    except ValueError as e:
        raise ValueError(f"지적 목록이 JSON이 아님: {e}") from e
    if not isinstance(got, list) or not all(
            isinstance(f, dict) and f.get("title") and set(f) <= FINDING_KEYS and all(isinstance(v, str) for v in f.values())
            for f in got):
        raise ValueError("지적은 {title, severity, where, why, fix} 글의 목록이어야 함")
    return got


def add_audit(project: str, kind: str, phase: str, summary: str, findings: list[dict], at: str) -> str:
    if kind not in audit_kinds.KINDS:
        raise ValueError(f"감리 종류는 {', '.join(audit_kinds.KINDS)} 가운데 하나")
    number = _insert("audits", project=project, kind=kind, status="done", phase=phase, summary=summary,
                     findings=json.dumps(findings, ensure_ascii=False), created_at=at, finished_at=at)
    talks.audited(project, kind)
    return f"audits {number}"


def add_lab_note(researcher: str, title: str, body: str, day: str, weekly: bool) -> str:
    if not re.fullmatch(r"\w[\w-]*", researcher):
        raise ValueError(f"연구원 이름이 아님: {researcher}")
    slug = re.sub(r"[^\w]+", "-", title.lower()).strip("-")[:48]
    folder = store.omapi_dir() / "lab" / "notes" / researcher
    file = folder / "weekly" / f"weekly-{day}.md" if weekly else folder / f"{day}-{slug or 'note'}.md"
    store.make_dir(file.parent)
    store.write_atomic(file, f"# {title}\n\n{body}\n")
    return str(file)


def add_missed(project: str, why: str, day: str, at: str) -> str:
    with contextlib.closing(store.open_db()) as db, db:
        db.execute("INSERT OR REPLACE INTO weekly_missed(day, project, why, at) VALUES (?, ?, ?, ?)", (day, project, why, at))
    return f"weekly_missed {day}"


def missing(work: str, day: str, projects: list[dict]) -> list[str]:
    """그날의 몫이 없는 프로젝트."""
    if work == "weekly":
        def has(path: str) -> bool:
            with contextlib.suppress(OSError):
                text = (Path(path) / "ohmypm" / "weekly.md").read_text(encoding="utf-8", errors="replace")
                return re.search(rf"^## {re.escape(day)}\s*$", text, re.M) is not None
            return False
        return [p["name"] for p in projects if not has(p["path"])]
    with contextlib.closing(store.open_db()) as db:
        got = {r[0] for r in db.execute("SELECT DISTINCT project FROM posts WHERE day = ?", (day,))}
    return [p["name"] for p in projects if p["path"] not in got]
