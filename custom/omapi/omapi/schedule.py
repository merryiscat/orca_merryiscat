"""설정에 적힌 요일과 시각을 PM 봇의 오르카 예약으로 맞춘다. 오르카가 없는 곳에서는 아무것도 하지 않는다."""

import json
import os
import re
import shlex
import subprocess
from pathlib import Path

from omapi import store
from omapi.records.projects import main_folder

PM_BOT = "PM 봇"
ZONE = "Asia/Seoul"
DAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
OFF = "off"
# 처음 시각은 ohmyPM이 돌던 때다. 처음에는 모두 꺼 둔다 — ohmyPM과 두 번 돌지 않게.
JOBS = {
    "weekly": ("주간보고", "06:00"),
    "audit": ("감리", "04:00"),
    "board": ("게시판 토론", "06:00"),
    "lab": ("랩실 조사", "05:00"),
    "next": ("다음 일 시작", "09:00"),
}
TALK_MINUTES = 30
CUSTOM = main_folder(Path(__file__).resolve().parents[3]) / "custom"


class OrcaFailed(Exception):
    pass


def settings() -> dict:
    given = store.read_json("settings.json", {})
    saved = given.get("schedule") if isinstance(given.get("schedule"), dict) else {}
    jobs = {}
    for job, (_, time) in JOBS.items():
        one = saved.get(job) if isinstance(saved.get(job), dict) else {}
        day, at = one.get("day"), one.get("time")
        jobs[job] = {"day": day if day in (*DAYS, "daily") else OFF,
                     "time": at if isinstance(at, str) and re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", at) else time}
    minutes = given.get("talkMinutes")
    return {"jobs": jobs, "talkMinutes": minutes if isinstance(minutes, int) and 1 <= minutes <= 180 else TALK_MINUTES}


def rule(day: str, time: str) -> str:
    hour, minute = map(int, time.split(":"))
    every = "FREQ=DAILY" if day == "daily" else f"FREQ=WEEKLY;BYDAY={day[:2].upper()}"
    return f"{every};BYHOUR={hour};BYMINUTE={minute}"


def _orca(*args: str) -> dict:
    try:
        r = subprocess.run(["orca", *args, "--json"], capture_output=True, text=True, timeout=20)
        got = json.loads(r.stdout)
    except (OSError, subprocess.TimeoutExpired, ValueError) as e:
        raise OrcaFailed(f"오르카를 부르지 못함: {e}") from e
    if not got.get("ok"):
        raise OrcaFailed(str((got.get("error") or {}).get("message") or "오르카가 거절함"))
    return got["result"]


def _wanted(job: str, day: str, time: str) -> dict:
    name = JOBS[job][0]
    return {"name": f"오마피 {name}", "rrule": rule(day, time),
            "prompt": f"{CUSTOM / 'skills' / 'pm-bot' / 'SKILL.md'} 를 읽고 '{name}'을 한다. 예약으로 깨어난 것이다.",
            "precheck": f"{shlex.quote(str(CUSTOM / 'omapi' / 'bin' / 'omapi'))} may-run {job}"}


def _same(have: dict, want: dict) -> bool:
    return (have.get("enabled") and have.get("rrule") == want["rrule"] and have.get("prompt") == want["prompt"]
            and (have.get("precheck") or {}).get("command") == want["precheck"] and have.get("timezone") == ZONE)


def apply() -> dict:
    """PM 봇이 없으면 bot이 False다. 봇을 만든 뒤 다시 부르면 이어진다."""
    if os.environ.get("ORCA_CUSTOM_HOME"):
        # 시험용 설정으로 쓰던 오르카의 예약을 바꾸지 않는다.
        return {"bot": False, "changed": []}
    bot = next((b for b in _orca("bot", "list")["bots"] if b.get("name") == PM_BOT), None)
    if not bot:
        return {"bot": False, "changed": []}
    mine = {a["name"]: a for a in _orca("automations", "list")["automations"] if (a.get("bot") or {}).get("botId") == bot["id"]}
    changed = []
    for job, at in settings()["jobs"].items():
        want = _wanted(job, at["day"] if at["day"] != OFF else "daily", at["time"])
        have = mine.get(want["name"])
        if at["day"] == OFF:
            if have and have.get("enabled"):
                _orca("automations", "edit", have["id"], "--disabled")
                changed.append(job)
            continue
        if have and _same(have, want):
            continue
        fields = ["--trigger", want["rrule"], "--timezone", ZONE, "--prompt", want["prompt"], "--precheck", want["precheck"]]
        if have:
            _orca("automations", "edit", have["id"], *fields, "--enabled")
        else:
            _orca("automations", "create", "--name", want["name"], "--bot", PM_BOT, *fields)
        changed.append(job)
    return {"bot": True, "changed": changed}
