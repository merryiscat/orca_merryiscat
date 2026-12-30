"""예약 업무가 남겨 둘 사용량. 사용률은 오르카가 이미 읽어 둔 값을 쓴다."""

import json
import subprocess
import time

from omapi import store

RESERVE = {"session": 30, "weekly": 10}
NAMES = {"session": "5시간", "weekly": "주간"}
AGENT = "claude"


def reserve() -> dict:
    return RESERVE | (store.read_json("settings.json", {}).get("reserve") or {})


def _windows() -> dict:
    try:
        r = subprocess.run(["orca", "account", "list", "--json"], capture_output=True, text=True, timeout=30)
        return json.loads(r.stdout)["result"]["rateLimits"][AGENT] or {}
    except (OSError, subprocess.TimeoutExpired, ValueError, KeyError, TypeError):
        return {}


def held() -> list[str]:
    """보호분에 든 까닭. 사용률을 읽지 못하면 막지 않는다."""
    got, now, out = _windows(), time.time() * 1000, []
    for window, keep in reserve().items():
        w = got.get(window) if isinstance(got.get(window), dict) else {}
        used, resets = w.get("usedPercent"), w.get("resetsAt")
        if not isinstance(used, (int, float)) or (isinstance(resets, (int, float)) and resets <= now):
            continue
        if used >= 100 - keep:
            out.append(f"{NAMES[window]} 사용량이 {used:g}%라 남겨 둘 {keep}%에 듦")
    return out
