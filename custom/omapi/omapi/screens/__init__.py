"""오마피 화면이 보일 내용."""

from collections.abc import Callable

from omapi import drawings, schedule, store, usage
from omapi.screens import ports, projects, reports, talk


def _settings(_a) -> dict:
    return {"projects": [{"path": p["path"], "name": p["name"], "managed": bool(p["managed"])} for p in store.all_projects()],
            "reserve": usage.reserve(), **schedule.settings()}


def _number(given: str | None) -> int | None:
    return int(given) if given else None


SCREENS: dict[str, Callable[..., dict]] = {
    "projects": lambda _: {"projects": projects.listing()},
    "dashboard": lambda a: projects.dashboard(a.item),
    "room": lambda a: projects.room(a.project, a.item),
    "weekly": lambda a: reports.weekly(a.project, a.item),
    "audit": lambda a: {"list": None, "report": reports.audit_report(int(a.item))} if a.item else
             {"list": reports.audit(), "report": None},
    "board": lambda a: talk.board(a.page, _number(a.item)),
    "agents": lambda _: talk.agents(),
    "lab": lambda a: talk.lab(a.project, a.kind, a.item),
    "architecture": lambda a: drawings.screen(a.item),
    "ports": lambda a: ports.ports(a.ports),
    "settings": _settings,
}
