"""커밋할 것과 올릴 커밋에서 비밀값 찾기."""

import fnmatch
import hashlib
import re
from pathlib import PurePosixPath

from omapi.gitutil import GitFailed, git_lines
from omapi.guard.secrets import scan_line

SCAN_TIMEOUT = 120
MAX_FINDINGS = 200
NAME_KIND = "비밀값 파일 이름"
_HUNK = re.compile(r"^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@")
SECRET_GLOBS = (".env", ".env.*", "*.pem", "*.key", "*.p12", "*.pfx", "id_rsa*", "id_ed25519*", "*.keystore")
SECRET_WORDS = ("*credentials*", "*secret*")
SECRET_OK = (".env.example", ".env.sample", ".env.template", "secret-patterns.json")
# 이름에 secret이 든 코드와 문서는 흔하다. 이름으로 막지 않고 내용만 본다.
SOURCE_EXT = {".py", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".go", ".rs", ".java", ".kt", ".swift", ".rb",
              ".c", ".h", ".cc", ".cpp", ".cs", ".md", ".mdx", ".html", ".css", ".svg", ".png"}


def is_secret(rel: str) -> bool:
    name = PurePosixPath(rel).name.lower()
    if name in SECRET_OK:
        return False
    if any(fnmatch.fnmatch(name, g) for g in SECRET_GLOBS):
        return True
    return PurePosixPath(name).suffix not in SOURCE_EXT and any(fnmatch.fnmatch(name, g) for g in SECRET_WORDS)


def _path(shown: str) -> str:
    """차이 머리줄의 '+++ b/경로'에서 경로만. 지운 파일(/dev/null)은 ''."""
    shown = shown.rstrip("\t")
    if shown.startswith('"') and shown.endswith('"'):
        shown = shown[1:-1]
    return "" if shown == "/dev/null" else shown[2:] if shown.startswith("b/") else shown


def _scan(project: str, names: tuple[str, ...], patch: tuple[str, ...]) -> dict:
    """→ {ok, findings: [{id, commit, file, line, kind}], more, error}. 끝까지 못 보면 ok=False."""
    found, seen, more = [], set(), 0

    def add(sha: str, file: str, line: int, kind: str) -> None:
        nonlocal more
        fid = hashlib.sha256(f"{sha}\0{file}\0{line}\0{kind}".encode()).hexdigest()[:16]
        if fid in seen:
            return
        seen.add(fid)
        if len(found) >= MAX_FINDINGS:
            more += 1
        else:
            found.append({"id": fid, "commit": sha[:8], "file": file, "line": line, "kind": kind})

    try:
        sha = ""
        for ln in git_lines(project, *names, timeout=SCAN_TIMEOUT):
            if ln.startswith("\x01"):
                sha = ln[1:]
            elif ln and is_secret(_path(ln)):
                add(sha, _path(ln), 0, NAME_KIND)
        sha = file = ""
        old_left = new_left = lineno = 0
        for ln in git_lines(project, *patch, timeout=SCAN_TIMEOUT):
            if (old_left > 0 or new_left > 0) and ln and ln[0] in "+- \\":
                if ln[0] == "+":
                    kind = scan_line(ln[1:], file)
                    if kind:
                        add(sha, file, lineno, kind)
                    new_left, lineno = new_left - 1, lineno + 1
                elif ln[0] == "-":
                    old_left -= 1
                elif ln[0] == " ":
                    old_left, new_left, lineno = old_left - 1, new_left - 1, lineno + 1
                continue
            old_left = new_left = 0
            if ln.startswith("\x01"):
                sha, file = ln[1:], ""
            elif ln.startswith("+++ "):
                file = _path(ln[4:])
            elif (m := _HUNK.match(ln)):
                old_left = int(m.group(1)) if m.group(1) is not None else 1
                new_left = int(m.group(3)) if m.group(3) is not None else 1
                lineno = int(m.group(2))
    except GitFailed as e:
        return {"ok": False, "findings": [], "more": 0, "error": str(e)}
    return {"ok": True, "findings": found, "more": more, "error": ""}


# 사용자의 diff 설정(접두어 없음, 외부 diff)이 결과의 모양을 바꾸지 않게 못박는다.
_CONFIG = ("-c", "core.quotePath=false", "-c", "diff.noprefix=false", "-c", "diff.mnemonicPrefix=false",
           "-c", "color.ui=false")
_PATCH = ("-p", "-U0", "-M", "--no-ext-diff", "--no-textconv")
_NAMES = ("--diff-filter=ACMR", "--name-only")


def scan_staged(project: str) -> dict:
    common = (*_CONFIG, "diff", "--cached")
    return _scan(project, (*common, *_NAMES), (*common, *_PATCH))


def scan_commits(project: str, *revs: str) -> dict:
    """커밋을 하나씩 본다. 넣었다가 뒤에서 지운 값도 이력에 남아 함께 올라가기 때문이다."""
    common = (*_CONFIG, "log", "--format=%x01%H", "--remerge-diff")
    return _scan(project, (*common, *_NAMES, *revs, "--"), (*common, *_PATCH, *revs, "--"))
