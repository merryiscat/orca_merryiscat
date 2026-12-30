"""게시판, 에이전트, 랩실."""

import contextlib
import re
from datetime import datetime
from pathlib import Path

from omapi import paths, store

ME = "나"
PAGE = 40
RESEARCHERS = {"models": "모델 연구원", "design": "디자인 연구원", "skills": "스킬 연구원"}
PRINCIPLES = "design-principles.md"
_DAY = re.compile(r"\d{4}-\d{2}-\d{2}")


def discussing() -> bool:
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    with contextlib.closing(store.open_db()) as db:
        return db.execute("SELECT 1 FROM board_sessions WHERE status IN ('running', 'stopping') AND deadline_at > ?",
                          (now,)).fetchone() is not None


def board(page: int, number: int | None) -> dict:
    """토론 중에는 글도 수도 내보내지 않는다."""
    if discussing():
        return {"live": True, "posts": [], "more": False, "post": None}
    with contextlib.closing(store.open_db()) as db:
        if number is not None:
            return {"live": False, "posts": [], "more": False, "post": _post(db, number)}
        rows = db.execute("SELECT p.id, p.title, p.author, p.project, COALESCE(p.day, substr(p.created_at, 1, 10)) AS date, "
                          "(SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comments FROM posts p "
                          "ORDER BY date DESC, p.id DESC LIMIT ? OFFSET ?", (PAGE + 1, (page - 1) * PAGE)).fetchall()
    return {"live": False, "posts": [dict(r) for r in rows[:PAGE]], "more": len(rows) > PAGE, "post": None}


def for_writer(number: int | None, by: str) -> dict:
    """토론하는 작업자가 읽는 글. 화면과 달리 토론 중에도 내보낸다."""
    with contextlib.closing(store.open_db()) as db:
        if number is not None:
            return {"post": _post(db, number)}
        rows = db.execute("SELECT id, title, author, COALESCE(day, substr(created_at, 1, 10)) AS date FROM posts "
                          "WHERE session_id = (SELECT MAX(id) FROM board_sessions) OR author = ? ORDER BY id DESC LIMIT ?", (by, PAGE))
        return {"posts": [dict(r) for r in rows]}


def _post(db, number: int) -> dict:
    row = db.execute("SELECT id, title, author, project, body, COALESCE(day, substr(created_at, 1, 10)) AS date, "
                     "COALESCE(likes, 0) AS likes FROM posts WHERE id = ?", (number,)).fetchone()
    if row is None:
        raise ValueError(f"게시글 {number}이 없음")
    mine = {(r["target"], r["target_id"]) for r in
            db.execute("SELECT target, target_id FROM board_reactions WHERE author = ? AND kind = 'like'", (ME,))}
    comments = db.execute("SELECT id, parent_id AS parent, author, body, substr(created_at, 1, 10) AS date, COALESCE(likes, 0) AS likes "
                          "FROM comments WHERE post_id = ? ORDER BY id", (number,))
    return {**dict(row), "liked": ("post", number) in mine,
            "comments": [{**dict(c), "liked": ("comment", c["id"]) in mine} for c in comments]}


def agents() -> dict:
    managed = store.projects()
    with contextlib.closing(store.open_db()) as db:
        got = {r["project"]: r for r in db.execute("SELECT project, points, note FROM agent_profiles")}
    rows = [{"path": p["path"], "name": p["name"], "points": got[p["path"]]["points"] or 0,
             "lessons": [x.strip() for x in re.split(r"\[\d\d-\d\d\]", got[p["path"]]["note"] or "") if x.strip()]} for p in managed if p["path"] in got]
    return {"rows": sorted(rows, key=lambda r: -r["points"])}


def _researchers(root: Path) -> list[dict]:
    names = RESEARCHERS | (store.read_json("settings.json", {}).get("researchers") or {})
    with contextlib.suppress(FileNotFoundError):
        names = {d.name: d.name for d in sorted((root / "notes").iterdir()) if d.is_dir()} | names
    return [{"id": i, "name": n} for i, n in names.items()]


def _entry(root: Path, file: Path, group: str) -> dict:
    with file.open(encoding="utf-8", errors="replace") as f:
        title = next((ln[2:].strip() for ln in f if ln.startswith("# ")), file.stem)
    m = _DAY.search(file.name)
    return {"path": file.relative_to(root).as_posix(), "title": title, "date": m.group(0) if m else "", "group": group}


def _documents(root: Path, who: str, kind: str) -> list[dict]:
    notes = root / "notes" / who
    if kind == "records":
        found = [(f, "record") for f in sorted(root.glob(f"{who}*.md"))]
    elif kind == "principles":
        found = [(f, "record") for f in (notes / PRINCIPLES, root / PRINCIPLES) if who == "design" and f.is_file()]
    else:
        found = [(f, "report") for f in sorted(notes.glob("*.md"), reverse=True) if f.name != PRINCIPLES]
        found += [(f, "weekly") for f in sorted((notes / "weekly").glob("*.md"), reverse=True)]
    return [_entry(root, f, group) for f, group in found if not paths.is_link(f)]


def lab(who: str | None, kind: str | None, wanted: str | None) -> dict:
    root, kind = store.omapi_dir() / "lab", kind or "notes"
    people = _researchers(root)
    who = who if who in {p["id"] for p in people} else "design"
    docs = _documents(root, who, kind)
    entry = next((d for d in docs if d["path"] == wanted), docs[0] if docs else None)
    body = (paths.read_text(root, entry["path"]) or "") if entry else ""
    return {"researchers": people, "researcher": who, "kind": kind, "docs": docs,
            "doc": {**entry, "body": re.sub(r"\A\s*# .*\n", "", body)} if entry else None}
