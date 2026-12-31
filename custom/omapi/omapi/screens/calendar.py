"""달력에 올릴 일. 날짜가 기록에 있거나 계산된 것만 싣는다."""

from datetime import date, timedelta

from omapi import store
from omapi.rules import deliverables, progress, wbs, wbs_rules


def reports(only: str | None = None) -> list[dict]:
    """하루 몫을 프로젝트끼리 나누므로 하나만 볼 때도 모두 함께 센다."""
    paths = [p["path"] for p in store.projects()]
    if only and only not in paths:
        paths.append(only)
    out = []
    for path in paths:
        text = progress.read_managed(path, wbs.FILE) or ""
        tasks = wbs.parse(text)
        if path == only or tasks:
            for t in tasks:
                t.update(estimate=wbs.SEED.get(t["size"]), actual=0)
            problems = wbs_rules.state(text, deliverables.wbs_needed(deliverables.not_applicable(path))) if text else ["WBS가 없음"]
            out.append({"project": path, "count": len(tasks), "tasks": tasks, "problems": problems})
    wbs.schedule(out, store.wbs_settings(), date.today())
    return [r for r in out if only in (None, r["project"])]


def month_of(given: str | None) -> date:
    return date.fromisoformat(f"{given}-01") if given else date.today().replace(day=1)


def title(task: dict) -> str:
    return " ".join(x for x in (task.get("id"), task["name"]) if x)


def _spans(task: dict, today: str) -> list[tuple[str, str, bool]]:
    if task["state"] in wbs.AI_DONE:
        day = task["end"] or task["start"]
        return [(day, day, False)] if day else []
    spans = []
    if task["state"] == "진행 중" and task["start"]:
        spans.append((task["start"], today, False))
    if task.get("planned_start"):
        spans.append((task["planned_start"], task["planned_end"], True))
    return spans


def events(month: date, found: list[dict], names: dict[str, str]) -> list[dict]:
    """그 달과 화면에 함께 보이는 앞뒤 주."""
    low, high, today = month - timedelta(days=7), month + timedelta(days=42), date.today().isoformat()
    out = []
    for report in found:
        for task in report["tasks"]:
            for first, end, planned in _spans(task, today):
                day, last = max(low, date.fromisoformat(first)), min(high, date.fromisoformat(end))
                while day <= last:
                    out.append({"date": day.isoformat(), "kind": "task", "title": title(task), "project": report["project"],
                                "name": names.get(report["project"], ""), "planned": planned})
                    day += timedelta(days=1)
    return out


def page(month: date, found: list[dict]) -> dict:
    return {"month": month.isoformat()[:7], "today": date.today().isoformat(), "events": found}
