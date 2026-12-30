"""남의 저장과 산출물을 덮는 일, 다른 프로그램을 끄는 일, 토론 중의 글이 새는 일을 막는지 본다."""

import base64
import json
import socket
import subprocess
import sys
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

    def test_board_says_nothing_while_discussing(self):
        self.omapi("board", str(self.project), "비밀 본문", "--by", "app", "--title", "비밀 제목")
        with store.open_db() as db:
            db.execute("INSERT INTO board_sessions(minutes, status, deadline_at) VALUES (30, 'running', '9999-01-01 00:00:00')")
        for item in ([], ["--item", "1000001"]):
            self.assertEqual(self.omapi("read", "board", *item)[1], {"live": True, "posts": [], "more": False, "post": None})


if __name__ == "__main__":
    unittest.main()
