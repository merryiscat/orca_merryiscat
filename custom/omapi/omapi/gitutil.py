"""git 실행 한 곳. 실패와 빈 결과를 가른다."""

import os
import subprocess
import threading
from dataclasses import dataclass

TIMEOUT = 30


class GitFailed(Exception):
    """git이 실패했거나 정한 시간을 넘겼다(git_lines)."""


@dataclass
class GitResult:
    code: int
    out: str
    err: str

    @property
    def ok(self) -> bool:
        return self.code == 0


def git(path: str, *args: str, timeout: int = TIMEOUT, hooks: bool = True, strip: bool = True) -> GitResult:
    """git 한 번. 실행 자체가 안 되면(없는 폴더·시간 초과) code=-1과 이유."""
    pre = [] if hooks else ["-c", "core.hooksPath=/dev/null"]
    try:
        r = subprocess.run(["git", *pre, *args], cwd=path, capture_output=True, text=True, timeout=timeout,
                           encoding="utf-8", errors="replace",
                           env={**os.environ, "GIT_TERMINAL_PROMPT": "0"})
    except (OSError, subprocess.TimeoutExpired) as e:
        return GitResult(-1, "", str(e))
    out = r.stdout or ""
    return GitResult(r.returncode, out.strip() if strip else out, (r.stderr or "").strip())


def git_lines(path: str, *args: str, timeout: int = TIMEOUT):
    """출력이 큰 git(이력의 커밋별 차이 등)을 한 줄씩 돌려준다 — 전부를 메모리에 올리지 않는다."""
    try:
        proc = subprocess.Popen(["git", *args], cwd=path, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                env={**os.environ, "GIT_TERMINAL_PROMPT": "0"})
    except OSError as e:
        raise GitFailed(str(e)) from e
    timer = threading.Timer(timeout, proc.kill)
    timer.start()
    try:
        for raw in proc.stdout:
            yield raw.decode("utf-8", errors="replace").rstrip("\n")
        code = proc.wait()
    finally:
        timer.cancel()
        if proc.poll() is None:
            proc.kill()
        proc.stdout.close()
        proc.wait()
    if code != 0:
        raise GitFailed(f"git이 실패했거나 {timeout}초를 넘김(코드 {code})")
