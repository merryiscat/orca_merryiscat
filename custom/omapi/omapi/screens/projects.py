"""대시보드와 프로젝트 룸."""

from datetime import date
from pathlib import Path

from omapi import store
from omapi.records import projects
from omapi.rules import deliverables, drawings, next_task, progress, wbs
from omapi.screens import calendar, reports, sessions

NEXT_SHOWN, DONE_SHOWN = 6, 6
DESIGN_STAGE = next(progress.PHASE_NAMES.index(stage) for stage, key, *_ in deliverables.ITEMS if key == "design")


def _wbs_tasks(project: str) -> list[dict]:
    return wbs.parse(progress.read_managed(project, wbs.FILE) or "")


def _color_turn(tasks: list[dict]) -> int:
    if any(t["state"] != "완료" for t in tasks):
        return 0
    return 1 if tasks else 2


def listing(tasks: dict[str, list[dict]] | None = None) -> list[dict]:
    """색 번호는 달력에 일정이 나오는 프로젝트부터 받아, 색이 모자라도 그 프로젝트끼리는 겹치지 않는다."""
    managed = store.projects()
    if tasks is None:
        tasks = {p["path"]: _wbs_tasks(p["path"]) for p in managed}
    turns = sorted((_color_turn(tasks.get(p["path"], [])), p["path"]) for p in managed)
    colors = {path: number for number, (_, path) in enumerate(turns)}
    return [{"path": p["path"], "name": p["name"], "color": colors[p["path"]]} for p in managed]


def dashboard(month: str | None) -> dict:
    start, found = calendar.month_of(month), calendar.reports()
    managed = listing({r["project"]: r["tasks"] for r in found})
    names = {p["path"]: p["name"] for p in managed}
    events = calendar.events(start, found, names)
    events += [{"date": d, "kind": "weekly", "title": "주간보고", "project": "", "name": "", "planned": False}
               for d in reports.weekly_days()]
    return {**calendar.page(start, events), "sessions": [{**p, "summary": s["summary"]} for p, s in zip(managed, sessions.last(managed))]}


def _changed(path: Path) -> str:
    try:
        return date.fromtimestamp(path.stat().st_mtime).isoformat()
    except OSError:
        return ""


def _docs(project: str, now: dict) -> list[dict]:
    out = []
    for r in deliverables.check(project, now["phase"], now["status"], ahead=True):
        if r["key"] == "design" or r["status"] in ("na", "leak"):
            continue
        file = (r["found"] or "").partition("#")[0]
        if not file and r.get("later"):
            continue
        out.append({"name": r["what"].partition(" — ")[0], "state": "missing" if not file else "locked" if r.get("locked") else
                    "ready" if r["status"] == "ok" else "off", "date": _changed(Path(project, file)) if file else "", "path": file,
                    "stage": progress.PHASE_NAMES.index(r["stage"])})
    pictures = [{"name": f"아키텍처 구성도 · {d['name']}", "state": "ready", "date": _changed(Path(project, d["path"])),
                 "path": d["path"], "stage": DESIGN_STAGE} for d in drawings.listing(project)]
    return out + (pictures or [{"name": "아키텍처 구성도", "state": "undrawn", "date": "", "path": "", "stage": DESIGN_STAGE}])


def _tasks(tasks: list[dict]) -> dict:
    """작업이 많으면 바로 다음 것만 먼저 보인다."""
    ready = {t["id"] for t in next_task.candidates(tasks)["next"]}
    by = {s: [t for t in tasks if t["state"] == s] for s in wbs.STATES}
    todo = sorted(by["할 일"], key=lambda t: t.get("id") not in ready)
    done = sorted(by["완료"], key=lambda t: t["end"], reverse=True)

    def cards(found: list[dict], shown: int | None = None) -> list[dict]:
        return [{"id": t.get("id", ""), "name": t["name"], "later": shown is not None and i >= shown} for i, t in enumerate(found)]
    return {"planned": cards(todo, NEXT_SHOWN), "doing": cards(by["진행 중"]), "waiting": cards(by["확인 대기"]),
            "done": cards(done, DONE_SHOWN)}


def room(given: str, month: str | None) -> dict:
    path = projects.resolve(given)
    managed, start, now = store.projects(), calendar.month_of(month), progress.stage(path)
    name = next((p["name"] for p in managed if p["path"] == path), Path(path).name)
    found = calendar.reports(path)
    return {"project": {"path": path, "name": name}, "stage": now["phase_index"],
            **calendar.page(start, calendar.events(start, found, {path: name})), "tasks": _tasks(found[0]["tasks"]),
            "docs": _docs(path, now), "audits": reports.audits_of(path)}
