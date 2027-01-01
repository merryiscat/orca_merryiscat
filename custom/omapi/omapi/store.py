"""커스텀 기록의 자리, 설정 파일, 오마피 기록 DB."""

import contextlib
import json
import os
import secrets
import sqlite3
from pathlib import Path

from omapi.records.lock import file_lock

WBS_DEFAULT = {"plan": "", "daily": 18_000_000, "reserve": 20, "human_daily": 5}
# 옮겨 온 줄은 원래 번호를 그대로 쓴다. 새 줄은 여기서 시작해 다시 옮겨도 겹치지 않는다.
FIRST_NEW_ID = 1_000_000
OWN_IDS = ("posts", "comments", "board_reactions", "board_sessions", "discussion_scores", "audits", "arch_ops")

SCHEMA = """
CREATE TABLE IF NOT EXISTS projects (path TEXT PRIMARY KEY, name TEXT NOT NULL, managed INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY, room TEXT NOT NULL, author TEXT NOT NULL, body TEXT NOT NULL,
  created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_messages_room ON messages(room, id);
CREATE TABLE IF NOT EXISTS posts (id INTEGER PRIMARY KEY AUTOINCREMENT, board TEXT NOT NULL DEFAULT 'daily', project TEXT,
  author TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, day TEXT, views INTEGER DEFAULT 0, likes INTEGER DEFAULT 0,
  dislikes INTEGER DEFAULT 0, session_id INTEGER, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL, author TEXT NOT NULL,
  body TEXT NOT NULL, parent_id INTEGER, likes INTEGER DEFAULT 0, dislikes INTEGER DEFAULT 0, session_id INTEGER,
  created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE INDEX IF NOT EXISTS idx_comments_post ON comments(post_id, id);
CREATE TABLE IF NOT EXISTS board_reactions (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id INTEGER, author TEXT NOT NULL,
  target TEXT NOT NULL, target_id INTEGER NOT NULL, kind TEXT NOT NULL, created_at TEXT DEFAULT (datetime('now','localtime')),
  UNIQUE(author, target, target_id, kind));
CREATE TABLE IF NOT EXISTS board_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, minutes INTEGER NOT NULL, status TEXT NOT NULL,
  phase TEXT, paths TEXT, stats TEXT, error TEXT, started_at TEXT, deadline_at TEXT NOT NULL, finished_at TEXT);
CREATE TABLE IF NOT EXISTS discussion_scores (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id INTEGER NOT NULL,
  project TEXT NOT NULL, name TEXT NOT NULL, posts INTEGER, comments INTEGER, views INTEGER, post_likes INTEGER,
  post_dislikes INTEGER, cmt_likes INTEGER, cmt_dislikes INTEGER, replies_received INTEGER, points INTEGER, total INTEGER,
  lesson TEXT, created_at TEXT, UNIQUE(session_id, project));
CREATE TABLE IF NOT EXISTS agent_profiles (project TEXT PRIMARY KEY, name TEXT, persona TEXT, points INTEGER, baseline INTEGER,
  held INTEGER, rewards TEXT, reward TEXT, wish TEXT, note TEXT, expertise TEXT, mentor_of TEXT, rest_until TEXT,
  updated_at TEXT);
CREATE TABLE IF NOT EXISTS lab_old (kind TEXT NOT NULL, id INTEGER NOT NULL, researcher TEXT NOT NULL, title TEXT NOT NULL,
  body TEXT, project TEXT, source_url TEXT, status TEXT, note_key TEXT, created_at TEXT, PRIMARY KEY (kind, id));
CREATE TABLE IF NOT EXISTS audits (id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT NOT NULL, kind TEXT NOT NULL,
  status TEXT NOT NULL, "trigger" TEXT, phase TEXT, summary TEXT, findings TEXT, error TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime')), finished_at TEXT);
CREATE TABLE IF NOT EXISTS cards_old (id INTEGER PRIMARY KEY, project TEXT NOT NULL, title TEXT NOT NULL, note TEXT,
  status TEXT NOT NULL, due TEXT, created_by TEXT, created_at TEXT, updated_at TEXT, done_at TEXT);
CREATE TABLE IF NOT EXISTS arch_ops (id INTEGER PRIMARY KEY AUTOINCREMENT, drawing_id TEXT NOT NULL, ops TEXT NOT NULL,
  status TEXT NOT NULL, created_at TEXT);
CREATE TABLE IF NOT EXISTS token_usage (id INTEGER PRIMARY KEY, project TEXT, task TEXT, model TEXT, input INTEGER,
  cache_write_5m INTEGER, cache_write_1h INTEGER, cache_read INTEGER, output INTEGER, weighted INTEGER, cost_usd REAL,
  at TEXT, call_id TEXT, origin TEXT);
CREATE TABLE IF NOT EXISTS decisions_old (id INTEGER PRIMARY KEY, project TEXT NOT NULL, key TEXT NOT NULL, source TEXT NOT NULL,
  name TEXT, question TEXT NOT NULL, options TEXT, recommendation TEXT, reason TEXT, impact TEXT, waits TEXT, due TEXT,
  status TEXT NOT NULL, answer TEXT, answered_at TEXT, applied_at TEXT, apply_note TEXT, attempt_id INTEGER, created_at TEXT,
  updated_at TEXT);
CREATE TABLE IF NOT EXISTS done (op TEXT PRIMARY KEY, project TEXT NOT NULL, by TEXT NOT NULL, summary TEXT NOT NULL,
  task TEXT, at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_done_project ON done(project, at);
CREATE TABLE IF NOT EXISTS weekly_missed (day TEXT NOT NULL, project TEXT NOT NULL, why TEXT NOT NULL, at TEXT NOT NULL,
  PRIMARY KEY (day, project));
CREATE TABLE IF NOT EXISTS audit_todo (project TEXT NOT NULL, kind TEXT NOT NULL, phase TEXT NOT NULL,
  PRIMARY KEY (project, kind));
CREATE TABLE IF NOT EXISTS moved_cards (kind TEXT NOT NULL, id INTEGER NOT NULL, project TEXT NOT NULL, item TEXT, why TEXT,
  at TEXT NOT NULL, PRIMARY KEY (kind, id));
CREATE TABLE IF NOT EXISTS search_misses (id INTEGER PRIMARY KEY AUTOINCREMENT, query TEXT NOT NULL, kind TEXT, at TEXT NOT NULL);
"""
# 목록을 처음 읽거나 차례를 적을 때 만든다. 관리에서 뺀 프로젝트의 줄도 지우지 않는다.
ORDER_TABLE = "CREATE TABLE IF NOT EXISTS project_order (path TEXT PRIMARY KEY, position INTEGER NOT NULL)"


