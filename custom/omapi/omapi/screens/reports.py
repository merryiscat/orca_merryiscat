"""주간보고와 감리."""

import contextlib
import json
import re

from omapi import store
from omapi.records import project_files, projects
from omapi.records.boards import FINDING_KEYS
from omapi.rules import deliverables, progress, wbs

AUDIT_KINDS = {"security": "보안 감리", "deliverables": "산출물 감리", "quality": "코드 감리", "design": "화면 감리"}
AUDIT_SKILLS = {"security": "security-review, insecure-defaults, personal-data",
                "deliverables": "spec-to-code-compliance, docs-sync-audit, deliverables-audit",
                "quality": "silent-failure-hunter, test-gap-analyzer, code-simplifier", "design": "design-review"}
TRIGGERS = {"user": "직접 실행", "monthly": "월 1회", "phase": "단계 전환"}
FIELDS = {"상태": "status", "금주 실적": "done", "금주 진행사항": "done", "이번 주": "done", "차주 목표": "next",
          "차주 진행할 사항": "next", "다음": "next", "이슈": "issues", "문제": "issues"}
ORDER = ("막힘", "빠짐", "주의", "순조")
_DAY = re.compile(r"\d{4}-\d{2}-\d{2}")
_BULLET = re.compile(r"^\s*[-*]\s+")


def _overalls() -> dict[str, str]:
    with contextlib.closing(store.open_db()) as db:
        return {r["room"][8:]: r["body"] for r in db.execute("SELECT room, body FROM messages WHERE room GLOB 'weekly::????-??-??'")}


def _missed(day: str) -> dict[str, str]:
    with contextlib.closing(store.open_db()) as db:
        return {r["project"]: r["why"] for r in db.execute("SELECT project, why FROM weekly_missed WHERE day = ?", (day,))}


def _day_shares(managed: list[dict], day: str) -> list[dict]:
    """그날의 몫과 빠진 까닭. 먼저 볼 것이 앞에 온다."""
    missed, out = _missed(day), []
    for p in managed:
        body = _shares(p["path"]).get(day)
        if body or p["path"] in missed:
            out.append(_share(p["name"], p["path"], body or f"**빠짐** ·\n{missed[p['path']]}"))
    return sorted(out, key=lambda s: ORDER.index(s["status"]) if s["status"] in ORDER else len(ORDER))


def _shares(path: str) -> dict[str, str]:
    text = progress.read_managed(path, project_files.WEEKLY) or ""
    parts = re.split(r"^## (\d{4}-\d{2}-\d{2})[ \t]*$", text, flags=re.M)
    got = {day: body.strip() for day, body in zip(parts[1::2], parts[2::2])}
    with contextlib.closing(store.open_db()) as db:
        rows = db.execute("SELECT room, body FROM messages WHERE room GLOB 'weekly::*' AND author = 'ohmyPM' AND substr(room, 21) = ? "
                          "ORDER BY id", (path,))
        return {r["room"][8:18]: r["body"] for r in rows} | got


def weekly_days() -> list[str]:
    days = set(_overalls())
    for p in store.projects():
        days |= set(_shares(p["path"]))
    return sorted((d for d in days if _DAY.fullmatch(d)), reverse=True)


def _share(name: str, project: str | None, body: str) -> dict:
    out = {"name": name, "project": project, "status": "", "done": [], "next": [], "issues": [], "text": ""}
    kept = []
    for line in body.splitlines():
        label, colon, value = _BULLET.sub("", line).partition(":")
        field = FIELDS.get(label.strip(" *"))
        if m := re.match(r"\s*\*\*(\S+)\*\*\s*·", line):
            out["status"] = m.group(1)
        elif field == "status":
            out["status"] = value.strip()
        elif field and value.strip():
            out[field].append(value.strip())
        elif line.strip() and not re.match(r"[-*\s]*(전부터 남은|WBS|#)", line):
            kept.append(line)
    if not (out["done"] or out["next"] or out["issues"]):
        out["text"] = "\n".join(kept)
    return out


def _confirmations(path: str) -> dict:
    """사용자가 확인할 줄. 작업이 완료되면 닫힌 것으로 본다."""
    tasks = wbs.parse(progress.read_managed(path, wbs.FILE) or "")
    ended = sorted((t for t in tasks if t["state"] == "완료" and t.get("human_checks")), key=lambda t: t["end"], reverse=True)
    return {"open": progress.stage(path)["blocked"] + [c for t in tasks if t["state"] == "확인 대기" for c in t.get("human_checks", [])],
            "closed": [c for t in ended[:10] for c in t["human_checks"]]}


