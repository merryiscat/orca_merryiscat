"""프로젝트에서 마지막으로 한 대화의 끝 글."""

import json
import re
from collections.abc import Iterator
from pathlib import Path

from omapi.gitutil import git
from omapi.guard.secrets import redact

TAIL = 1_000_000
RECENT = 5
LIMIT = 280


def _folders(project: str) -> list[str]:
    r = git(project, "worktree", "list", "--porcelain", timeout=5)
    trees = [ln[9:] for ln in r.out.splitlines() if ln.startswith("worktree ")] if r.ok else []
    return list(dict.fromkeys([project, *trees]))


def _lines(file: Path) -> Iterator[dict]:
    """끝에서부터."""
    with file.open("rb") as f:
        f.seek(0, 2)
        f.seek(max(0, f.tell() - TAIL))
        for line in reversed(f.read().splitlines()):
            try:
                got = json.loads(line)
            except ValueError:
                continue
            if isinstance(got, dict):
                yield got


def _claude(file: Path) -> str:
    for d in _lines(file):
        if d.get("entrypoint") == "sdk-cli":
            return ""
        if d.get("subtype") == "away_summary" and d.get("content"):
            return d["content"]
        if d.get("type") == "assistant" and not d.get("isSidechain") and not d.get("isApiErrorMessage"):
            parts = (d.get("message") or {}).get("content")
            text = "".join(c.get("text", "") for c in parts if c.get("type") == "text") if isinstance(parts, list) else ""
            if text.strip():
                return text
    return ""


def _codex(file: Path) -> str:
    for d in _lines(file):
        body = d.get("payload") if isinstance(d.get("payload"), dict) else {}
        if text := body.get("last_agent_message") or (body.get("type") == "agent_message" and body.get("message")):
            return text
    return ""


def _codex_files() -> dict[str, list[Path]]:
    out: dict[str, list[Path]] = {}
    for file in (Path.home() / ".codex" / "sessions").glob("*/*/*/*.jsonl"):
        with file.open("rb") as f:
            m = re.search(rb'"cwd":"((?:[^"\\]|\\.)*)"', f.readline(200_000))
        if m:
            out.setdefault(json.loads(b'"' + m.group(1) + b'"'), []).append(file)
    return out


def plain(text: str) -> str:
    text = re.sub(r"\(turn off recaps in /config\)", "", text)
    text = re.sub(r"```.*?(?:```|\Z)", " ", text, flags=re.S)
    text = re.sub(r"\[([^\]\n]*)\]\([^)\n]*\)", r"\1", text)
    text = " ".join(re.sub(r"^\s*(?:#+|[-*>]|\d+\.|\|)\s*", "", ln).strip() for ln in text.splitlines())
    text = " ".join(redact(re.sub(r"[*`|]+", "", text)).split())
    return text if len(text) <= LIMIT else text[:LIMIT].rsplit(" ", 1)[0] + "…"


def last(projects: list[dict]) -> list[dict]:
    codex, claude = _codex_files(), Path.home() / ".claude" / "projects"
    out = []
    for p in projects:
        files: list[tuple[float, Path, object]] = []
        for folder in _folders(p["path"]):
            files += [(f.stat().st_mtime, f, _claude) for f in (claude / re.sub(r"[^A-Za-z0-9]", "-", folder)).glob("*.jsonl")]
            files += [(f.stat().st_mtime, f, _codex) for f in codex.get(folder, [])]
        newest = sorted(files, key=lambda x: x[0], reverse=True)[:RECENT]
        text = next((t for t in (read(f) for _, f, read in newest) if t.strip()), "")
        out.append({"path": p["path"], "name": p["name"], "summary": plain(text)})
    return out
