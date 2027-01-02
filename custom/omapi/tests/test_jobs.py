"""토론의 마감과 점수, 단계가 넘어갈 때의 감리."""

import contextlib
import json
import os
import sqlite3

from support import Case


class Jobs(Case):
    def setUp(self):
        super().setUp()
        self.other = self.dir / "other"
        (self.other / "ohmypm").mkdir(parents=True)
        self.home.mkdir()
        (self.home / "settings.json").write_text(
            '{"projects": [' + ",".join(f'{{"path": "{p}", "name": "{p.name}", "managed": true}}'
                                        for p in (self.project, self.other)) + "]}", encoding="utf-8")

    def sql(self, *args):
        with contextlib.closing(sqlite3.connect(self.home / "omapi" / "omapi.db")) as db, db:
            return db.execute(*args).fetchall()

    def test_a_talk_scores_once_and_nothing_is_written_after_its_deadline(self):
        self.assertEqual(self.omapi("talk", "start", "--minutes", "10")[0], 0)
        self.assertEqual(self.omapi("talk", "start")[0], 2)
        post = self.omapi("board", "project", "본문", "--by", "project", "--title", "제목")[1]["written"][0].split()[1]
        self.omapi("board", "other", "댓글", "--by", "other", "--post", post)
        self.omapi("talk", "read", "--post", post, "--by", "other")
        self.omapi("board", "other", "--by", "other", "--post", post, "--react", "like")
        self.assertEqual(self.omapi("board", "project", "--by", "project", "--post", post, "--react", "like")[0], 2)
        self.sql("UPDATE board_sessions SET deadline_at = '2000-01-01 00:00:00'")
        self.assertEqual(self.omapi("board", "project", "늦은 글", "--by", "project", "--title", "늦음")[0], 2)
        self.assertEqual(self.omapi("board", "project", "사람 댓글", "--by", "나", "--post", post)[0], 0)
        scores = {s["name"]: s["points"] for s in self.omapi("talk", "end")[1]["scores"]}
        self.assertEqual(scores, {"project": 11, "other": 0})
        self.assertEqual(self.omapi("talk", "end")[0], 2)
        self.assertEqual(self.sql("SELECT points FROM agent_profiles WHERE name = 'project'"), [(11,)])

    def test_only_a_step_forward_asks_for_an_audit(self):
        self.omapi("stage", "project", "--to", "설계")
        self.assertEqual(self.omapi("missing", "audit")[1]["missing"], [])
        self.omapi("stage", "project", "--to", "구현")
        self.assertEqual([m["kind"] for m in self.omapi("missing", "audit")[1]["missing"]], ["deliverables"])
        self.omapi("audit", "project", "괜찮음", "--kind", "deliverables")
        self.assertEqual(self.omapi("missing", "audit")[1]["missing"], [])
        self.omapi("stage", "project", "--to", "테스트")
        self.omapi("stage", "project", "--to", "구현")
        self.assertEqual(self.omapi("missing", "audit")[1]["missing"], [])

    def test_scheduled_work_stops_where_the_persons_share_begins(self):
        fake = self.dir / "bin" / "orca"
        fake.parent.mkdir()
        path = f"{fake.parent}:{os.environ['PATH']}"

        def code(session: float, weekly: float, resets: int = 4102444800000) -> int:
            windows = {"session": {"usedPercent": session, "resetsAt": resets}, "weekly": {"usedPercent": weekly, "resetsAt": resets}}
            fake.write_text("#!/bin/sh\necho '" + json.dumps({"result": {"rateLimits": {"claude": windows}}}) + "'\n", encoding="utf-8")
            fake.chmod(0o755)
            return self.omapi("may-run", "weekly", PATH=path)[0]

        self.assertEqual([code(69, 0), code(70, 0), code(0, 89), code(0, 90)], [0, 1, 0, 1])
        self.assertEqual(code(100, 100, resets=1000), 0)
