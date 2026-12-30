"""progress.md와 state.md 읽기."""

import re
from pathlib import Path

from omapi import paths

OHMYPM_DIR = "ohmypm"
STATUSES = [
    ("준비", "아직 실제 용도로 쓰기 전"),
    ("운영", "실제 용도로 쓰고 있다 — 쓰는 빈도는 상관없다"),
    ("종료", "쓰기를 끝내고 보관하거나 버리기로 했다"),
]
STATUS_NAMES = [s for s, _ in STATUSES]
PHASES = [
    ("기획", "프로젝트 전체의 기획 문서(사용자·해결할 문제·제공하는 것·범위)를 갖췄고, 그것을 바탕으로 기능·비기능 정의를 확정했고, WBS로 할 일을 나눴다"),
    ("설계", "주요 흐름·구성·데이터·인터페이스가 구현할 수 있을 만큼 정해졌다"),
    ("구현", "목표의 주요 사용 흐름이 처음부터 끝까지 이어져 돈다"),
    ("테스트", "단위·통합·사용 흐름 테스트와 성능·보안 점검을 실제로 했고, 막는 결함이 해결됐고, 문서 갱신·커밋이 끝났다"),
    ("고도화", "쓰면서 나온 추가 요구사항을 적고 반영한다 — 추가 요구가 새 목표로 정할 만큼 커지면 다음 목표를 세워 기획부터 다시"),
]
PHASE_NAMES = [s for s, _ in PHASES]
PHASE_ALIAS = {"검증": "테스트", "검토": "테스트", "완료": "고도화", "레퍼런스 수집": "기획"}
_H1 = re.compile(r"^#\s+(.+?)\s*$", re.M)
_ITEM = re.compile(r"^\s*[-*]\s+\[([ xX])\]\s+(.+?)\s*$")
_PLACEHOLDER = re.compile(r"^\((아직 |없음).*\)$")


def progress_file(project_path: str) -> Path:
    """진행도 파일. ohmyPM 저장소만 docs/에 두고 있어 그 자리도 본다."""
    root = Path(project_path)
    usual, own = root / OHMYPM_DIR / "progress.md", root / "docs" / "progress.md"
    return own if own.is_file() and not usual.exists() else usual


def _sections(text: str) -> dict[str, str]:
    """'# 제목' 단위로 나눈 {제목: 본문}. 주석(<!-- -->)은 뺀다."""
    text = re.sub(r"<!--.*?-->", "", text or "", flags=re.S)
    heads = list(_H1.finditer(text))
    return {m.group(1): text[m.end():heads[i + 1].start() if i + 1 < len(heads) else len(text)].strip()
            for i, m in enumerate(heads)}


def _meaningful(body: str) -> str:
    """뼈대 자리표시('(없음)', '(아직 …)')면 빈 문자열."""
    body = (body or "").strip()
    return "" if _PLACEHOLDER.match(body) else body


def parse_progress(text: str) -> dict:
    """progress.md → {status, phase, phase_note, goal, next_goal}. 없는 칸은 빈 값."""
    sec = _sections(text)
    status_body = _meaningful(sec.get("상태", ""))
    status = status_body.splitlines()[0].strip() if status_body else ""
    phase_body = _meaningful(sec.get("단계", ""))
    phase, _, note = (phase_body.splitlines()[0] if phase_body else "").partition("·")
    phase, note = phase.strip(), note.strip()
    phase = PHASE_ALIAS.get(phase, phase)
    goal = next((ln.strip().lstrip("#").strip() for ln in _meaningful(sec.get("목표", "")).splitlines()
                 if ln.strip() and not _ITEM.match(ln)), "")
    return {"status": status, "status_index": STATUS_NAMES.index(status) if status in STATUS_NAMES else -1,
            "phase": phase, "phase_note": note, "phase_index": PHASE_NAMES.index(phase) if phase in PHASE_NAMES else -1,
            "goal": goal, "next_goal": _meaningful(sec.get("다음 목표", ""))}


def read_managed(project_path: str, rel: str) -> str | None:
    """프로젝트 안 관리 파일을 연결 경로를 따라가지 않고 읽는다(없거나 연결이면 None)."""
    try:
        data = paths.read_bytes(Path(project_path), rel)
    except (paths.UnsafePath, OSError):
        return None
    return None if data is None else data.decode("utf-8", errors="replace")


def _bullets(body: str) -> list[str]:
    """state.md 한 절 → 줄 목록(앞의 '- ' 떼고, 자리표시면 빈 목록)."""
    body = _meaningful(body)
    return [re.sub(r"^\s*[-*]\s+", "", ln).strip() for ln in body.splitlines() if ln.strip()]


def _state(project_path: str) -> dict:
    sec = _sections(read_managed(project_path, f"{OHMYPM_DIR}/state.md") or "")
    return {"blocked": _bullets(sec.get("막힌 것", "")), "next": _bullets(sec.get("다음", ""))}


def stage(project_path: str) -> dict:
    """프로젝트의 상태·단계·목표와 막힌 것·다음."""
    f = progress_file(project_path)
    raw = read_managed(project_path, f.relative_to(project_path).as_posix())
    return {**parse_progress(raw or ""), "has_file": raw is not None, "file": str(f), **_state(project_path)}


def stage_problems(got: dict) -> list[str]:
    out = []
    if got["status"] and got["status_index"] < 0:
        out.append(f"'# 상태'가 {'·'.join(STATUS_NAMES)}가 아님: {got['status']}")
    if got["phase"] and got["phase_index"] < 0:
        out.append(f"'# 단계'가 {'·'.join(PHASE_NAMES)}가 아님: {got['phase']}")
    return out
