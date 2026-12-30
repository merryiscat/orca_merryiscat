"""등록된 서비스 켜고 끄기. 등록된 명령만 셸 없이 띄우고, 화면에서 확인한 프로세스만 끈다."""

import contextlib
import os
import re
import shlex
import shutil
import signal
import socket
import subprocess
import time
from pathlib import Path

from omapi import store
from omapi.records.journal import NotManaged
from omapi.screens import ports

MARK = "OMAPI_SERVICE_PORT"
WAIT = 8.0
_SHELL = re.compile(r"[;&|<>`$()\n\r]")
_ASSIGN = re.compile(r"[A-Za-z_][A-Za-z0-9_]*=")


def _find(number: str) -> dict:
    got = next((s for s in store.read_json("services.json", []) if s.get("id") == number), None)
    if got is None or got.get("project") not in {p["path"] for p in store.projects()}:
        raise ValueError(f"등록된 서비스가 아님: {number}")
    return got


def _answers(port: int) -> bool:
    for host in ("127.0.0.1", "::1"):
        with contextlib.suppress(OSError), socket.create_connection((host, port), timeout=0.5):
            return True
    return False


def _split(command: str) -> tuple[list[str], dict[str, str]]:
    if _SHELL.search(command):
        raise ValueError("실행 명령에 셸 문법(; & | < > ` $ 괄호)을 쓸 수 없음")
    words, env = shlex.split(command), {}
    while words and _ASSIGN.match(words[0]):
        key, _, env[key] = words.pop(0).partition("=")
    if not words:
        raise ValueError("등록된 실행 명령이 없음")
    return words, env


def start(number: str) -> dict:
    service = _find(number)
    words, env = _split(service.get("command") or "")
    if _answers(service["port"]):
        raise NotManaged("이미 떠 있음")
    if "/" not in words[0]:
        words[0] = shutil.which(words[0]) or words[0]
    process = subprocess.Popen(words, cwd=service["project"], env={**os.environ, **env, MARK: str(service["port"])},
                               start_new_session=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    until = time.monotonic() + WAIT
    while time.monotonic() < until:
        if _answers(service["port"]):
            return {"id": number, "running": True}
        if process.poll():
            raise NotManaged(f"실행 명령이 끝나 버림(끝난 번호 {process.returncode})")
        time.sleep(0.2)
    return {"id": number, "running": False}


def _started_here(pid: int, port: int) -> bool:
    try:
        return f"{MARK}={port}".encode() in Path(f"/proc/{pid}/environ").read_bytes().split(b"\0")
    except OSError:
        return False


def stop(number: str, pid: int) -> dict:
    """pid는 방금 오르카가 그 포트에서 찾은 프로세스다."""
    service = _find(number)
    if not ports.inside(ports.folder_of(pid), service["project"]):
        raise NotManaged("이 프로젝트의 프로세스가 아님")
    group = os.getpgid(pid)
    whole = group != os.getpgrp() and (group == pid or _started_here(pid, service["port"]))
    for sign in (signal.SIGTERM, getattr(signal, "SIGKILL", signal.SIGTERM)):
        with contextlib.suppress(ProcessLookupError):
            os.killpg(group, sign) if whole else os.kill(pid, sign)
        until = time.monotonic() + WAIT / 2
        while time.monotonic() < until:
            if not _answers(service["port"]):
                return {"id": number, "running": False}
            time.sleep(0.1)
    raise NotManaged("종료하지 못함")
