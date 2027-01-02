"""포트 화면. 열린 포트는 오르카가 찾아 넘겨주고, 여기서는 프로젝트와 등록된 서비스에 맞춘다."""

import os
import subprocess

from omapi import store
from omapi.guard.secrets import redact

AGENTS = {"claude", "codex", "opencode", "gemini", "cursor-agent", "pi"}


def folder_of(pid: int) -> str:
    try:
        return os.path.realpath(os.readlink(f"/proc/{pid}/cwd"))
    except OSError:
        pass
    try:
        r = subprocess.run(["lsof", "-a", "-p", str(pid), "-d", "cwd", "-Fn"], capture_output=True, text=True, timeout=3)
    except (OSError, subprocess.TimeoutExpired):
        return ""
    return next((ln[1:] for ln in r.stdout.splitlines() if ln.startswith("n")), "")


def inside(folder: str, project: str) -> bool:
    root = os.path.realpath(project)
    return folder == root or folder.startswith(root + os.sep)


def command_of(pid: int) -> str:
    try:
        r = subprocess.run(["ps", "-o", "command=", "-p", str(pid)], capture_output=True, text=True, timeout=3)
    except (OSError, subprocess.TimeoutExpired):
        return ""
    return redact(r.stdout.strip())[:300]


def _open(listed: list) -> dict[int, dict]:
    out: dict[int, dict] = {}
    for p in listed:
        if isinstance(p, dict) and isinstance(p.get("port"), int):
            out.setdefault(p["port"], p)
    return out


def ports(listed: list) -> dict:
    managed, found = store.projects(), _open(listed)
    names = {p["path"]: p["name"] for p in managed}
    services = [s for s in store.read_json("services.json", []) if s.get("project") in names]
    taken = {s["port"] for s in services}
    rows = [{"id": s["id"], "path": s["project"], "name": names[s["project"]], "label": s.get("name") or "", "port": s["port"],
             "pid": found.get(s["port"], {}).get("pid"), "running": s["port"] in found, "command": redact(s.get("command") or ""),
             "url": found.get(s["port"], {}).get("url") or ""} for s in services]
    loose, others = [], []
    for port, p in sorted(found.items()):
        if port in taken:
            continue
        pid = p.get("pid")
        folder = folder_of(pid) if pid else ""
        owner = max((m for m in managed if folder and inside(folder, m["path"])), key=lambda m: len(m["path"]), default=None)
        command = command_of(pid) if owner else ""
        # 에이전트가 자기와 말하려고 연 포트는 서비스가 아니다.
        if owner and os.path.basename(command.split(" ")[0]) not in AGENTS:
            loose.append({"port": port, "path": owner["path"], "name": owner["name"], "command": command})
        else:
            others.append({"port": port, "process": p.get("process") or ""})
    return {"services": sorted(rows, key=lambda r: (r["name"], r["port"])), "loose": loose, "others": others}
