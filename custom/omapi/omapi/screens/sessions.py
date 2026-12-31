"""프로젝트에서 마지막으로 한 대화의 끝 글을 개조식 한 문장으로."""

import json
import re
from collections.abc import Iterator
from pathlib import Path

from omapi.gitutil import git
from omapi.guard.secrets import redact

TAIL = 1_000_000
RECENT = 5
LIMIT = 80

SENTENCE_END = re.compile(r"(?<!\be\.g)(?<!\bi\.e)(?<!\bvs)[.!?…][\"'”’)\]]*(?=\s|$)")
POLITE = re.compile(r"([가-힣])니다(?=\s*(?:\([^()]*\))?\s*[.!:…]*$)")
FINALS = 28
NONE, B, M = 0, 17, 16
# 어간의 ㄹ이 빠진 꼴이라 ㅂ만 ㅁ으로 바꾸면 틀린다.
L_STEMS = {"듭": "듦", "엽": "엶", "압": "앎", "돕": "돎", "깁": "긺", "멉": "멂", "풉": "풂", "늡": "늚", "밉": "밂"}
IRREGULAR = {"낫": "나음", "짓": "지음", "잇": "이음", "듣": "들음"}
KEEPS_B = "잡입뽑씹좁접꼽집굽업"
# '할 겁니다'의 겁니다는 것입니다, '전화를 겁니다'는 걸다.
MODIFIER = re.compile(r"[할될갈올줄볼쓸둘날질릴일킬을한된는은] $")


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


def _final(syllable: str) -> int:
    return (ord(syllable) - ord("가")) % FINALS


def _with_final(syllable: str, final: int) -> str:
    return chr(ord(syllable) - _final(syllable) + final)


def noun_ending(sentence: str) -> str:
    """'~습니다/~ㅂ니다'로 끝나면 '~음/~ㅁ'으로. 아니면 그대로."""
    if not (m := POLITE.search(sentence)):
        return sentence
    head, ending, tail = sentence[:m.start()], m.group(1), sentence[m.end():].rstrip(" .!:…")
    stem = head[-1:]
    if ending == "습" and "가" <= stem <= "힣" and _final(stem) != NONE:
        if stem in IRREGULAR:
            return head[:-1] + IRREGULAR[stem] + tail
        if _final(stem) == B and stem not in KEEPS_B:
            return head[:-1] + _with_final(stem, NONE) + "움" + tail
        return head + "음" + tail
    if _final(ending) != B:
        return sentence
    if ending == "겁":
        return head + "것임" + tail if MODIFIER.search(head) else sentence
    return head + (L_STEMS.get(ending) or _with_final(ending, M)) + tail


def summary(text: str) -> str:
    text = re.sub(r"\(turn off recaps in /config\)", "", text)
    text = re.sub(r"```.*?(?:```|\Z)", " ", text, flags=re.S)
    text = re.sub(r"\[([^\]\n]*)\]\([^)\n]*\)", r"\1", text)
    lines = [ln for ln in text.splitlines() if ln.strip()]
    lines = [ln for ln in lines if not re.match(r"\s*(?:#|\||[-*_]{3,}\s*$)", ln)] or lines
    text = "\n".join(re.sub(r"^\s*(?:#+|[-*>]|\d+\.|\|)\s*", "", ln) for ln in lines)
    first = next((ln for ln in redact(re.sub(r"[*`|]+", "", text)).splitlines() if ln.strip()), "")
    end = SENTENCE_END.search(first)
    first = noun_ending(" ".join(first[:end.end() if end else None].split()))
    return first if len(first) <= LIMIT else first[:LIMIT].rsplit(" ", 1)[0] + "…"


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
        out.append({"path": p["path"], "name": p["name"], "summary": summary(text)})
    return out