def weekly(project: str | None, day: str | None) -> dict:
    managed = [{"path": p["path"], "name": p["name"]} for p in store.projects()]
    days = weekly_days()
    day = day if day in days else (days[0] if days else None)
    out = {"projects": managed, "days": days, "day": day, "overall": [], "one": None}
    if project:
        path = projects.resolve(project)
        name = next((p["name"] for p in managed if p["path"] == path), path.rsplit("/", 1)[-1])
        body = _shares(path).get(day or "")
        return out | {"one": {"path": path, "name": name, **_confirmations(path), "share": _share(name, path, body) if body else None}}
    paths = {p["name"]: p["path"] for p in managed}
    parts = re.split(r"^## +(.+?)[ \t]*$", _overalls().get(day or "", ""), flags=re.M)
    overall = [_share(name, paths.get(name), body) for name, body in zip(parts[1::2], parts[2::2])]
    if day and not overall:
        overall = _day_shares(managed, day)
    return out | {"overall": overall}


def _findings(row) -> tuple[list[dict], dict]:
    got = json.loads(row["findings"] or "[]")
    return (got.get("findings") or [], got.get("review") or {}) if isinstance(got, dict) else (got, {})


def _brief(row) -> dict:
    left = [f for f in _findings(row)[0] if not f.get("fixed")]
    state = ("running" if row["status"] in ("running", "queued") else "failed" if row["status"] != "done" else
             "fixing" if left else "fixed" if _findings(row)[0] else "clean")
    return {"id": row["id"], "kind": row["kind"], "kindName": AUDIT_KINDS.get(row["kind"], row["kind"]), "state": state,
            "left": len(left), "high": sum(f.get("severity") == "high" for f in left), "date": (row["created_at"] or "")[:10]}


def _latest(rows: list) -> dict[tuple[str, str], dict]:
    """마지막 감리. 실패한 것만 있으면 실패를 보인다."""
    out: dict[tuple[str, str], dict] = {}
    for row in rows:
        key, brief = (row["project"], row["kind"]), _brief(row)
        if key not in out or out[key]["state"] == "failed" != brief["state"]:
            out[key] = brief
    return out


def _rows(where: str = "1", *values) -> list:
    with contextlib.closing(store.open_db()) as db:
        return db.execute(f"SELECT * FROM audits WHERE {where} ORDER BY id DESC", values).fetchall()


def audits_of(path: str) -> list[dict]:
    got = _latest(_rows("project = ?", path))
    return sorted(got.values(), key=lambda b: list(AUDIT_KINDS).index(b["kind"]) if b["kind"] in AUDIT_KINDS else len(AUDIT_KINDS))


def _verdicts(path: str, review: dict) -> list[dict]:
    """완료로 판정한 항목은 뺀다."""
    given = [(v.get("id"), v.get("name"), v.get("status")) for v in review.get("verdicts") or []]
    if not given and not review.get("hold"):
        text = progress.read_managed(path, deliverables.REQ_FILE) or ""
        given = [(r["id"], r["name"], r["audit"]) for r in deliverables.requirements_state(text)[1]]
    return [{"id": i, "name": n or "", "verdict": v} for i, n, v in given if v and not v.startswith("완료")]


def audit_report(number: int) -> dict:
    row = next(iter(_rows("id = ?", number)), None)
    if row is None:
        raise ValueError(f"감리 {number}이 없음")
    found, review = _findings(row)
    head, _, rest = (row["summary"] or row["error"] or "").strip().partition("\n")
    managed = {p["path"]: p["name"] for p in store.projects()}
    order = {"high": 0, "medium": 1, "low": 2}
    return {**_brief(row), "project": row["project"], "name": managed.get(row["project"], row["project"].rsplit("/", 1)[-1]),
            "trigger": TRIGGERS.get(row["trigger"], ""), "phase": row["phase"] or "", "headline": head,
            "unchecked": [_BULLET.sub("", ln).strip() for ln in rest.splitlines() if ln.strip()],
            "verdicts": _verdicts(row["project"], review) if row["kind"] == "deliverables" else [],
            "findings": [{**{k: str(f.get(k) or "") for k in sorted(FINDING_KEYS)}, "fixed": bool(f.get("fixed"))}
                         for f in sorted(found, key=lambda f: order.get(f.get("severity"), 3))],
            "older": [{"id": r["id"], "date": r["created_at"][:10]} for r in
                      _rows("project = ? AND kind = ? AND id < ? AND status = 'done'", row["project"], row["kind"], number)]}


def audit() -> dict:
    latest, rows = _latest(_rows()), []
    for p in store.projects():
        cells = {kind: latest[(p["path"], kind)] for kind in AUDIT_KINDS if (p["path"], kind) in latest}
        if cells:
            rows.append({"path": p["path"], "name": p["name"], "cells": cells})
    rows.sort(key=lambda r: max(c["id"] for c in r["cells"].values()), reverse=True)
    return {"rows": rows, "kinds": [{"kind": k, "name": n, "skill": AUDIT_SKILLS[k]} for k, n in AUDIT_KINDS.items()]}
