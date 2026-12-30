"""WBS 표 읽기와 일정 계산."""

import re
from collections import Counter
from datetime import date, timedelta
from html.parser import HTMLParser

FILE = "docs/wbs.html"
SIZES = ["작음", "보통", "큼"]
STATES = ["할 일", "진행 중", "확인 대기", "완료"]
SEED = {"작음": 1_000_000, "보통": 5_000_000, "큼": 15_000_000}
COLUMNS = {"묶음": "group", "작업": "name", "나온 정의 항목": "source", "크기": "size", "상태": "state",
           "시작": "start", "끝": "end"}
_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")


class _Table(HTMLParser):
    """그 id(기본 wbs)인 표의 줄들을 칸 글자 목록으로 뽑는다."""

    def __init__(self, table_id: str = "wbs", keep_lines: bool = False):
        super().__init__(convert_charrefs=True)
        self.table_id = table_id
        self.keep_lines = keep_lines
        self.rows: list[list[str]] = []
        self._in = self._cell = False
        self._depth = 0
        self._row: list[str] | None = None
        self._buf: list[str] = []

    def handle_starttag(self, tag, attrs):
        if tag == "table":
            if self._in:
                self._depth += 1
            elif dict(attrs).get("id") == self.table_id:
                self._in, self._depth = True, 1
        elif self._in and self._depth == 1:
            if tag in ("br", "li", "p", "div", "tr") and self._cell:
                self._buf.append("\n" if self.keep_lines else " ")
            if tag == "tr":
                self._row = []
            elif tag in ("td", "th") and self._row is not None:
                self._cell, self._buf = True, []

    def handle_endtag(self, tag):
        if not self._in:
            return
        if tag == "table":
            self._depth -= 1
            self._in = self._depth > 0
        elif self._depth == 1:
            if tag in ("td", "th") and self._cell:
                text = "".join(self._buf)
                if self.keep_lines:
                    self._row.append("\n".join(x for x in (" ".join(ln.split()) for ln in text.split("\n")) if x))
                else:
                    self._row.append(" ".join(text.split()))
                self._cell = False
            elif tag in ("p", "div", "li") and self._cell and self.keep_lines:
                self._buf.append("\n")
            elif tag == "tr" and self._row is not None:
                self.rows.append(self._row)
                self._row = None

    def handle_data(self, data):
        if self._cell:
            self._buf.append(data)


_HUMAN = re.compile(r"^\W*사람\s*확인\s*:\s*")


def check_lines(todo: str) -> tuple[list[str], list[str]]:
    """할 일 칸 → (AI가 확인할 줄, 사람이 확인할 줄). 줄 머리로 가른다 — '사람 확인:'은 사용자만 판정할 수 있는 것,."""
    ai, human = [], []
    for ln in (todo or "").split("\n"):
        m = _HUMAN.match(ln)
        if m:
            if ln[m.end():].strip():
                human.append(ln[m.end():].strip())
        elif "확인:" in ln and ln.split("확인:", 1)[1].strip():
            ai.append(ln.split("확인:", 1)[1].strip())
    return ai, human


def parse(html: str) -> list[dict]:
    """문서 → 작업 목록 [{group, name, source, size, state, start, end, todo, output, checks}]. 표가 없거나 '작업' 칸이."""
    p = _Table(keep_lines=True)
    try:
        p.feed(html)
    except Exception:
        return []
    if not p.rows:
        return []
    optional = {"번호": "id", "단계": "phase", "먼저 할 작업": "deps", "이번 목표": "goal", "할 일": "todo", "산출물": "output"}
    titles = [" ".join(c.split()) for c in p.rows[0]]
    head = [COLUMNS.get(c) or optional.get(c) for c in titles]
    if "name" not in head:
        return []
    out = []
    group = ""
    for row in p.rows[1:]:
        if len(row) == 2 and head[:2] == ["id", "name"] and len(head) > 2:
            group = row[1]
            continue
        t = {k: "" for k in COLUMNS.values()}
        for key, cell in zip(head, row):
            if key:
                t[key] = cell if key in ("todo", "output") else " ".join(cell.split())
        if not t["name"]:
            continue
        t["group"] = t["group"] or group
        if "todo" in head:
            t["checks"], t["human_checks"] = check_lines(t["todo"])
        if "크기" not in titles:
            t.update(size="보통", provisional=True)
        if t["state"] in ("안 함", "일부 있음", "결정 대기"):
            t.update(original=t["state"], state="할 일")
        elif t["state"] == "코드 있음·확인 전":
            t.update(original=t["state"], state="확인 대기")
        t["size"] = t["size"] if t["size"] in SIZES else ""
        t["state"] = t["state"] if t["state"] in STATES else ""
        for k in ("start", "end"):
            m = _DATE.search(t[k])
            t[k] = m.group(0) if m else ""
        out.append(t)
    return out


