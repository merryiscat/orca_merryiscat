"""WBS 모양 검사. 파일을 읽지 않는다."""

from omapi.rules import wbs

PHASES = ("설계", "보완", "구현", "테스트")
UI_FILE = "docs/ui.html"
REQUIREMENTS = "docs/requirements.html"
FLOW = "docs/test-report.html#flow"
NEEDED = ("design", "ui", "data", "interfaces", "modules", "permissions", "readme", "setup",
          "test_unit", "test_integration", "test_flow", "test_performance", "test_security", "log")
MAX_PROBLEMS = 15


def _outputs(t: dict) -> str:
    return " ".join((t.get("output") or "").split())


def _has(t: dict, path: str) -> bool:
    """산출물 칸에 그 경로가 있나 — 절(#id)이 붙은 경로는 절까지, '*'가 든 경로는 앞부분까지 맞춘다."""
    out = _outputs(t)
    return path.split("*")[0] in out if "*" in path else path in out


def _ids(text: str) -> list[str]:
    return [x for x in (s.strip() for s in (text or "").replace("·", ",").split(",")) if x]


def _reach(tasks: dict[str, dict], start: str) -> set[str]:
    """start가 기다리는 작업 전부(선행의 선행까지)."""
    seen, todo = set(), list(_ids(tasks[start].get("deps", "")))
    while todo:
        x = todo.pop()
        if x in seen or x not in tasks:
            continue
        seen.add(x)
        todo.extend(_ids(tasks[x].get("deps", "")))
    return seen


def _cycle(tasks: dict[str, dict]) -> list[str]:
    return [i for i in tasks if i in _reach(tasks, i)]


def state(html: str, needed: list[tuple[str, str, list[str]]]) -> list[str]:
    """WBS 글 → 어긋난 것(사람이 읽는 문장) 목록. 비면 통과."""
    rows = wbs.parse(html)
    if not rows:
        return ["작업표(id=\"wbs\")를 읽지 못함"]
    head = rows[0]
    cols = (("id", "번호"), ("phase", "단계"), ("todo", "할 일"), ("output", "산출물"),
            ("deps", "먼저 할 작업"))
    lack = [name for key, name in cols if key not in head]
    if lack:
        return ["없는 칸: " + ", ".join(lack)]
    p: list[str] = []
    tasks: dict[str, dict] = {}
    dup = []
    for t in rows:
        if t["id"] in tasks:
            dup.append(t["id"])
        tasks[t["id"]] = t
    if dup:
        p.append("겹치는 번호: " + ", ".join(dup))
    if blank := [t["name"][:20] for t in rows if not t["id"]]:
        p.append("번호가 빈 작업: " + ", ".join(blank))
    if odd := [t["id"] for t in rows if t["phase"] not in PHASES]:
        p.append(f"단계가 {'·'.join(PHASES)}가 아닌 작업: " + ", ".join(odd))
    if nosize := [t["id"] for t in rows if not t["size"]]:
        p.append("크기가 빈 작업: " + ", ".join(nosize))
    if nocheck := [t["id"] for t in rows if not t.get("checks")]:
        p.append("'확인:' 줄이 없는 작업: " + ", ".join(nocheck))
    if unknown := sorted({d for t in rows for d in _ids(t["deps"]) if d not in tasks}):
        p.append("없는 선행 번호: " + ", ".join(unknown))
    if cyc := _cycle(tasks):
        p.append("선행 관계가 돌고 도는 작업: " + ", ".join(cyc))
    goal = {i for i, t in tasks.items() if t.get("goal")}
    if loose := [i for i in goal if not _reach(tasks, i) <= goal]:
        p.append("이번 목표(●)인데 선행 작업이 ●가 아닌 작업: " + ", ".join(loose))

    by = {ph: [i for i, t in tasks.items() if t["phase"] == ph] for ph in PHASES}
    for _, name, paths in needed:
        if not any(_has(t, path) for t in rows for path in paths):
            p.append(f"이 산출물을 내는 작업이 없음: {name}({paths[0]})")
    ui = [i for i in by["설계"] if _has(tasks[i], UI_FILE)]
    want_ui = any(key == "ui" for key, _, _ in needed)
    if want_ui and ui and (late := [i for i in ui if _ids(tasks[i]["deps"])]):
        p.append("화면 설계 작업은 선행 없이 맨 먼저 — 선행이 걸린 작업: " + ", ".join(late))
    if want_ui and ui and (later := [i for i in ui if not tasks[i].get("goal")]) and goal:
        p.append("화면 설계 작업이 이번 목표(●)가 아님: " + ", ".join(later))
    fix = by["보완"]
    if want_ui:
        if not fix:
            p.append(f"보완 작업이 없음 — 화면 설계에서 드러난 것을 정의서({REQUIREMENTS})에 반영하는 작업")
        for i in fix:
            if not _has(tasks[i], REQUIREMENTS):
                p.append(f"보완 작업 {i}의 산출물에 {REQUIREMENTS}이 없음")
            if ui and not set(ui) <= _reach(tasks, i):
                p.append(f"보완 작업 {i}가 화면 설계 작업({', '.join(ui)}) 뒤가 아님")
        if ui and fix and (early := [i for i in by["설계"] if i not in ui and not set(fix) <= _reach(tasks, i)]):
            p.append("나머지 설계 작업이 보완 작업 뒤가 아님: " + ", ".join(early))
    gate_ids = set(fix) or set(by["설계"])
    if gate_ids and (early := [i for i in by["구현"] if not gate_ids & _reach(tasks, i)]):
        p.append(f"구현 작업이 {'보완' if fix else '설계'} 작업 뒤가 아님: " + ", ".join(early))
    built = set(by["구현"])
    if loose := [i for i in by["테스트"] if not built & _reach(tasks, i)]:
        p.append("테스트 작업이 구현 작업 뒤가 아님: " + ", ".join(loose))
    tested = set().union(*(_reach(tasks, i) for i in by["테스트"])) if by["테스트"] else set()
    if untested := [i for i in by["구현"] if i not in tested]:
        p.append("어느 테스트 작업도 기다리지 않는 구현 작업: " + ", ".join(untested))
    if back := [i for i in by["설계"] + fix if _reach(tasks, i) & (built | set(by["테스트"]))]:
        p.append("설계·보완 작업이 구현·테스트 작업을 기다림: " + ", ".join(back))
    if big := [i for i in by["구현"] if tasks[i]["size"] == "큼"]:
        p.append("구현 작업은 작음·보통으로 나눈다 — 큼: " + ", ".join(big))
    flows = [i for i in by["테스트"] if _has(tasks[i], FLOW)]
    if nohuman := [i for i in flows if not tasks[i].get("human_checks")]:
        p.append("사용 흐름 테스트 작업에 '사람 확인:' 줄이 없음: " + ", ".join(nohuman))
    return p[:MAX_PROBLEMS]
