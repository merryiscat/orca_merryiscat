"""파일 잠금. 잡은 프로그램이 죽으면 운영체제가 풀어 주어 다음 프로그램이 넘겨받는다."""

import contextlib
import fcntl
import json
import os
import time
from datetime import datetime
from pathlib import Path

WAIT_SECONDS = 60.0


class LockTimeout(Exception):
    pass


def wait_seconds() -> float:
    return float(os.environ.get("OMAPI_LOCK_WAIT") or WAIT_SECONDS)


@contextlib.contextmanager
def file_lock(path: Path, wait: float | None = None):
    """잠금 파일은 지우지 않는다. 지우면 기다리던 둘이 서로 다른 파일을 잡을 수 있다."""
    fd = os.open(path, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    try:
        deadline = time.monotonic() + (wait_seconds() if wait is None else wait)
        while True:
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if time.monotonic() >= deadline:
                    raise LockTimeout(str(path)) from None
                time.sleep(0.05)
        os.ftruncate(fd, 0)
        os.pwrite(fd, json.dumps({"pid": os.getpid(), "at": datetime.now().astimezone().isoformat()}).encode(), 0)
        yield
    finally:
        os.close(fd)
