"""ohmyPM에 열려 있는 카드와 결정. 봇이 자기 항목으로 옮기고 여기에 짝을 적는다. 원래 DB는 읽기만 한다."""

import contextlib
import json
import sqlite3
from pathlib import Path

from omapi import store
from omapi.migrate.move import OLD_HOME, MoveFailed

QUERIES = {
    "card": "SELECT id, title, note, status, due, created_at FROM cards WHERE project = ? AND status != 'done' ORDER BY id",
    "decision": "SELECT id, question AS title, options, recommendation, reason AS note, due, created_at FROM work_decisions "
                "WHERE project = ? AND status = 'open' ORDER BY id",
}


def left(project: str, old_home: Path = OLD_HOME) -> list[dict]:
    file = old_home / "ohmypm.db"
    if not file.is_file():
        raise MoveFailed(f"원래 DB가 없음: {file}")
    with contextlib.closing(store.open_db()) as db:
        moved = {(r["kind"], r["id"]) for r in db.execute("SELECT kind, id FROM moved_cards")}
    out = []
    with contextlib.closing(sqlite3.connect(f"{file.resolve().as_uri()}?mode=ro", uri=True)) as old:
        old.row_factory = sqlite3.Row
        for kind, query in QUERIES.items():
            for r in old.execute(query, (project,)):
                if (kind, r["id"]) not in moved:
                    row = {"kind": kind, **{k: r[k] for k in r.keys() if r[k]}}
                    if "options" in row:
                        row["options"] = json.loads(row["options"])
                    out.append(row)
    return out


def close(project: str, kind: str, number: int, item: str | None, why: str | None, at: str, old_home: Path = OLD_HOME) -> list[dict]:
    if bool(item) == bool(why):
        raise ValueError("옮긴 항목은 --item, 옮기지 않은 까닭은 --why로 하나만 적음")
    if not any(r["kind"] == kind and r["id"] == number for r in left(project, old_home)):
        raise ValueError(f"{project}에 열린 {kind} {number}이 없음")
    with contextlib.closing(store.open_db()) as db, db:
        db.execute("INSERT INTO moved_cards(kind, id, project, item, why, at) VALUES (?, ?, ?, ?, ?, ?)",
                   (kind, number, project, item, why, at))
    return left(project, old_home)