class BrokenSettings(Exception):
    pass


def home() -> Path:
    return Path(os.environ.get("ORCA_CUSTOM_HOME") or Path.home() / ".local" / "share" / "orca-custom")


def omapi_dir() -> Path:
    return home() / "omapi"


def make_dir(path: Path) -> Path:
    path.mkdir(parents=True, exist_ok=True, mode=0o700)
    return path


def write_atomic(path: Path, text: str) -> None:
    tmp = path.with_name(f".{path.name}.{secrets.token_hex(6)}")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        with contextlib.suppress(OSError):
            tmp.unlink()
        raise


def open_db() -> sqlite3.Connection:
    make_dir(home())
    file = make_dir(omapi_dir()) / "omapi.db"
    fresh = not file.exists()
    db = sqlite3.connect(file, timeout=60)
    db.row_factory = sqlite3.Row
    if fresh:
        file.chmod(0o600)
    if db.execute("PRAGMA user_version").fetchone()[0] < 4:
        seeds = "".join(f"INSERT INTO sqlite_sequence(name, seq) SELECT '{t}', {FIRST_NEW_ID} WHERE NOT EXISTS "
                        f"(SELECT 1 FROM sqlite_sequence WHERE name = '{t}');\n" for t in OWN_IDS)
        db.executescript(f"BEGIN IMMEDIATE;\n{SCHEMA}\n{seeds}PRAGMA user_version = 4;\nCOMMIT;")
    return db


