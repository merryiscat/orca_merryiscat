"""ohmyPM의 기록을 커스텀 기록으로 옮긴다. 원래 DB와 폴더는 읽기만 한다."""

import contextlib
import json
import shutil
import sqlite3
from pathlib import Path

from omapi import store

OLD_HOME = Path.home() / ".local" / "share" / "ohmypm"
OLD_CONFIG = Path.home() / ".config" / "ohmypm"

# (새 표, 새 칸, 원래 표에서 읽는 문장, 원래 표의 이름)
TABLES = [
    ("projects", "path, name, managed", "SELECT path, name, enabled FROM projects", "projects"),
    ("messages", "id, room, author, body, created_at", None, "messages"),
    ("posts", "id, board, project, author, title, body, day, views, likes, dislikes, session_id, created_at", None, "posts"),
    ("comments", "id, post_id, author, body, parent_id, likes, dislikes, session_id, created_at", None, "comments"),
    ("board_reactions", "id, session_id, author, target, target_id, kind, created_at", None, "board_reactions"),
    ("board_sessions", "id, minutes, status, phase, paths, stats, error, started_at, deadline_at, finished_at", None,
     "board_sessions"),
    ("discussion_scores", "id, session_id, project, name, posts, comments, views, post_likes, post_dislikes, cmt_likes, "
     "cmt_dislikes, replies_received, points, total, lesson, created_at", None, "discussion_scores"),
    ("agent_profiles", "project, name, persona, points, baseline, held, rewards, reward, wish, note, expertise, mentor_of, "
     "rest_until, updated_at", None, "agent_profiles"),
    ("lab_old", "kind, id, researcher, title, body, project, source_url, status, note_key, created_at",
     "SELECT 'proposal', id, researcher, title, body, target_project, source_url, status, note_key, created_at "
     "FROM lab_proposals", "lab_proposals"),
    ("lab_old", "kind, id, researcher, title, body, project, source_url, status, note_key, created_at",
     "SELECT 'request', id, researcher, topic, detail, NULL, NULL, status, note_key, created_at FROM lab_requests",
     "lab_requests"),
    ("audits", 'id, project, kind, status, "trigger", phase, summary, findings, error, created_at, finished_at', None,
     "audit_runs"),
    ("cards_old", "id, project, title, note, status, due, created_by, created_at, updated_at, done_at",
     "SELECT id, project, title, note, status, due, created_by, created_at, updated_at, done_at FROM cards "
     "WHERE status = 'done'", "cards(끝난 것)"),
    ("arch_ops", "id, drawing_id, ops, status, created_at", None, "arch_ops"),
    ("token_usage", "id, project, task, model, input, cache_write_5m, cache_write_1h, cache_read, output, weighted, cost_usd, "
     "at, call_id, origin", None, "token_usage"),
    ("decisions_old", "id, project, key, source, name, question, options, recommendation, reason, impact, waits, due, status, "
     "answer, answered_at, applied_at, apply_note, attempt_id, created_at, updated_at",
     "SELECT id, project, key, source, name, question, options, recommendation, reason, impact, waits, due, status, answer, "
     "answered_at, applied_at, apply_note, attempt_id, created_at, updated_at FROM work_decisions WHERE status != 'open'",
     "work_decisions(답한 것)"),
]
# 새 명령이 프로젝트를 더할 수 있는 표. 비우지 않고 옮겨 온 줄만 바꾼다.
SHARED = ("projects", "agent_profiles")
FOLDERS = [("lab-docs", "lab"), ("lab", "lab/state"), ("design_refs", "design_refs"), ("arch", "arch")]


class MoveFailed(Exception):
    pass


def _select(columns: str, query: str | None, old: str) -> str:
    return query or f"SELECT {columns} FROM {old}"


def _own(table: str) -> str:
    """옮겨 온 줄만 가리키는 조건. 새 명령이 적은 줄은 건드리지 않는다."""
    return f"id < {store.FIRST_NEW_ID}" if table in store.OWN_IDS else "1"


def _mine(new: sqlite3.Connection, table: str, columns: str, old: str, keys: set) -> list[tuple]:
    only = {"lab_proposals": "kind = 'proposal'", "lab_requests": "kind = 'request'"}.get(old, _own(table))
    rows = [tuple(r) for r in new.execute(f"SELECT {columns} FROM {table} WHERE {only}")]
    return [r for r in rows if r[0] in keys] if table in SHARED else rows


def _files(root: Path) -> dict[str, Path]:
    return {p.relative_to(root).as_posix(): p for p in sorted(root.rglob("*")) if p.is_file() and not p.is_symlink()}


def _same(a: Path, b: Path) -> bool:
    return b.is_file() and a.stat().st_size == b.stat().st_size and a.read_bytes() == b.read_bytes()


def _push_targets(config: Path, paths: dict[str, str]) -> dict[str, dict]:
    """사용자가 ohmyPM에서 이미 맡긴 푸시 목적지."""
    out = {}
    for f in sorted((config / "agents").glob("*/push.json")):
        got = json.loads(f.read_text(encoding="utf-8"))
        to = got.get("target")
        if to and f.parent.name in paths:
            out[paths[f.parent.name]] = {"url": to["url"], "branches": [to["branch"]],
                                         "waived": [w["id"] for w in got.get("waived") or []]}
    return out


