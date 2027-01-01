"""남의 저장과 산출물을 덮는 일, 다른 프로그램을 끄는 일, 토론 중의 글이 새는 일을 막는지 본다."""

import base64
import contextlib
import json
import socket
import subprocess
import sys
import time
import unittest

from support import Case

from omapi import drawings, services, store
from omapi.records.journal import NotManaged

PNG = base64.b64encode(b"\x89PNG\r\n\x1a\n0").decode()


class Screens(Case):
    def setUp(self):
        super().setUp()
        self.home.mkdir()
        self.set("settings.json", {"projects": [{"path": str(self.project), "name": "app", "managed": True}]})

    def set(self, name: str, value) -> None:
        (self.home / name).write_text(json.dumps(value), encoding="utf-8")

    def test_drawing_never_overwrites_someone_elses_work(self):
        number = drawings.new("a", str(self.project))["id"]
        self.assertEqual(drawings.save(number, 0, {"scene": {"elements": [1]}})["version"], 1)
        with self.assertRaises(NotManaged):
            drawings.save(number, 0, {"scene": {"elements": []}})
        self.assertEqual(drawings.screen(number)["drawing"]["scene"], {"elements": [1]})
        taken = self.project / "docs" / "arch" / "design" / "flow.png"
        taken.parent.mkdir(parents=True)
        taken.write_bytes(b"mine")
        with self.assertRaises(NotManaged):
            drawings.export(number, {"project": str(self.project), "stage": "design", "name": "flow", "png": PNG})
        self.assertEqual(taken.read_bytes(), b"mine")

    def test_service_stops_only_its_own_process(self):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        self.set("services.json", [{"id": "web", "project": str(self.project), "name": "", "port": port,
                                    "command": f"{sys.executable} -m http.server {port} --bind 127.0.0.1"}])
        other = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"], cwd=self.dir)
        self.addCleanup(lambda: (other.kill(), other.wait()))
        self.assertTrue(services.start("web")["running"])
        with self.assertRaises(NotManaged):
            services.stop("web", other.pid)
        self.assertIsNone(other.poll())
        found = subprocess.run(["pgrep", "-f", f"http.server {port}"], capture_output=True, text=True).stdout.split()
        self.assertFalse(services.stop("web", int(found[0]))["running"])

    def test_project_order_is_kept_and_a_wrong_path_changes_nothing(self):
        a, b, c, new = (str(self.dir / name) for name in ("a", "b", "c", "0"))
        listed = [{"path": b, "name": "b"}, {"path": a, "name": "A"}, {"path": c, "name": "c"},
                  {"path": str(self.project), "name": "off", "managed": False}]
        self.set("settings.json", {"projects": listed})

        def shown(screen: str = "projects") -> list[dict]:
            return self.omapi("read", screen, HOME=str(self.dir))[1]["sessions" if screen == "dashboard" else "projects"]

        before = shown()
        self.assertEqual([p["path"] for p in before], [a, b, c])
        self.assertEqual(self.omapi("order", c, a), (0, {"written": ["project_order"], "order": [c, a, b]}))
        for wrong in (str(self.project), str(self.dir / "none"), c):
            self.assertEqual(self.omapi("order", b, c, wrong)[0], 2)
        self.assertEqual(shown(), [before[2], before[0], before[1]])
        self.set("settings.json", {"projects": [*listed, {"path": new, "name": "0"}]})
        self.assertEqual([p["path"] for p in shown()], [c, a, b, new])
        self.assertEqual([p["path"] for p in shown("dashboard")], [c, a, b, new])

    def manage(self, *names: str, off: str = "", **renamed: str) -> None:
        self.set("settings.json", {"projects": [{"path": f"/p/{n}", "name": renamed.get(n, n), "managed": n != off} for n in names]})

    def shown(self) -> str:
        return "".join(p["path"][-1] for p in store.projects_in_order())

    def test_only_order_moves_a_project_once_it_was_shown(self):
        with contextlib.closing(store.open_db()) as db, db:  # 자리 없는 프로젝트가 있는, 고치기 전의 표
            db.execute("CREATE TABLE project_order (path TEXT PRIMARY KEY, position INTEGER NOT NULL)")
            db.executemany("INSERT INTO project_order VALUES (?, ?)", [("/p/m", 0), ("/p/b", 1)])
        self.manage("b", "m", "z", "y")
        self.assertEqual(self.shown(), "mbyz")
        self.manage("b", "m", "z", "y", "d", "c", z="0", m="zz")
        self.assertEqual(self.shown(), "mbyzcd")
        with contextlib.closing(store.open_db()) as db:
            db.execute("BEGIN IMMEDIATE")
            self.assertEqual(len(self.omapi("read", "projects")[1]["projects"]), 6)  # 적을 것이 없으면 쓰기를 기다리지 않는다

    def test_project_managed_again_returns_to_its_place(self):
        self.manage("a", "b", "c", "d")
        self.assertEqual(self.shown(), "abcd")
        for first, then in ((), "abcd"), (["/p/a"], "abcd"), (["/p/d", "/p/c"], "dbca"):
            self.manage("a", "b", "c", "d", off="b")
            if first:
                store.put_order(first)
            self.shown()
            self.manage("a", "b", "c", "d")
            self.assertEqual(self.shown(), then)

    def test_project_placed_while_an_order_waits_keeps_its_place(self):
        self.manage("a", "b", "gone")
        self.shown()
        self.manage("a", "b")
        with contextlib.closing(store.open_db()) as db, db:
            db.execute("BEGIN IMMEDIATE")
            waiting = self.start("order", "/p/b")
            time.sleep(1)
            self.assertIsNone(waiting.poll())
            self.manage("a", "b", "z")
            db.execute("INSERT INTO project_order VALUES ('/p/z', 3)")
        out, _ = waiting.communicate(timeout=60)
        self.assertEqual(json.loads(out)["order"], ["/p/b", "/p/a", "/p/z"])
        self.manage("a", "b", "z", "c", "gone")
        self.assertEqual([p["path"] for p in store.projects_in_order()], ["/p/b", "/p/a", "/p/gone", "/p/z", "/p/c"])

    def test_refused_order_makes_no_db_and_waits_for_no_writer(self):
        self.manage("a")
        refused = [str(self.project)], ["/p/a", "/p/a"]  # 폴더는 있지만 관리하지 않는 것, 같은 것을 두 번
        for wrong in refused:
            self.assertEqual(self.omapi("order", *wrong)[0], 2)
        self.assertEqual([p.name for p in self.home.iterdir()], ["settings.json"])
        with contextlib.closing(store.open_db()) as db:
            db.execute("BEGIN IMMEDIATE")
            for wrong in refused:
                order = self.start("order", *wrong)
                order.communicate(timeout=20)  # 잠금을 기다리면 60초가 걸린다
                self.assertEqual(order.returncode, 2)

    def test_board_says_nothing_while_discussing(self):
        self.omapi("board", str(self.project), "비밀 본문", "--by", "app", "--title", "비밀 제목")
        with store.open_db() as db:
            db.execute("INSERT INTO board_sessions(minutes, status, deadline_at) VALUES (30, 'running', '9999-01-01 00:00:00')")
        for item in ([], ["--item", "1000001"]):
            self.assertEqual(self.omapi("read", "board", *item)[1], {"live": True, "posts": [], "more": False, "post": None})


if __name__ == "__main__":
    unittest.main()