def read_json(name: str, empty):
    """없으면 empty, 깨졌으면 BrokenSettings. 깨진 설정을 빈 설정으로 보고 덮어쓰지 않기 위해서다."""
    try:
        got = json.loads((home() / name).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return empty
    except ValueError as e:
        raise BrokenSettings(f"{name}을 읽지 못함: {e}") from e
    if type(got) is not type(empty):
        raise BrokenSettings(f"{name}의 모양이 다름")
    return got


def update_json(name: str, empty, change) -> None:
    make_dir(home())
    with file_lock(home() / f".{name}.lock"):
        write_atomic(home() / name, json.dumps(change(read_json(name, empty)), ensure_ascii=False, indent=2) + "\n")


def all_projects() -> list[dict]:
    """설정에서 켜고 끈 것이 옮겨 온 목록보다 먼저다."""
    rows = {}
    if (omapi_dir() / "omapi.db").exists():
        with contextlib.closing(open_db()) as db:
            rows = {r["path"]: dict(r) for r in db.execute("SELECT path, name, managed FROM projects")}
    for p in read_json("settings.json", {}).get("projects") or []:
        if isinstance(p, dict) and isinstance(p.get("path"), str):
            old = rows.get(p["path"], {"managed": 1})
            rows[p["path"]] = {"path": p["path"], "name": p.get("name") or old.get("name") or Path(p["path"]).name,
                               "managed": int(p.get("managed", old["managed"]))}
    return sorted(rows.values(), key=lambda r: r["name"].lower())


def projects() -> list[dict]:
    """관리하는 프로젝트. 일정이 사람 확인 날짜를 이 차례로 나누므로, 목록의 차례를 바꿔도 여기는 이름 차례 그대로다."""
    return [r for r in all_projects() if r["managed"]]


def _places(db: sqlite3.Connection) -> list[str]:
    """자리를 받은 경로를 차례대로. 지금 관리하지 않는 프로젝트의 자리도 들어 있다."""
    if not db.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'project_order'").fetchone():
        return []
    return [r["path"] for r in db.execute("SELECT path FROM project_order ORDER BY position, path")]


def _orderable(first: list[str]) -> dict[str, dict]:
    """관리하는 프로젝트를 경로별로. 차례로 적을 수 없는 경로가 first에 있으면 ValueError."""
    by = {p["path"]: p for p in projects()}
    if strange := [path for path in first if path not in by]:
        raise ValueError("관리하는 프로젝트가 아님: " + ", ".join(strange))
    if len(set(first)) < len(first):
        raise ValueError("같은 프로젝트를 두 번 적음")
    return by


def put_order(first: list[str]) -> list[dict]:
    """적은 경로를 그 차례로 앞에 두고, 적지 않은 프로젝트는 그 뒤에 지금 차례대로 둔다. 자리가 없던 프로젝트는 맨 뒤 자리를
    받고, 관리하지 않는 프로젝트의 자리는 비워 둔다."""
    _orderable(first)  # 거절할 것은 DB를 만들거나 쓰기 잠금을 기다리기 전에 거절한다
    with contextlib.closing(open_db()) as db, db:
        db.execute("BEGIN IMMEDIATE")  # 프로젝트와 자리를 읽고 적는 사이에 다른 쓰기가 끼지 않게
        by = _orderable(first)
        places = _places(db)
        places += [path for path in by if path not in places]
        new = first + [path for path in places if path in by and path not in first]
        turn = iter(new)
        db.execute(ORDER_TABLE)
        db.executemany("INSERT OR REPLACE INTO project_order (path, position) VALUES (?, ?)",
                       [(next(turn) if path in by else path, i) for i, path in enumerate(places)])
        return [by[path] for path in new]


def projects_in_order() -> list[dict]:
    """관리하는 프로젝트를 목록에 보일 차례로. 처음 보이는 프로젝트는 여기서 맨 뒤 자리를 받고, 그 뒤로는 put_order만 차례를
    바꾼다. 모두 자리가 있으면 쓰기 잠금을 잡지 않는다."""
    managed = projects()
    if not managed:
        return []
    with contextlib.closing(open_db()) as db:
        place = {path: i for i, path in enumerate(_places(db))}
    if any(p["path"] not in place for p in managed):
        return put_order([])
    return sorted(managed, key=lambda p: place[p["path"]])


def wbs_settings() -> dict:
    return {**WBS_DEFAULT, **(read_json("settings.json", {}).get("wbs") or {})}
