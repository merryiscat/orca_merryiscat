"""프로젝트의 ohmypm/ 파일과 WBS 상태 고치기. 쓰기는 journal을 거친다."""

import contextlib
import html
import re
from pathlib import Path

from omapi import paths, store
from omapi.guard.secrets import redact
from omapi.rules import progress, wbs
from omapi.rules.deliverables import _table
from omapi.rules.progress import OHMYPM_DIR

STATE = f"{OHMYPM_DIR}/state.md"
WEEKLY = f"{OHMYPM_DIR}/weekly.md"
PROPOSALS = f"{OHMYPM_DIR}/proposals.md"
SECTIONS = {"now": "지금 상태", "blocked": "막힌 것", "next": "다음"}
PROGRESS_SECTIONS = {"status": "상태", "goal": "목표", "phase": "단계", "next_goal": "다음 목표"}
STATE_TEXT = "# 지금 상태\n\n(없음)\n\n# 막힌 것\n\n(없음)\n\n# 다음\n\n(없음)\n"
RECENT = "최근 끝난 일"
RECENT_MAX = 10
_HEAD = re.compile(r"^(#{1,6})[ \t]+(.+?)[ \t]*$", re.M)
_PLACEHOLDER = re.compile(r"^\((?:아직 |없음)[^\n]*\)$", re.M)


def _update(root: Path, rel: str, change, empty: str | None = None) -> None:
    """읽은 뒤 사람이 고쳤으면 다시 읽고 적는다."""
    for _ in range(20):
        data = paths.read_bytes(root, rel)
        if data is None and empty is None:
            raise ValueError(f"{rel}이 없음")
        try:
            old = empty if data is None else data.decode("utf-8")
        except UnicodeDecodeError as e:
            raise ValueError(f"{rel}이 UTF-8이 아님") from e
        crlf = "\r\n" in old
        new = change(old.replace("\r\n", "\n"))
        new = new.replace("\n", "\r\n") if crlf else new
        if paths.read_bytes(root, rel) != data:
            continue
        if data is None or new != old:
            paths.write_bytes(root, rel, new.encode("utf-8"))
        return
    raise ValueError(f"{rel}이 계속 바뀌어 적지 못함")


def _section(text: str, title: str) -> tuple[int, int, int] | None:
    """그 제목 절의 (본문 시작, 끝, 제목 수준). 끝은 같거나 높은 수준의 다음 제목 앞이다."""
    masked = re.sub(r"^(```|~~~).*?^\1[ \t]*$|<!--.*?-->", lambda m: re.sub(r"[^\n]", " ", m.group(0)), text, flags=re.S | re.M)
    heads = list(_HEAD.finditer(masked))
    for i, h in enumerate(heads):
        if h.group(2) == title:
            end = next((x.start() for x in heads[i + 1:] if len(x.group(1)) <= len(h.group(1))), len(text))
            return h.end(), end, len(h.group(1))
    return None


def _put(text: str, title: str, change, level: int = 1) -> str:
    at = _section(text, title)
    if not at:
        text = f"{text.rstrip()}\n\n{'#' * level} {title}\n".lstrip()
        at = _section(text, title)
        if not at:
            raise ValueError(f"'{title}' 절을 만들지 못함")
    start, end, _ = at
    body = change(text[start:end].strip("\n")).strip("\n")
    return f"{text[:start]}\n\n{body or '(없음)'}\n" + (f"\n{text[end:]}" if end < len(text) else "")


def _append(body: str, line: str) -> str:
    body = _PLACEHOLDER.sub("", body).strip("\n")
    return body if line in body.split("\n") else f"{body}\n{line}" if body else line


def _state(text: str, section: str, body: str, replace: bool) -> str:
    title = SECTIONS[section]
    if replace:
        return _put(text, title, lambda _: body)
    if section != "now":
        return _put(text, title, lambda old: _append(old, body))
    # 새 줄이 '최근 끝난 일' 아래로 들어가지 않게 그 앞에 붙인다
    def change(old: str) -> str:
        m = re.search(rf"^#+ {RECENT}\s*$", old, re.M)
        return f"{_append(old[:m.start()], body)}\n\n{old[m.start():]}" if m else _append(old, body)
    return _put(text, title, change)


def _done(text: str, line: str) -> str:
    def change(old: str) -> str:
        lines = [ln for ln in old.split("\n") if ln.strip()]
        return "\n".join(([line] + [ln for ln in lines if ln != line])[:RECENT_MAX])
    if not _section(text, RECENT):
        now = _section(text, SECTIONS["now"])
        if not now:
            text = f"# {SECTIONS['now']}\n\n(없음)\n\n{text}"
            now = _section(text, SECTIONS["now"])
        body = _PLACEHOLDER.sub("", text[now[0]:now[1]]).strip("\n")
        head = f"{'#' * (now[2] + 1)} {RECENT}\n\n{line}\n"
        rest = text[now[1]:]
        return f"{text[:now[0]]}\n\n" + (f"{body}\n\n" if body else "") + head + (f"\n{rest}" if rest else "")
    return _put(text, RECENT, change)


