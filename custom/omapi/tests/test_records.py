"""기록을 잃거나 깨뜨리는 일: 동시에 쓰기, 도중에 꺼짐, 사람이 적은 줄, 모양이 깨진 WBS."""

import contextlib
import signal
import time
import unittest
from unittest import mock

from support import STATE, Case, wbs_page, wbs_row

from omapi import paths, store
from omapi.records import journal
from omapi.records.lock import file_lock


class Records(Case):
    def test_concurrent_writes_all_stay(self):
        runs = [self.start("done", str(self.project), f"일 {i}", "--by", "봇") for i in range(8)]
        self.assertEqual([p.wait(60) for p in runs], [0] * 8)
        for p in runs:
            p.communicate()
        text = self.state()
        for i in range(8):
            self.assertEqual(text.count(f" 일 {i} (봇)"), 1)
        for line in ("- 사람이 적은 줄", "# 막힌 것\n\n없음", "# 다음\n\n- 할 것"):
            self.assertIn(line, text)

    def test_waiting_write_is_kept_and_written_by_the_next_one(self):
        with file_lock(self.project / "ohmypm" / ".omapi.lock"):
            code, got = self.omapi("state", str(self.project), "기다린 줄", OMAPI_LOCK_WAIT="0.2")
            self.assertEqual((code, got["later"]), (0, True))
            self.assertEqual(self.state(), STATE)
        self.omapi("state", str(self.project), "다음 줄")
        self.assertIn("- 사람이 적은 줄\n- 기다린 줄\n- 다음 줄\n", self.state())

    def test_killed_writer_leaves_a_whole_file_and_the_next_write_finishes_it(self):
        for delay in (0.03, 0.05, 0.07, 0.09, 0.12):
            p = self.start("done", str(self.project), f"꺼진 {delay}", "--by", "봇")
            time.sleep(delay)
            p.send_signal(signal.SIGKILL)
            p.communicate()
            self.assertTrue(self.state().endswith("# 다음\n\n- 할 것\n"))
        waiting = [f.read_text(encoding="utf-8") for f in journal.pending_dir(str(self.project)).glob("*.json")]
        code, _ = self.omapi("state", str(self.project), "이어 쓴 줄", OMAPI_LOCK_WAIT="5")
        self.assertEqual(code, 0)
        self.assertIn("- 이어 쓴 줄", self.state())
        self.assertEqual(list(journal.pending_dir(str(self.project)).glob("*.json")), [])
        self.assertTrue(all(self.state().count(f"꺼진 {d}") <= 1 for d in (0.03, 0.05, 0.07, 0.09, 0.12)), waiting)

    def test_edit_by_a_person_during_the_write_is_kept(self):
        real, calls = paths.read_bytes, []

        def read(root, rel):
            got = real(root, rel)
            calls.append(rel)
            if len(calls) == 1:
                (self.project / "ohmypm" / "state.md").write_text(STATE.replace("- 할 것", "- 사람이 바꾼 것"), encoding="utf-8")
            return got

        with mock.patch.object(paths, "read_bytes", read):
            journal.write(str(self.project), "state", section="now", body="- 새 줄", replace=False)
        self.assertIn("- 새 줄", self.state())
        self.assertIn("- 사람이 바꾼 것", self.state())

    def test_done_sets_only_that_task_and_leaves_human_checks_to_the_person(self):
        page = wbs_page(wbs_row("1", "확인: 됨"), wbs_row("2", "확인: 됨<br>사람 확인: 써 봄"), wbs_row("3", "확인: 됨"))
        file = self.project / "docs" / "wbs.html"
        file.write_text(page, encoding="utf-8")
        self.assertEqual(self.omapi("done", str(self.project), "첫 일", "--by", "봇", "--wbs", "1")[1]["state"], "완료")
        self.assertEqual(self.omapi("done", str(self.project), "둘째 일", "--by", "봇", "--wbs", "2")[1]["state"], "확인 대기")
        self.assertEqual(self.omapi("wbs", str(self.project), "--task", "2", "--state", "완료")[0], 3)
        old, new = page.split("\n"), file.read_text(encoding="utf-8").split("\n")
        self.assertEqual([i for i, (a, b) in enumerate(zip(old, new, strict=True)) if a != b], [3, 4])
        self.assertIn("<b>완료</b>", new[3])
        self.assertIn("<b>확인 대기</b>", new[4])

    def test_broken_wbs_is_reported_and_nothing_changes(self):
        page = wbs_page(wbs_row("1", "확인 줄 없음"), wbs_row("1", "확인: 번호가 겹침"))
        file = self.project / "docs" / "wbs.html"
        file.write_text(page, encoding="utf-8")
        code, got = self.omapi("wbs", str(self.project))
        self.assertEqual(code, 1)
        self.assertIn("겹치는 번호: 1", got["problems"])
        self.assertEqual(self.omapi("done", str(self.project), "일", "--by", "봇", "--wbs", "1")[0], 2)
        self.assertEqual((file.read_text(encoding="utf-8"), self.state()), (page, STATE))

    def test_linked_record_folder_is_not_followed(self):
        other = self.dir / "other"
        (self.project / "ohmypm").rename(other)
        (self.project / "ohmypm").symlink_to(other)
        self.assertEqual(self.omapi("state", str(self.project), "줄")[0], 3)
        self.assertEqual((other / "state.md").read_text(encoding="utf-8"), STATE)

    def test_secret_in_a_record_is_replaced(self):
        token, word = "ghp_" + "a1B2" * 9, "abc12345xyz"
        self.omapi("state", str(self.project), f"토큰은 {token} 이고 password='{word}'")
        self.assertNotIn(token, self.state())
        self.assertNotIn(word, self.state())

    def test_db_from_before_the_order_keeps_its_rows_and_starts_from_the_shown_order(self):
        def rows() -> list[str]:
            with contextlib.closing(store.open_db()) as db:
                return [line for line in db.iterdump() if "project_order" not in line]

        with contextlib.closing(store.open_db()) as db, db:
            db.executemany("INSERT INTO projects VALUES (?, ?, ?)", [("/p/b", "b", 1), ("/p/a", "A", 1), ("/p/off", "0", 0),
                                                                    ("/p/c", "c", 1)])
            db.execute("INSERT INTO done VALUES ('op', '/p/a', '봇', '한 일', '', '2026-12-31 10:00:00')")
        before = rows()
        self.assertEqual([p["path"] for p in self.omapi("read", "projects")[1]["projects"]], ["/p/a", "/p/b", "/p/c"])
        store.update_json("settings.json", {}, lambda s: {**s, "projects": [{"path": "/p/0", "name": "0", "managed": True}]})
        self.assertEqual([p["path"] for p in self.omapi("read", "projects")[1]["projects"]], ["/p/a", "/p/b", "/p/c", "/p/0"])
        self.assertEqual(rows(), before)


if __name__ == "__main__":
    unittest.main()
