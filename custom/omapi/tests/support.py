import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
BIN = ROOT / "bin" / "omapi"

STATE = "# 지금 상태\n\n- 사람이 적은 줄\n\n# 막힌 것\n\n없음\n\n# 다음\n\n- 할 것\n"
HEAD = "<th>번호</th><th>단계</th><th>작업</th><th>할 일</th><th>산출물</th><th>먼저 할 작업</th><th>크기</th><th>상태</th><th>시작</th><th>끝</th>"


def wbs_page(*rows: str) -> str:
    return f'<!-- 손대면 안 되는 주석 -->\n<table id="wbs">\n<tr>{HEAD}</tr>\n' + "\n".join(rows) + "\n</table>\n"


def wbs_row(number: str, todo: str, state: str = "할 일") -> str:
    return (f"<tr><td>{number}</td><td>구현</td><td>일 {number}</td><td>{todo}</td><td>코드 &amp; 문서</td><td></td><td>보통</td>"
            f"<td><b>{state}</b></td><td></td><td></td></tr>")


class Case(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix="omapi-test-")
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.home = self.dir / "home"
        self.project = self.dir / "project"
        (self.project / "ohmypm").mkdir(parents=True)
        (self.project / "docs").mkdir()
        (self.project / "ohmypm" / "state.md").write_text(STATE, encoding="utf-8")
        old = os.environ.get("ORCA_CUSTOM_HOME")
        os.environ["ORCA_CUSTOM_HOME"] = str(self.home)
        self.addCleanup(lambda: os.environ.pop("ORCA_CUSTOM_HOME") if old is None else os.environ.update(ORCA_CUSTOM_HOME=old))

    def start(self, *args: str, **env: str) -> subprocess.Popen:
        return subprocess.Popen([str(BIN), *args, "--json"], env={**os.environ, **env}, text=True,
                                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

    def omapi(self, *args: str, **env: str) -> tuple[int, dict]:
        p = self.start(*args, **env)
        out, err = p.communicate(timeout=60)
        return p.returncode, json.loads(out) if out else {"stderr": err}

    def state(self) -> str:
        return (self.project / "ohmypm" / "state.md").read_text(encoding="utf-8")

    def git(self, *args: str, cwd: Path | None = None, env: dict | None = None) -> subprocess.CompletedProcess:
        return subprocess.run(["git", *args], cwd=cwd or self.project, env={**os.environ, **(env or {})}, text=True,
                              capture_output=True)