HUMAN_DAILY = 5
AI_DONE = ("완료", "확인 대기")


def queue(tasks: list[dict]) -> list[dict]:
    """진행 중·이번 목표와 그 선행 작업 우선. 잘못된 의존 관계는 배정하지 않는다."""
    counts = Counter(t["id"] for t in tasks if t.get("id"))
    done = {t["id"] for t in tasks if t.get("id") and counts[t["id"]] == 1 and t["state"] in AI_DONE}
    pending = [t for t in tasks if t["state"] not in AI_DONE]
    priority = set()
    for t in pending:
        t["requires"] = [x.strip() for x in t.get("deps", "").split(",") if x.strip() not in ("", "-", "—")]
        if t.get("goal") == "●" or t["state"] == "진행 중":
            priority.update(t["requires"])
        if not t["state"]:
            t["hold"] = "상태 확인"
        elif not t["estimate"]:
            t["hold"] = "크기 없음"
        elif t["actual"] > t["estimate"]:
            t["hold"] = "크기 재산정"
        elif t.get("id") and counts[t["id"]] > 1:
            t["hold"] = "번호 중복"
    while True:
        before = len(priority)
        for t in pending:
            if t.get("id") in priority:
                priority.update(t["requires"])
        if len(priority) == before:
            break
    pending.sort(key=lambda t: (t["state"] != "진행 중", t.get("goal") != "●" and t.get("id") not in priority))
    ordered = []
    while pending:
        ready = next((t for t in pending if not t.get("hold") and done.issuperset(t["requires"])), None)
        if not ready:
            for t in pending:
                t.setdefault("hold", "선행 대기 " + ", ".join(x for x in t["requires"] if x not in done))
            break
        pending.remove(ready)
        ordered.append(ready)
        if ready.get("id"):
            done.add(ready["id"])
    return ordered


def _human_pending(t: dict) -> int:
    """그 작업에서 아직 통과하지 않은 사람 확인 줄 수 — 확인 원장을 읽었으면 그 값(AI가 확인 못 한 줄 포함), 아니면 '사람 확인:' 줄 수."""
    if t["state"] == "완료" and "human_pending" not in t:
        return 0
    return int(t.get("human_pending", len(t.get("human_checks") or [])))


def schedule(reports: list[dict], config: dict, today: date) -> None:
    """내일부터 달력일 기준 고정 균등 배분. 같은 날 남은 토큰은 다음 작업으로 넘긴다 — AI 일의 예정."""
    queues = [queue(r["tasks"]) for r in reports]
    count = sum(bool(q) for q in queues)
    share = config["daily"] * (100 - config["reserve"]) // 100 // max(count, 1)
    for report, work in zip(reports, queues):
        used = 0
        end = None
        for task in work:
            remaining = max(0, task["estimate"] - task["actual"])
            if not share or (used + remaining - 1) // share >= (date.max - today).days:
                used += remaining
                task["hold"] = "예산 확인"
                continue
            task["planned_start"] = (today + timedelta(days=1 + used // share)).isoformat()
            used += remaining
            end = (today + timedelta(days=1 + (max(used, 1) - 1) // share)).isoformat()
            task["planned_end"] = end
        report["schedule"] = dict(config, projects=count, share=share if work else 0, end=end, ai_end=end,
                                  blocked=sum("hold" in t for t in report["tasks"]))
    cap = int(config.get("human_daily") or HUMAN_DAILY)
    items = []
    for ri, report in enumerate(reports):
        for ti, t in enumerate(report["tasks"]):
            n = _human_pending(t)
            if not n:
                continue
            if t["state"] == "확인 대기" and t.get("recorded") is False:
                continue
            if t["state"] == "확인 대기":
                earliest = today.isoformat()
            elif t.get("planned_end"):
                earliest = t["planned_end"]
            else:
                continue
            items.append((earliest, ri, ti, n))
    used_on: dict[str, int] = {}
    for earliest, ri, ti, n in sorted(items):
        t = reports[ri]["tasks"][ti]
        d = date.fromisoformat(earliest)
        days = []
        while len(days) < n:
            k = d.isoformat()
            if used_on.get(k, 0) < cap:
                used_on[k] = used_on.get(k, 0) + 1
                days.append(k)
            else:
                d += timedelta(days=1)
        t["human_dates"] = days
    for report in reports:
        ends = [t["human_dates"][-1] for t in report["tasks"] if t.get("human_dates")]
        report["schedule"]["human_end"] = max(ends) if ends else None
        report["schedule"]["human_daily"] = cap
