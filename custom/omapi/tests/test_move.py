"""옮기다 기록을 잃는 일: 미리 보기가 쓰기, 원래 자료 바꾸기, 새 기록 덮기."""

import contextlib
import hashlib
import json
import sqlite3
import unittest
from pathlib import Path

from support import Case

from omapi import store
from omapi.migrate import move as moving


def old_schema(db: sqlite3.Connection) -> None:
    """옮길 때 읽는 칸만으로 ohmyPM의 표를 만든다."""
    columns = {name: cols for _, cols, query, name in moving.TABLES if query is None}
    columns |= {
        "projects": "path, name, enabled", "lab_requests": "id, researcher, topic, detail, status, note_key, created_at",
        "lab_proposals": "id, researcher, title, body, target_project, source_url, status, note_key, created_at",
        "cards": "id, project, title, note, status, due, created_by, created_at, updated_at, done_at",
        "work_decisions": next(c for t, c, _, _ in moving.TABLES if t == "decisions_old"),
        "ports": "id, project, port, label, start_cmd", "wbs_settings": "id, plan, daily, reserve, human_daily"}
    for name, cols in columns.items():
        db.execute(f"CREATE TABLE {name} ({cols})")
        names = [c.strip() for c in cols.split(",")]
        for n in (1, 2):
            values = [n if c == "id" else f"/{name}/{c}{n}" for c in names]
            db.execute(f"INSERT INTO {name} VALUES ({','.join('?' * len(names))})", values)
    db.execute("UPDATE cards SET status = 'done' WHERE id = 1")
    db.execute("UPDATE work_decisions SET status = 'open' WHERE id = 2")


class Move(Case):
    def setUp(self):
        super().setUp()
        self.old = self.dir / "old"
        (self.old / "lab-docs").mkdir(parents=True)
        (self.old / "lab-docs" / "skills.md").write_text("# 옛 문서\n", encoding="utf-8")
        with contextlib.closing(sqlite3.connect(self.old / "ohmypm.db")) as db, db:
            old_schema(db)

    def move(self, run: bool) -> dict:
        return moving.move(run, self.old, self.dir / "no-config")

    def fingerprint(self) -> dict[Path, str]:
        return {f: hashlib.sha256(f.read_bytes()).hexdigest() for f in self.old.rglob("*") if f.is_file()}

    def test_preview_writes_nothing(self):
        code, got = self.omapi("move", "--from", str(self.old), "--from-config", str(self.dir))
        self.assertEqual((code, got["run"], self.home.exists()), (0, False, False))

    def test_moving_twice_keeps_counts_content_and_the_source(self):
        before = self.fingerprint()
        first, second = self.move(True), self.move(True)
        self.assertEqual(first, second)
        self.assertTrue(first["ok"])
        self.assertEqual({t["from"]: (t["before"], t["after"]) for t in first["tables"]},
                         {t[3]: (1, 1) if "(" in t[3] else (2, 2) for t in moving.TABLES})
        self.assertEqual(first["left"], {"열린 카드": 1, "열린 결정": 1})
        self.assertEqual(self.fingerprint(), before)

    def test_records_made_after_the_move_survive_moving_again(self):
        self.move(True)
        self.omapi("board", str(self.project), "새 글", "--by", "봇", "--title", "제목")
        doc = store.omapi_dir() / "lab" / "skills.md"
        doc.write_text("# 고친 문서\n", encoding="utf-8")
        store.update_json("settings.json", {}, lambda s: {**s, "wbs": {"daily": 7}})
        order = [p["path"] for p in store.put_order(["/projects/path2"])]
        self.move(True)
        self.assertEqual(([p["path"] for p in store.projects_in_order()], order), (order, ["/projects/path2", "/projects/path1"]))
        with contextlib.closing(store.open_db()) as db:
            self.assertEqual([r[0] for r in db.execute("SELECT body FROM posts ORDER BY id DESC LIMIT 1")], ["새 글"])
        self.assertEqual(doc.read_text(encoding="utf-8"), "# 고친 문서\n")
        self.assertEqual(json.loads((self.home / "settings.json").read_text(encoding="utf-8"))["wbs"], {"daily": 7})


if __name__ == "__main__":
    unittest.main()
