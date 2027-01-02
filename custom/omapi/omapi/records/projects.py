"""명령이 받은 이름이나 경로를 프로젝트 폴더로 바꾼다."""

from pathlib import Path

from omapi import store
from omapi.gitutil import git


class UnknownProject(ValueError):
    pass


def main_folder(path: Path) -> Path:
    """워크트리에서 불러도 기록이 있는 본 폴더를 찾는다."""
    r = git(str(path), "rev-parse", "--path-format=absolute", "--git-common-dir", "--show-toplevel", timeout=10)
    if not r.ok or len(r.out.splitlines()) != 2:
        return path
    common, top = map(Path, r.out.splitlines())
    return common.parent if common.name == ".git" and path.resolve() == top.resolve() else path


def resolve(given: str) -> str:
    managed = store.projects()
    for p in managed:
        if given in (p["path"], p["name"]):
            return p["path"]
    path = Path(given).expanduser()
    if not path.is_dir():
        raise UnknownProject(f"프로젝트를 찾지 못함: {given}")
    path = Path(main_folder(path)).resolve()
    return next((p["path"] for p in managed if Path(p["path"]).resolve() == path), str(path))
