"""찾을 자료. 랩실 문서, 주간보고, 산출물, 프로젝트 상태, 게시판, 디자인 모음."""

import contextlib
import hashlib
import html
import json
import re
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from omapi import paths, store
from omapi.rules.deliverables import ITEMS
from omapi.rules.progress import OHMYPM_DIR

KINDS = {"lab": "랩실", "weekly": "주간보고", "docs": "산출물", "state": "상태", "board": "게시판", "design": "디자인"}
_NOISE = re.compile(r"<(style|script|svg)\b.*?</\1\s*>|<!--.*?-->", re.S | re.I)
_BREAK = re.compile(r"<(?:br|/p|/li|/tr|/div|/h\d|/pre)\b[^>]*>", re.I)
_CELL = re.compile(r"</t[dh]\s*>", re.I)
_HTML_HEAD = re.compile(r"<h([1-4])\b[^>]*>(.*?)</h\1\s*>", re.S | re.I)
_MD_HEAD = re.compile(r"^#{1,4}[ \t]+(.+?)[ \t]*#*$", re.M)
_FENCE = re.compile(r"^(```|~~~).*?^\1[ \t]*$", re.S | re.M)

Sections = list[tuple[str, str]]


@dataclass
class Document:
    kind: str
    key: str
    title: str
    sig: str
    sections: Callable[[], Sections]
    path: str | None = None
    project: str | None = None

    @property
    def project_name(self) -> str:
        return Path(self.project).name if self.project else ""


def markdown(text: str) -> Sections:
    masked = _FENCE.sub(lambda m: re.sub(r"[^\n]", " ", m.group(0)), text)
    heads = list(_MD_HEAD.finditer(masked))
    ends = [h.start() for h in heads[1:]] + [len(text)]
    first = text[:heads[0].start()] if heads else text
    return ([("", first)] if first.strip() else []) + [(h.group(1), text[h.end():e]) for h, e in zip(heads, ends)]


def _plain(markup: str) -> str:
    text = re.sub(r"<[^>]+>", "", _CELL.sub(" | ", _BREAK.sub("\n", markup)))
    return "\n".join(ln for ln in (" ".join(x.split()) for x in html.unescape(text).split("\n")) if ln.strip(" |"))


def webpage(text: str) -> Sections:
    text = _NOISE.sub("", text)
    text = re.sub(r"<title\b.*?</title\s*>", "", text, flags=re.S | re.I)
    heads = list(_HTML_HEAD.finditer(text))
    ends = [h.start() for h in heads[1:]] + [len(text)]
    first = _plain(text[:heads[0].start()] if heads else text)
    return ([("", first)] if first else []) + [(_plain(h.group(2)), _plain(text[h.end():e])) for h, e in zip(heads, ends)]


def _file(kind: str, root: Path, rel: str, title: str, project: str | None = None) -> Document | None:
    path = root / rel
    try:
        paths.check_plain(root, rel)
        st = path.stat()
    except OSError:
        return None

    def read() -> Sections:
        text = (paths.read_bytes(root, rel) or b"").decode("utf-8", errors="replace")
        return webpage(text) if rel.endswith(".html") else markdown(text)
    return Document(kind, str(path), title, f"{st.st_ino}-{st.st_mtime_ns}-{st.st_size}", read, str(path), project)


def _title(path: Path) -> str:
    with contextlib.suppress(OSError):
        with path.open(encoding="utf-8", errors="replace") as f:
            for ln in f:
                if ln.startswith("# "):
                    return ln[2:].strip()
    return path.stem


def _lab() -> list[Document | None]:
    root = store.omapi_dir() / "lab"
    return [_file("lab", root, f.relative_to(root).as_posix(), _title(f)) for f in sorted(root.rglob("*.md"))]


def _project(p: dict) -> list[Document | None]:
    root, out = Path(p["path"]), []
    if not root.is_dir():
        return []
    names = {c.partition("#")[0]: what.partition(" — ")[0] for _, _, cands, what, _ in reversed(ITEMS)
             for c in cands if c.partition("#")[0].endswith((".md", ".html"))}
    names["docs/design.html"], names["docs/test-report.html"] = "데이터베이스 설계서", "테스트 결과"
    for rel, what in names.items():
        out.append(_file("docs", root, rel, f"{p['name']} {what}", p["path"]))
    out.append(_file("weekly", root, f"{OHMYPM_DIR}/weekly.md", f"{p['name']} 주간보고", p["path"]))
    for name, what in (("state.md", "상태"), ("progress.md", "진행도"), ("proposals.md", "랩실 제안")):
        out.append(_file("state", root, f"{OHMYPM_DIR}/{name}", f"{p['name']} {what}", p["path"]))
    return out


def _text(kind: str, key: str, title: str, sections: Sections, path: str | None = None, project: str | None = None) -> Document:
    sig = hashlib.sha1(json.dumps([title, sections], ensure_ascii=False).encode()).hexdigest()
    return Document(kind, key, title, sig, lambda: sections, path, project)


def _database() -> list[Document]:
    file = store.omapi_dir() / "omapi.db"
    if not file.exists():
        return []
    out = []
    with contextlib.closing(store.open_db()) as db:
        comments: dict[int, Sections] = {}
        for r in db.execute("SELECT post_id, author, body FROM comments ORDER BY id"):
            comments.setdefault(r["post_id"], []).append((f"댓글 {r['author']}", r["body"]))
        for r in db.execute("SELECT id, project, author, title, body, day FROM posts"):
            sections = [(f"글 {r['author']} {r['day'] or ''}".strip(), r["body"]), *comments.get(r["id"], [])]
            out.append(_text("board", f"post-{r['id']}", r["title"], sections, f"게시글 {r['id']}", r["project"]))
        for r in db.execute("SELECT kind, id, title, body, project FROM lab_old"):
            what = "지난 제안" if r["kind"] == "proposal" else "지난 요청"
            out.append(_text("lab", f"{r['kind']}-{r['id']}", r["title"], [(what, r["body"] or "")], f"{what} {r['id']}",
                             r["project"]))
        # 옮겨 온 전체 보고는 대화 기록에 'weekly::날짜' 방으로 들어 있다
        for r in db.execute("SELECT id, room, body FROM messages WHERE room GLOB 'weekly::????-??-??'"):
            out.append(_text("weekly", f"message-{r['id']}", f"전체 주간보고 {r['room'][8:]}", markdown(r["body"]), r["room"]))
        for r in db.execute("SELECT day, body FROM weekly_overall"):
            out.append(_text("weekly", f"overall-{r['day']}", f"전체 주간보고 {r['day']}", markdown(r["body"]), r["day"]))
    return out


def _designs() -> list[Document]:
    root = store.omapi_dir() / "design_refs"
    try:
        refs = json.loads((root / "refs.json").read_text(encoding="utf-8"))["refs"]
    except FileNotFoundError:
        return []
    out = []
    for r in refs:
        copy = root / r["dir"] / r["file"]
        facts = [r["desc"], "색: " + ", ".join(r["colors"]), "글꼴: " + ", ".join(r["fonts"])]
        out.append(_text("design", r["id"], r["name"], [("컨셉", "\n".join(facts))], str(copy)))
    return out


def documents() -> list[Document]:
    files = _lab() + [d for p in store.projects() for d in _project(p)]
    return [d for d in files if d] + _database() + _designs()