def _researchers(config: Path) -> dict:
    """사용자가 더한 연구원의 이름."""
    with contextlib.suppress(FileNotFoundError):
        got = json.loads((config / "lab.json").read_text(encoding="utf-8")).get("researchers") or {}
        return {key: r["name"] for key, r in got.items() if r.get("name")}
    return {}


def move(run: bool = False, old_home: Path = OLD_HOME, old_config: Path = OLD_CONFIG) -> dict:
    """→ {run, ok, tables, files, settings, left}. run이 아니면 세기만 하고 아무것도 쓰지 않는다."""
    file = old_home / "ohmypm.db"
    if not file.is_file():
        raise MoveFailed(f"원래 DB가 없음: {file}")
    out = {"run": run, "ok": True, "tables": [], "files": [], "settings": {}, "left": {}}
    with contextlib.closing(sqlite3.connect(f"{file.resolve().as_uri()}?mode=ro", uri=True, isolation_level=None)) as old:
        old.execute("BEGIN")  # 옮기는 동안 ohmyPM이 써도 표끼리 같은 때의 것을 읽는다
        rows = [(t, c, name, [tuple(r) for r in old.execute(_select(c, q, name))]) for t, c, q, name in TABLES]
        ports = old.execute("SELECT id, project, port, label, start_cmd FROM ports ORDER BY id").fetchall()
        budget = old.execute("SELECT plan, daily, reserve, human_daily FROM wbs_settings WHERE id = 1").fetchone()
        out["left"] = {"열린 카드": old.execute("SELECT COUNT(*) FROM cards WHERE status != 'done'").fetchone()[0],
                       "열린 결정": old.execute("SELECT COUNT(*) FROM work_decisions WHERE status = 'open'").fetchone()[0]}
        old.execute("COMMIT")
    big = [name for t, _, name, got in rows if t in store.OWN_IDS and any(r[0] >= store.FIRST_NEW_ID for r in got)]
    if big:
        raise MoveFailed("번호가 너무 커서 새 기록과 겹침: " + ", ".join(big))
    names = {Path(r[0]).name: r[0] for r in rows[0][3]}
    push = _push_targets(old_config, names)
    if run:
        _write_tables(rows)
        _write_settings(ports, budget, push, _researchers(old_config))
    for table, columns, name, got in rows:
        line = {"from": name, "to": table, "before": len(got)}
        if run:
            with contextlib.closing(store.open_db()) as new:
                now = _mine(new, table, columns, name, {r[0] for r in got})
            line["after"], line["same"] = len(now), sorted(map(repr, now)) == sorted(map(repr, got))
            out["ok"] &= line["same"]
        out["tables"].append(line)
    for src, dst in FOLDERS:
        found = _files(old_home / src) if (old_home / src).is_dir() else {}
        line = {"from": src, "to": f"omapi/{dst}", "before": len(found)}
        if run:
            target = store.omapi_dir() / dst
            for rel, f in found.items():
                to = target / rel
                # 옮긴 뒤 새 명령이 고친 문서는 덮지 않는다
                if not to.exists() or f.stat().st_mtime_ns > to.stat().st_mtime_ns:
                    store.make_dir(to.parent)
                    shutil.copy2(f, to)
            line["after"] = sum((target / rel).is_file() for rel in found)
            line["same"] = line["after"] == len(found)
            line["edited"] = sum(not _same(f, target / rel) for rel, f in found.items())
            out["ok"] &= line["same"]
        out["files"].append(line)
    out["settings"] = {"서비스": len(ports), "하루 몫": int(budget is not None), "푸시 목적지": len(push)}
    if run:
        have = {s["id"] for s in store.read_json("services.json", [])}
        out["ok"] &= all(f"ohmypm-{p[0]}" in have for p in ports)
    return out


def _write_tables(rows: list) -> None:
    with contextlib.closing(store.open_db()) as new, new:
        new.execute("BEGIN IMMEDIATE")
        cleared = set()
        for table, columns, _, got in rows:
            if table not in cleared and table not in SHARED:
                new.execute(f"DELETE FROM {table} WHERE {_own(table)}")
                cleared.add(table)
            marks = ",".join("?" * len(columns.split(",")))
            new.executemany(f"INSERT OR REPLACE INTO {table} ({columns}) VALUES ({marks})", got)


def _write_settings(ports: list, budget: tuple | None, push: dict, researchers: dict) -> None:
    """이미 있는 값은 그대로 둔다. 옮긴 뒤 사용자가 바꾼 설정일 수 있다."""
    def services(have: list) -> list:
        ids = {s.get("id") for s in have}
        return have + [{"id": f"ohmypm-{i}", "project": project, "name": label or "", "port": port, "command": cmd or ""}
                       for i, project, port, label, cmd in ports if f"ohmypm-{i}" not in ids]

    def settings(have: dict) -> dict:
        if budget:
            have.setdefault("wbs", dict(zip(("plan", "daily", "reserve", "human_daily"), budget)))
        have["push"] = {**push, **(have.get("push") or {})}
        have["researchers"] = {**researchers, **(have.get("researchers") or {})}
        return have

    store.update_json("services.json", [], services)
    store.update_json("settings.json", {}, settings)
