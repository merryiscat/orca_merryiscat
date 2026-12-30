"""기록 검색. 문서를 절 단위로 잘라 키워드로 찾고, 어느 문서의 어느 절인지 함께 돌려준다."""

import contextlib
import re
import sqlite3
from datetime import datetime

from omapi import store
from omapi.search import sources

CHUNK = 1800
_WORD = re.compile(r"[a-z0-9]+|[가-힣]+")
_DATE = re.compile(r"\b\d{4}-\d{2}-\d{2}\b")
_PARTICLE = re.compile(r"(?<=..)(?:에서|으로|에게|까지|부터|의|을|를|은|는|이|가|에|로|과|와|도)$")
_MAX_TERMS = 60
RULES = 3  # 색인어를 만드는 법이 바뀌면 올린다. 그래야 있던 색인을 다시 만든다.
# 물음의 낱말 가운데 이만큼도 들어 있지 않은 조각은 찾은 것으로 치지 않는다
MIN_COVER = 0.4
# 디자인 모음은 글이 서너 줄뿐이라 낱말이 적게 겹친다
MIN_COVER_DESIGN = 0.2
SCHEMA = """
CREATE TABLE IF NOT EXISTS docs (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, key TEXT NOT NULL, title TEXT NOT NULL,
  project TEXT, path TEXT, sig TEXT NOT NULL, UNIQUE(kind, key));
CREATE TABLE IF NOT EXISTS chunks (id INTEGER PRIMARY KEY, doc INTEGER NOT NULL, section TEXT NOT NULL, body TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_chunks_doc ON chunks(doc);
CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(terms, tokenize='unicode61');
"""


def terms(text: str) -> list[str]:
    """글 → 색인어. 영문·숫자는 낱말, 한글은 조사를 떼고 두 글자씩(한 글자짜리는 그대로), 날짜는 통째로도."""
    text = (text or "").lower()
    out = [d.replace("-", "") for d in _DATE.findall(text)]
    for w in _WORD.findall(text):
        if "가" <= w[0] <= "힣":
            w = _PARTICLE.sub("", w)
            out.extend([w] if len(w) == 1 else [w[i:i + 2] for i in range(len(w) - 1)])
        else:
            out.append(w)
    return out


def _pieces(text: str) -> list[str]:
    """긴 절을 줄 경계에서 CHUNK 글자 안쪽 조각들로."""
    out, cur = [], ""
    for line in text.strip().split("\n"):
        for part in [line[i:i + CHUNK] for i in range(0, len(line), CHUNK)] or [""]:
            if cur and len(cur) + len(part) + 1 > CHUNK:
                out.append(cur)
                cur = ""
            cur = f"{cur}\n{part}" if cur else part
    return [p.strip() for p in [*out, cur] if p.strip()]


@contextlib.contextmanager
def _open():
    store.make_dir(store.home())
    file = store.make_dir(store.omapi_dir()) / "search.db"
    with contextlib.closing(sqlite3.connect(file, timeout=60, isolation_level=None)) as db:
        db.row_factory = sqlite3.Row
        db.execute("BEGIN IMMEDIATE")
        for statement in SCHEMA.split(";\n"):
            db.execute(statement)
        db.execute("COMMIT")
        yield db


def _drop(db: sqlite3.Connection, doc: int) -> None:
    db.execute("DELETE FROM chunks_fts WHERE rowid IN (SELECT id FROM chunks WHERE doc = ?)", (doc,))
    db.execute("DELETE FROM chunks WHERE doc = ?", (doc,))
    db.execute("DELETE FROM docs WHERE id = ?", (doc,))


def sync(db: sqlite3.Connection) -> None:
    """바뀐 문서만 다시 넣는다."""
    found = {(d.kind, d.key): d for d in sources.documents()}
    for d in found.values():
        d.sig = f"{RULES}:{d.sig}"
    db.execute("BEGIN IMMEDIATE")
    try:
        have = {(r["kind"], r["key"]): r for r in db.execute("SELECT id, kind, key, sig FROM docs")}
        for at, row in have.items():
            if at not in found or found[at].sig != row["sig"]:
                _drop(db, row["id"])
        for at, d in found.items():
            if at in have and have[at]["sig"] == d.sig:
                continue
            doc = db.execute("INSERT INTO docs(kind, key, title, project, path, sig) VALUES (?,?,?,?,?,?)",
                             (d.kind, d.key, d.title, d.project, d.path, d.sig)).lastrowid
            for section, text in d.sections():
                for piece in _pieces(text) or ([section] if section else []):
                    chunk = db.execute("INSERT INTO chunks(doc, section, body) VALUES (?,?,?)", (doc, section, piece)).lastrowid
                    # 제목은 두 번 넣어 본문보다 무겁게 친다
                    words = " ".join(terms(f"{d.title} {section} {d.title} {section} {d.project_name} {piece}"))
                    db.execute("INSERT INTO chunks_fts(rowid, terms) VALUES (?, ?)", (chunk, words))
        db.execute("COMMIT")
    except BaseException:
        db.execute("ROLLBACK")
        raise


def counts() -> dict[str, int]:
    with _open() as db:
        sync(db)
        return {r["kind"]: r["n"] for r in db.execute("SELECT kind, COUNT(*) AS n FROM docs GROUP BY kind")}


def search(query: str, kind: str | None = None, project: str | None = None, limit: int = 8) -> list[dict]:
    """잘 맞는 것부터 [{kind, title, section, project, path, body}]. 없으면 빈 목록이고, 그 말을 모아 둔다."""
    words = list(dict.fromkeys(terms(query)))[:_MAX_TERMS]
    rows = []
    with _open() as db:
        sync(db)
        if words:
            rows = [dict(r) for r in db.execute(
                "SELECT d.kind, d.title, c.section, d.project, d.path, c.body, f.terms, bm25(chunks_fts) AS rank "
                "FROM chunks_fts f JOIN chunks c ON c.id = f.rowid JOIN docs d ON d.id = c.doc "
                "WHERE chunks_fts MATCH ? AND (? IS NULL OR d.kind = ?) AND (? IS NULL OR d.project = ?) ORDER BY rank LIMIT 200",
                (" OR ".join(f'"{w}"' for w in words), kind, kind, project, project))]
    hits = []
    least = MIN_COVER_DESIGN if kind == "design" else MIN_COVER
    for r in rows:
        cover = len(set(words) & set(r.pop("terms").split())) / len(words)
        if cover >= least:
            hits.append((r.pop("rank") * cover, r))
    hits.sort(key=lambda h: h[0])
    if not hits:
        with contextlib.closing(store.open_db()) as db, db:
            db.execute("INSERT INTO search_misses(query, kind, at) VALUES (?, ?, ?)",
                       (query, kind, datetime.now().astimezone().isoformat(timespec="seconds")))
    return [r for _, r in hits[:limit]]
