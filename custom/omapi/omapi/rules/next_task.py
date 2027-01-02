"""다음 할 일 후보. 이번 목표(●)와 그 선행 작업을 먼저 본다."""

from collections import Counter
from datetime import date

from omapi.rules import wbs


def _deps(t: dict) -> list[str]:
    return [x.strip() for x in (t.get("deps") or "").replace("·", ",").split(",") if x.strip() not in ("", "-", "—")]


def candidates(tasks: list[dict], today: str | None = None) -> dict:
    """→ {next: [작업], held: [{id, name, reason}]}. 확인 대기는 AI가 할 일이 끝난 것이라 뒤 작업을 막지 않는다."""
    today = today or date.today().isoformat()
    counts = Counter(t["id"] for t in tasks if t.get("id"))
    by_id = {t["id"]: t for t in tasks if t.get("id") and counts[t["id"]] == 1}
    done = {i for i, t in by_id.items() if t["state"] in wbs.AI_DONE}
    scope = {i for i, t in by_id.items() if t.get("goal") == "●"} or set(by_id)
    stack = list(scope)
    while stack:
        for d in _deps(by_id[stack.pop()]):
            if d in by_id and d not in scope:
                scope.add(d)
                stack.append(d)
    out = {"next": [], "held": []}
    for t in tasks:
        if t["state"] in wbs.AI_DONE or (t.get("id") in by_id and t["id"] not in scope):
            continue
        waiting = [d for d in _deps(t) if d not in done]
        if not t.get("id") or counts[t["id"]] > 1:
            why = "번호가 없거나 겹침"
        elif missing := [d for d in waiting if d not in by_id]:
            why = "없는 선행 번호 " + ", ".join(missing)
        elif waiting:
            why = "선행 대기 " + ", ".join(waiting)
        elif not t["state"]:
            why = "상태를 읽지 못함"
        elif not t.get("checks"):
            why = "'확인:' 줄이 없음"
        elif t["state"] == "할 일" and t["start"] > today:
            why = f"시작일 {t['start']} 전"
        else:
            out["next"].append({k: t.get(k, "") for k in ("id", "name", "state", "size", "phase", "todo", "output")})
            continue
        out["held"].append({"id": t.get("id", ""), "name": t["name"], "reason": why})
    out["next"].sort(key=lambda t: t["state"] != "진행 중")
    return out
