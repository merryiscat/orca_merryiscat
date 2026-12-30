"""프로젝트 기록 쓰기.

쓸 내용을 pending/에 먼저 남기고, 잠금을 잡은 프로그램이 남은 것을 차례로 적은 뒤 지운다.
기다리다 넘기거나 도중에 꺼져도 다음 쓰기가 이어서 적는다. 그래서 적는 동작은 두 번 해도 결과가 같아야 한다.
"""

import contextlib
import hashlib
import json
import secrets
import time
from pathlib import Path

from omapi import paths, store
from omapi.records import project_files
from omapi.records.lock import LockTimeout, file_lock
from omapi.rules.progress import OHMYPM_DIR


class NotManaged(Exception):
    pass


class WriteFailed(Exception):
    pass


def pending_dir(project: str) -> Path:
    key = hashlib.sha256(str(Path(project).resolve()).encode()).hexdigest()[:12]
    return store.omapi_dir() / "pending" / f"{Path(project).name}-{key}"


def _drain(project: str, folder: Path, mine: str) -> dict | None:
    got = None
    for f in sorted(folder.glob("*.json")):
        op = json.loads(f.read_text(encoding="utf-8"))
        try:
            places = project_files.apply(project, op)
        except (ValueError, paths.UnsafePath) as e:
            # 적을 수 없는 하나가 뒤의 쓰기를 막지 않게 옆으로 치우고 까닭을 남긴다
            store.write_atomic(f.with_suffix(".failed"), json.dumps({**op, "error": str(e)}, ensure_ascii=False))
            f.unlink()
            if op["id"] == mine:
                raise WriteFailed(str(e)) from e
            continue
        f.unlink()
        if op["id"] == mine:
            got = {"written": places, "later": False}
    return got


def write(project: str, kind: str, **fields) -> dict:
    root = Path(project)
    if not paths.is_dir(root, OHMYPM_DIR):
        raise NotManaged(f"기록 폴더({OHMYPM_DIR}/)가 없음: {project}")
    folder = pending_dir(project)
    for d in (store.home(), store.omapi_dir(), folder.parent, folder):
        store.make_dir(d)
    op = {"id": secrets.token_hex(8), "kind": kind, **fields}
    file = folder / f"{time.time_ns()}-{op['id']}.json"
    store.write_atomic(file, json.dumps(op, ensure_ascii=False))
    try:
        # 잠금은 프로젝트 폴더에 둔다. ORCA_CUSTOM_HOME이 다른 프로그램끼리도 서로 기다린다.
        with file_lock(root / OHMYPM_DIR / ".omapi.lock"):
            got = _drain(project, folder, op["id"])
    except LockTimeout:
        return {"written": [], "later": True}
    if got:
        return got
    failed = file.with_suffix(".failed")
    if failed.exists():
        with contextlib.suppress(ValueError):
            raise WriteFailed(json.loads(failed.read_text(encoding="utf-8"))["error"])
    return {"written": project_files.places(op), "later": False}
