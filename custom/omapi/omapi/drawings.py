"""아키텍처 그림. 그림 하나가 폴더 하나이고, 저장할 때마다 번호가 오른다."""

import base64
import contextlib
import json
import re
import secrets
import shutil
from datetime import datetime
from pathlib import Path

from omapi import paths, store
from omapi.records.journal import NotManaged
from omapi.records.lock import file_lock
from omapi.rules.drawings import EXPORT_DIR, STAGES

MAX_SCENE, MAX_PNG = 30 * 1024 * 1024, 15 * 1024 * 1024
_NAME = re.compile(r"[0-9A-Za-z가-힣_()\- ]{1,60}")


def _root() -> Path:
    return store.omapi_dir() / "arch"


def _folder(number: str) -> Path:
    if not re.fullmatch(r"[a-f0-9]{12}", number) or not (_root() / number / "meta.json").is_file():
        raise ValueError(f"그림 {number}이 없음")
    return _root() / number


def _meta(folder: Path) -> dict:
    return json.loads((folder / "meta.json").read_text(encoding="utf-8"))


def _put(folder: Path, meta: dict) -> None:
    meta["updated_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    store.write_atomic(folder / "meta.json", json.dumps(meta, ensure_ascii=False, indent=1))


def _managed(project: str) -> str:
    if project and project not in {p["path"] for p in store.projects()}:
        raise ValueError("관리하는 프로젝트가 아님")
    return project


def _scene(folder: Path) -> dict | None:
    with contextlib.suppress(FileNotFoundError):
        return json.loads((folder / "scene.excalidraw").read_text(encoding="utf-8"))
    return None


def screen(wanted: str | None) -> dict:
    found = []
    for file in _root().glob("*/meta.json"):
        with contextlib.suppress(OSError, ValueError):
            found.append(_meta(file.parent))
    found.sort(key=lambda m: m.get("updated_at") or "", reverse=True)
    one = next((m for m in found if m["id"] == wanted), found[0] if found else None)
    return {"projects": [{"path": p["path"], "name": p["name"]} for p in store.projects()],
            "drawings": [{"id": m["id"], "title": m["title"]} for m in found],
            "drawing": one and {"id": one["id"], "title": one["title"], "project": one.get("project") or "",
                                "version": one.get("version", 0), "scene": _scene(_root() / one["id"])}}


def new(title: str, project: str) -> dict:
    number = secrets.token_hex(6)
    folder = store.make_dir(_root() / number)
    _put(folder, {"id": number, "title": title.strip()[:80], "project": _managed(project), "version": 0,
                  "created_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S")})
    return {"id": number, "version": 0}


def save(number: str, version: int, given: dict) -> dict:
    """읽었을 때의 번호가 지금 번호와 다르면 다른 곳에서 먼저 저장한 것이라 덮지 않는다."""
    folder = _folder(number)
    with file_lock(folder / ".lock"):
        meta = _meta(folder)
        if meta.get("version", 0) != version:
            raise NotManaged("drawing_changed")
        if given.get("scene") is not None:
            text = json.dumps(given["scene"], ensure_ascii=False)
            if not isinstance(given["scene"], dict) or len(text.encode()) > MAX_SCENE:
                raise ValueError("그림이 아니거나 너무 큼")
            store.write_atomic(folder / "scene.excalidraw", text)
        if isinstance(given.get("title"), str) and given["title"].strip():
            meta["title"] = given["title"].strip()[:80]
        if isinstance(given.get("project"), str):
            meta["project"] = _managed(given["project"])
        meta["version"] = version + 1
        _put(folder, meta)
    return {"id": number, "version": version + 1}


def delete(number: str) -> dict:
    folder = _folder(number)
    trash = store.make_dir(store.omapi_dir() / "arch-deleted")
    shutil.move(folder, trash / f"{number}-{datetime.now():%Y%m%d%H%M%S}")
    return {"id": number}


def export(number: str, given: dict) -> dict:
    """그림과 원본을 프로젝트의 산출물 폴더에 쓴다. 다른 그림이 쓰는 이름은 덮지 않는다."""
    folder = _folder(number)
    meta, scene = _meta(folder), _scene(folder)
    stage, name, root = given.get("stage"), str(given.get("name") or "").strip(), given.get("project")
    png = base64.b64decode(given.get("png") or "", validate=True)
    if not root or not _managed(root) or stage not in STAGES or not _NAME.fullmatch(name):
        raise ValueError("프로젝트, 단계(plan·design), 이름(한글·영문·숫자·빈칸·_·-·괄호 60자까지)이 맞지 않음")
    if not png.startswith(b"\x89PNG\r\n\x1a\n") or len(png) > MAX_PNG or scene is None:
        raise ValueError("그림 파일이 아니거나 너무 큼")
    base = f"{EXPORT_DIR}/{stage}/{name}"
    before = meta.get("export") or {}
    mine = (before.get("stage"), before.get("name"), before.get("project", meta.get("project"))) == (stage, name, root)
    if not mine and paths.exists(Path(root), f"{base}.png"):
        raise NotManaged("name_taken")
    paths.write_bytes(Path(root), f"{base}.png", png, make_dirs=True)
    paths.write_text(Path(root), f"{base}.excalidraw", json.dumps({k: v for k, v in scene.items() if k != "ohmypm"},
                                                                 ensure_ascii=False, indent=1) + "\n")
    meta["export"] = {"stage": stage, "name": name, "project": root}
    _put(folder, meta)
    return {"path": f"{base}.png", "project": root}
