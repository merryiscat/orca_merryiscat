"""푸시할 곳 확인. 사용자가 맡긴 저장소와 브랜치로만, 앞으로만 올린다."""

import fnmatch
import os
import re
from pathlib import Path

from omapi import store
from omapi.gitutil import git
from omapi.guard import scan
from omapi.records.projects import main_folder

ZERO = re.compile(r"^0+$")
PROTECTED = ("main", "master")


def same_place(url: str) -> str:
    """https와 ssh, 로그인 정보, .git 유무가 달라도 같은 저장소면 같은 글이 되게 한다."""
    url = url.strip().rstrip("/")
    if m := re.match(r"^(?:[\w.-]+@)?([\w.-]+):(?!//)(.+)$", url):
        url = f"ssh://{m.group(1)}/{m.group(2)}"
    if m := re.match(r"^[a-z][a-z0-9+.-]*://(?:[^/@]*@)?([^/:]+)(?::\d+)?/(.+)$", url, re.I):
        return f"{m.group(1).lower()}/{m.group(2).lstrip('/').removesuffix('.git').lower()}"
    return os.path.realpath(url.removeprefix("file://"))


def target(folder: str) -> dict:
    """settings.json의 push: {프로젝트 경로: {url, branches, waived}}. 사용자만 정한다."""
    all_targets = store.read_json("settings.json", {}).get("push") or {}
    root = Path(main_folder(Path(folder))).resolve()
    return next((v for k, v in all_targets.items() if Path(k).resolve() == root and isinstance(v, dict)), {})


def allowed_branch(branch: str, patterns: list[str]) -> bool:
    """main은 이름을 그대로 적어 맡겼을 때만 된다. '*'로는 열리지 않는다."""
    return branch in patterns or (branch not in PROTECTED and any(fnmatch.fnmatchcase(branch, p) for p in patterns))


def check(folder: str, remote: str, url: str, lines: str) -> dict:
    """→ {blocked: [까닭], findings, more}. lines는 git이 pre-push에 넘기는 '<이곳> <커밋> <저곳> <커밋>' 줄이다."""
    to = target(folder)
    out = {"blocked": [], "findings": [], "more": 0}
    shown = re.sub(r"(?<=://)[^/@\s]*@", "", url)
    if not to.get("url") or same_place(to["url"]) != same_place(url):
        out["blocked"].append(f"맡기지 않은 저장소: {shown}")
        return out
    waived = {w for w in to.get("waived") or [] if isinstance(w, str)}
    for ln in lines.splitlines():
        parts = ln.split()
        if len(parts) != 4:
            continue
        _, sha, ref, old = parts
        branch = ref.removeprefix("refs/heads/")
        if branch == ref or not allowed_branch(branch, to.get("branches") or []):
            out["blocked"].append(f"맡기지 않은 브랜치: {ref}")
            continue
        if ZERO.match(sha):
            out["blocked"].append(f"원격 브랜치 지우기: {branch}")
            continue
        fresh = bool(ZERO.match(old))
        if not fresh and git(folder, "merge-base", "--is-ancestor", old, sha).code != 0:
            out["blocked"].append(f"강제 푸시이거나 원격이 앞서 있음: {branch}")
            continue
        known = [f"--remotes={remote}"] if git(folder, "remote", "get-url", remote).ok else []
        got = scan.scan_commits(folder, sha, "--not", *known, *([] if fresh else [old]))
        if not got["ok"]:
            out["blocked"].append(f"비밀값 검사를 끝내지 못함: {got['error']}")
        out["findings"] += [f for f in got["findings"] if f["id"] not in waived]
        out["more"] += got["more"]
    return out