def _weekly(text: str, day: str, body: str) -> str:
    """최신이 위. 같은 날 다시 쓰면 그날 몫을 바꾼다."""
    head, _, rest = text.partition("\n\n")
    if not head.startswith("# "):
        head, rest = "# 주간보고 — 이 프로젝트 몫", text
    at = _section(rest, day)
    if at:
        return f"{head}\n\n{rest[:at[0]]}\n{body}\n\n{rest[at[1]:].lstrip()}"
    return f"{head}\n\n## {day}\n{body}\n\n{rest.lstrip()}"


def _proposal(text: str, title: str, body: str) -> str:
    head, _, rest = text.partition("\n\n")
    if not head.startswith("# "):
        head, rest = "# 랩실 제안 — 이 프로젝트 대상", text
    return text if _section(rest, title) else f"{head}\n\n## {title}\n{body}\n\n{rest.lstrip()}"


def _progress(text: str, fields: dict) -> str:
    for key, value in fields.items():
        def change(old: str, value=value) -> str:
            notes = "\n\n".join(re.findall(r"<!--.*?-->", old, re.S))
            return f"{value or '(없음)'}\n\n{notes}" if notes else value
        text = _put(text, PROGRESS_SECTIONS[key], change)
    return text


def _cell(old: str, value: str) -> str:
    """칸 안의 꾸밈 태그는 두고 글만 바꾼다."""
    m = re.fullmatch(r"(\s*(?:<[^>]+>\s*)*)([^<]*)((?:\s*</[^>]+>)*\s*)", old)
    return f"{m.group(1)}{html.escape(value)}{m.group(3)}" if m else html.escape(value)


def set_task(text: str, task: str, state: str, day: str) -> str:
    table = _table(text, "wbs")
    rows = [(i, r) for i, r in enumerate(table.rows) if i and r and r[0] == task] if table else []
    head = table.rows[0] if table and table.rows else []
    if len(rows) != 1 or "상태" not in head or head[0] != "번호":
        raise ValueError(f"WBS에서 {task}번 작업 한 줄을 찾지 못함")
    i, row = rows[0]
    values = {"상태": state}
    if state != "할 일" and "시작" in head and not row[head.index("시작")]:
        values["시작"] = day
    if state == "완료" and "끝" in head and not row[head.index("끝")]:
        values["끝"] = day
    for name in sorted(values, key=head.index, reverse=True):
        a, b = table.spans[i][head.index(name)]
        text = text[:a] + _cell(text[a:b], values[name]) + text[b:]
    return text


def task_after_done(project: str, task: str) -> str:
    """끝난 작업의 다음 상태. 사람이 확인할 줄이 남았으면 완료로 적지 않는다."""
    found = [t for t in wbs.parse(progress.read_managed(project, wbs.FILE) or "") if t.get("id") == task]
    if len(found) != 1:
        raise ValueError(f"WBS에서 {task}번 작업 한 줄을 찾지 못함")
    return "확인 대기" if found[0].get("human_checks") else "완료"


def places(op: dict) -> list[str]:
    fixed = {"state": [STATE], "weekly": [WEEKLY], "proposal": [PROPOSALS], "task": [wbs.FILE]}
    if op["kind"] == "done":
        return ["omapi.db", STATE, *([wbs.FILE] if op["task"] else [])]
    return fixed.get(op["kind"]) or [f"{OHMYPM_DIR}/progress.md"]


def apply(project: str, op: dict) -> list[str]:
    root, kind = Path(project), op["kind"]
    if kind == "done":
        line = f"- {op['day']} {op['summary']} ({op['by']}" + (f", WBS {op['task']})" if op["task"] else ")")
        with contextlib.closing(store.open_db()) as db, db:
            db.execute("INSERT OR IGNORE INTO done(op, project, by, summary, task, at) VALUES (?,?,?,?,?,?)",
                       (op["id"], project, op["by"], op["summary"], op["task"], op["at"]))
        _update(root, STATE, lambda t: _done(t, line), STATE_TEXT)
        if op["task"]:
            _update(root, wbs.FILE, lambda t: set_task(t, op["task"], op["state"], op["day"]))
    elif kind == "state":
        _update(root, STATE, lambda t: _state(t, op["section"], op["body"], op["replace"]), STATE_TEXT)
    elif kind == "weekly":
        _update(root, WEEKLY, lambda t: _weekly(t, op["day"], op["body"]), "")
    elif kind == "proposal":
        _update(root, PROPOSALS, lambda t: _proposal(t, op["title"], op["body"]), "")
    elif kind == "progress":
        rel = progress.progress_file(project).relative_to(project).as_posix()
        _update(root, rel, lambda t: _progress(t, op["fields"]), "")
        return [rel]
    elif kind == "task":
        _update(root, wbs.FILE, lambda t: set_task(t, op["task"], op["state"], op["day"]))
    else:
        raise ValueError(f"모르는 기록 종류: {kind}")
    return places(op)


def clean(text: str) -> str:
    return redact(text.replace("\r\n", "\n")).strip()
