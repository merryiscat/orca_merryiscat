"""omapi 명령. 모델을 부르지 않고, 사용자 대신 답하거나 설정을 바꾸는 명령을 두지 않는다."""

import argparse
import json
import os
import re
import shlex
import sqlite3
import subprocess
import sys
from datetime import date, datetime
from pathlib import Path

from omapi import drawings, schedule, services, store, usage
from omapi.guard import push, scan
from omapi.migrate import cards
from omapi.migrate import move as moving
from omapi.records import boards, journal, project_files, projects, talks
from omapi.rules import deliverables, next_task, progress, wbs
from omapi.screens import SCREENS, calendar, talk
from omapi.search import index, sources

FAILED, BAD_INPUT, NOT_NOW, NOT_WRITTEN, BLOCKED = 1, 2, 3, 4, 5
HOOKS = Path(__file__).resolve().parents[1] / "hooks"
OFF_SHAPE = ("format", "changed", "old", "leak")


def _text(given: str) -> str:
    text = project_files.clean(sys.stdin.read() if given == "-" else given)
    if not text:
        raise ValueError("글이 비었음")
    return text


def _one_line(given: str) -> str:
    return " ".join(_text(given).split())


def _body(given: str) -> str:
    text = _text(given)
    if re.search(r"^#{1,2}\s", text, re.M):
        raise ValueError("글 안에 '#'나 '##' 제목을 넣지 않음. 기록 파일의 절이 나뉘어 버림")
    return text


def _day(given: str | None) -> str:
    return date.fromisoformat(given).isoformat() if given else date.today().isoformat()


def _now() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _read_wbs(project: str) -> str:
    return progress.read_managed(project, wbs.FILE) or ""


def cmd_stage(a) -> tuple[int, dict]:
    project = projects.resolve(a.project)
    fields = {}
    if a.to:
        fields["phase"] = a.to + (f" · {_one_line(a.note)}" if a.note else "")
    elif a.note:
        raise ValueError("--note는 --to와 함께 씀")
    fields |= {k: v for k, v in (("status", a.status), ("goal", a.goal and _body(a.goal)),
                                 ("next_goal", a.next_goal and _body(a.next_goal))) if v}
    if fields:
        before = progress.stage(project)["phase"]
        got = journal.write(project, "progress", fields=fields)
        if a.to:
            talks.phase_moved(project, before, a.to)
        return 0, got
    got = progress.stage(project)
    problems = progress.stage_problems(got)
    return FAILED if problems else 0, {"project": project, **got, "problems": problems}


def cmd_docs(a) -> tuple[int, dict]:
    project = projects.resolve(a.project)
    now = progress.stage(project)
    rows = deliverables.check(project, now["phase"], now["status"], ahead=a.ahead)
    for r in rows:
        r["mark"] = deliverables.MARK[r["status"]]
    wrong = [r["key"] for r in rows if r["status"] in OFF_SHAPE and not r.get("later")]
    return FAILED if wrong else 0, {"project": project, "phase": now["phase"], "docs": rows, "wrong": wrong,
                                    "next": (deliverables.next_missing(rows) or {}).get("key")}


def cmd_wbs(a) -> tuple[int, dict]:
    project = projects.resolve(a.project) if a.project else None
    if a.task or a.state:
        if not (project and a.task and a.state):
            raise ValueError("상태를 바꾸려면 프로젝트와 --task, --state를 함께 적음")
        if a.state == "완료" and project_files.task_after_done(project, a.task) != "완료":
            raise journal.NotManaged(f"{a.task}번은 사용자가 확인할 줄이 남아 있어 완료로 적지 않음")
        project_files.set_task(_read_wbs(project), a.task, a.state, _day(None))
        return 0, journal.write(project, "task", task=a.task, state=a.state, day=_day(None))
    got = calendar.reports(project)
    return FAILED if project and got[0]["problems"] else 0, got[0] if project else {"projects": got}


def _bots() -> list[dict]:
    try:
        r = subprocess.run(["orca", "bot", "list", "--json"], capture_output=True, text=True, timeout=8)
        return json.loads(r.stdout)["result"]["bots"]
    except (OSError, subprocess.TimeoutExpired, ValueError, KeyError, TypeError):
        return []


def cmd_next(a) -> tuple[int, dict]:
    wanted = [projects.resolve(a.project)] if a.project else [p["path"] for p in store.projects()]
    names = {p["path"]: p["name"] for p in store.projects()}
    bots = {b.get("name"): {"id": b.get("id"), "name": b.get("name")} for b in _bots() if not b.get("paused")}
    out = []
    for path in wanted:
        got = next_task.candidates(wbs.parse(_read_wbs(path)))
        if got["next"] or a.project:
            out.append({"project": path, "bot": bots.get(f"{names.get(path)} 담당"), **got})
    return 0, {"projects": out}


def cmd_done(a) -> tuple[int, dict]:
    project = projects.resolve(a.project)
    state = project_files.task_after_done(project, a.wbs) if a.wbs else ""
    if a.wbs:
        project_files.set_task(_read_wbs(project), a.wbs, state, _day(None))
    got = journal.write(project, "done", summary=_one_line(a.summary), by=_one_line(a.by), task=a.wbs or "", state=state,
                        day=_day(None), at=_now())
    return 0, {**got, **({"state": state} if state else {})}


def cmd_state(a) -> tuple[int, dict]:
    body = _body(a.text)
    if not a.replace and "\n" not in body and not body.startswith(("- ", "* ")):
        body = f"- {body}"
    return 0, journal.write(projects.resolve(a.project), "state", section=a.section, body=body, replace=a.replace)


def cmd_weekly(a) -> tuple[int, dict]:
    if a.missed:
        return 0, {"written": [boards.add_missed(projects.resolve(a.project), _one_line(a.missed), _day(a.date), _now())]}
    if not a.text:
        raise ValueError("프로젝트와 글을 함께 적음")
    body = _body(a.text)
    if not re.search(r"^[-*] \S", body, re.M):
        raise ValueError("주간보고 몫은 '- '로 시작하는 줄로 적음")
    return 0, journal.write(projects.resolve(a.project), "weekly", day=_day(a.date), body=body)


def cmd_audit(a) -> tuple[int, dict]:
    project = projects.resolve(a.project)
    findings = boards.check_findings(_text(a.findings)) if a.findings else []
    return 0, {"written": [boards.add_audit(project, _one_line(a.kind), progress.stage(project)["phase"], _text(a.summary),
                                            findings, _now())]}


def cmd_lab(a) -> tuple[int, dict]:
    title, body, day = _one_line(a.title), _text(a.text), _day(a.date)
    if not a.project:
        return 0, {"written": [boards.add_lab_note(a.by, title, body, day, a.weekly)]}
    source = f"\n출처: {_one_line(a.source)}" if a.source else ""
    return 0, journal.write(projects.resolve(a.project), "proposal", title=f"{day} · {a.by} · {title}",
                            body=_body(body) + source)


def cmd_board(a) -> tuple[int, dict]:
    by = _one_line(a.by)
    if a.react:
        target, number = ("comment", a.comment) if a.comment else ("post", a.post)
        if not number or (target, a.react) not in boards.COUNTERS:
            raise ValueError("반응할 --post나 --comment를 적음. 댓글에는 view가 없음")
        return 0, {"written": [boards.react(target, number, by, a.react)]}
    if a.post:
        return 0, {"written": [boards.add_comment(a.post, by, _text(a.text), a.comment)]}
    if not a.title:
        raise ValueError("새 글에는 --title을 적음")
    return 0, {"written": [boards.add_post(projects.resolve(a.project), by, _one_line(a.title), _text(a.text), _day(a.date))]}


def cmd_search(a) -> tuple[int, dict]:
    if a.counts:
        return 0, {"counts": index.counts()}
    if not a.words:
        raise ValueError("찾을 말을 적음")
    project = projects.resolve(a.project) if a.project else None
    return 0, {"results": index.search(" ".join(a.words), a.kind, project, a.limit)}


def cmd_check(a) -> tuple[int, dict]:
    if a.what == "commit":
        got = {"blocked": [], **scan.scan_staged(os.getcwd())}
        if not got["ok"]:
            got["blocked"].append(f"비밀값 검사를 끝내지 못함: {got['error']}")
    else:
        if not a.url:
            raise ValueError("원격 이름과 주소를 적음")
        got = push.check(os.getcwd(), a.remote, a.url, sys.stdin.read())
    code = BLOCKED if got["blocked"] else FAILED if got["findings"] or got["more"] else 0
    return code, {k: got[k] for k in ("blocked", "findings", "more")}


def cmd_missing(a) -> tuple[int, dict]:
    if a.work == "audit":
        return 0, {"missing": talks.audits_due(store.projects())}
    return 0, {"missing": boards.missing(a.work, _day(a.date), store.projects())}


def cmd_talk(a) -> tuple[int, dict]:
    if a.what == "start":
        return 0, talks.start(a.minutes or schedule.settings()["talkMinutes"], datetime.now())
    if a.what == "read":
        by = _one_line(a.by or "")
        got = talk.for_writer(a.post, by)
        if a.post and got["post"]["author"] != by:
            boards.react("post", a.post, by, "view")
        return 0, got
    return 0, talks.end(datetime.now())


def cmd_learn(a) -> tuple[int, dict]:
    project = projects.resolve(a.project)
    name = next((p["name"] for p in store.projects() if p["path"] == project), Path(project).name)
    return 0, {"written": [talks.learn(project, name, _one_line(a.lesson), datetime.now())]}


def cmd_schedule(a) -> tuple[int, dict]:
    return 0, schedule.apply() if a.apply else schedule.settings()


def cmd_may_run(a) -> tuple[int, dict]:
    why = usage.held()
    if a.work == "audit" and not talks.audits_due(store.projects()):
        why.append("감리할 것이 없음")
    return FAILED if why else 0, {"run": not why, "why": why}


def _given_json(empty):
    got = json.loads(sys.stdin.read() or "null")
    if type(got) is not type(empty):
        raise ValueError("표준 입력의 모양이 다름")
    return got


def cmd_read(a) -> tuple[int, dict]:
    if a.screen == "room" and not a.project:
        raise ValueError("룸은 --project와 함께 읽음")
    a.ports = _given_json([]) if a.screen == "ports" else []
    return 0, SCREENS[a.screen](a)


def cmd_service(a) -> tuple[int, dict]:
    if a.to == "start":
        return 0, services.start(a.id)
    if not a.pid:
        raise ValueError("끌 때는 확인한 프로세스 번호를 --pid로 적음")
    return 0, services.stop(a.id, a.pid)


def cmd_drawing(a) -> tuple[int, dict]:
    if a.what == "new":
        return 0, drawings.new(_one_line(a.title or ""), a.project or "")
    if not a.id:
        raise ValueError("그림 번호를 적음")
    if a.what == "delete":
        return 0, drawings.delete(a.id)
    return 0, drawings.save(a.id, a.version, _given_json({})) if a.what == "save" else drawings.export(a.id, _given_json({}))


def cmd_order(a) -> tuple[int, dict]:
    got = store.put_order([projects.resolve(p) for p in a.projects])
    return 0, {"written": ["project_order"], "order": [p["path"] for p in got]}


def cmd_cards(a) -> tuple[int, dict]:
    project = projects.resolve(a.project)
    if not a.close:
        return 0, {"left": cards.left(project)}
    kind, _, number = a.close.partition(":")
    if kind not in cards.QUERIES or not number.isdigit():
        raise ValueError("--close는 card:번호나 decision:번호")
    return 0, {"left": len(cards.close(project, kind, int(number), a.item, a.why and _one_line(a.why), _now()))}


def cmd_move(a) -> tuple[int, dict]:
    got = moving.move(a.run, Path(a.old_home), Path(a.old_config))
    return 0 if got["ok"] else FAILED, got


def cmd_hook_env(_a) -> tuple[int, dict]:
    # GIT_CONFIG_KEY_n은 쓰지 않는다. 이름에 KEY가 든 변수를 지우는 에이전트에서 git이 모두 멈춘다.
    ours = f"'core.hooksPath={HOOKS}'"
    before = os.environ.get("GIT_CONFIG_PARAMETERS", "")
    return 0, {"env": {"GIT_CONFIG_PARAMETERS": before if ours in before else f"{before} {ours}".strip()}}


def _parser() -> argparse.ArgumentParser:
    top = argparse.ArgumentParser(prog="omapi", description="프로젝트 기록을 읽고 쓰고 점검한다. 모든 명령에 --json을 붙일 수 있다.",
                                  epilog="글 자리에 -를 적으면 표준 입력에서 읽는다.")
    subs = top.add_subparsers(dest="command", required=True, metavar="명령")

    def add(name: str, handler, help: str):
        p = subs.add_parser(name, help=help, description=help)
        p.set_defaults(handler=handler)
        return p

    p = add("stage", cmd_stage, "단계와 진행도를 보거나 적기")
    p.add_argument("project")
    p.add_argument("--to", choices=progress.PHASE_NAMES)
    p.add_argument("--note")
    p.add_argument("--status", choices=progress.STATUS_NAMES)
    p.add_argument("--goal")
    p.add_argument("--next-goal")
    p = add("docs", cmd_docs, "산출물의 유무와 모양")
    p.add_argument("project")
    p.add_argument("--ahead", action="store_true", help="뒤 단계 산출물도 함께")
    p = add("wbs", cmd_wbs, "작업 목록과 모양, 예정 날짜. 작업 상태 적기")
    p.add_argument("project", nargs="?")
    p.add_argument("--task")
    p.add_argument("--state", choices=wbs.STATES)
    p = add("next", cmd_next, "다음 할 일 후보와 담당 봇")
    p.add_argument("project", nargs="?")
    p = add("done", cmd_done, "끝난 일 적기")
    p.add_argument("project")
    p.add_argument("summary")
    p.add_argument("--by", required=True, help="한 사람")
    p.add_argument("--wbs", help="WBS 번호")
    p = add("state", cmd_state, "state.md에 적기")
    p.add_argument("project")
    p.add_argument("text")
    p.add_argument("--section", choices=list(project_files.SECTIONS), default="now")
    p.add_argument("--replace", action="store_true", help="그 절을 통째로 바꿈")
    p = add("weekly", cmd_weekly, "주간보고 몫 적기")
    p.add_argument("project")
    p.add_argument("text", nargs="?")
    p.add_argument("--date")
    p.add_argument("--missed", help="몫을 적지 못한 까닭")
    p = add("audit", cmd_audit, "감리 결과 적기")
    p.add_argument("project")
    p.add_argument("summary")
    p.add_argument("--kind", required=True)
    p.add_argument("--findings", help="지적 목록 JSON")
    p = add("lab", cmd_lab, "랩실 문서나 프로젝트에 보내는 제안 적기")
    p.add_argument("text")
    p.add_argument("--by", required=True, help="연구원")
    p.add_argument("--title", required=True)
    p.add_argument("--project", help="적으면 그 프로젝트의 proposals.md에")
    p.add_argument("--source", help="출처 주소")
    p.add_argument("--weekly", action="store_true", help="주간 리포트로")
    p.add_argument("--date")
    p = add("board", cmd_board, "게시글, 댓글, 반응 적기")
    p.add_argument("project")
    p.add_argument("text", nargs="?", default="")
    p.add_argument("--by", required=True, help="글쓴이")
    p.add_argument("--title")
    p.add_argument("--post", type=int, help="댓글이나 반응을 달 글")
    p.add_argument("--comment", type=int, help="반응이나 답글을 달 댓글")
    p.add_argument("--react", choices=["like", "dislike", "view"])
    p.add_argument("--date")
    p = add("search", cmd_search, "기록 찾기")
    p.add_argument("words", nargs="*")
    p.add_argument("--kind", choices=list(sources.KINDS))
    p.add_argument("--project")
    p.add_argument("--limit", type=int, default=8)
    p.add_argument("--counts", action="store_true", help="종류마다 문서 수")
    p = add("check", cmd_check, "커밋·푸시 전 검사 (git 훅이 부름)")
    p.add_argument("what", choices=["commit", "push"])
    p.add_argument("remote", nargs="?")
    p.add_argument("url", nargs="?")
    p = add("missing", cmd_missing, "그날 몫이 빠진 프로젝트. audit은 단계가 넘어가 감리할 것")
    p.add_argument("work", choices=["weekly", "audit", "board"])
    p.add_argument("--date")
    p = add("talk", cmd_talk, "게시판 토론을 열고, 글을 읽고, 닫기. 닫으면 점수를 적음")
    p.add_argument("what", choices=["start", "read", "end"])
    p.add_argument("--post", type=int, help="읽을 글. 조회로 센다")
    p.add_argument("--by", help="읽는 사람")
    p.add_argument("--minutes", type=int, help="적지 않으면 설정의 토론 시간")
    p = add("learn", cmd_learn, "토론에서 배운 것 적기")
    p.add_argument("project")
    p.add_argument("lesson")
    p = add("schedule", cmd_schedule, "예약 업무의 요일과 시각. --apply면 PM 봇의 예약을 설정에 맞춤")
    p.add_argument("--apply", action="store_true")
    p = add("may-run", cmd_may_run, "예약 업무를 지금 돌려도 되는지")
    p.add_argument("work", choices=list(schedule.JOBS))
    p = add("read", cmd_read, "오마피 화면의 내용")
    p.add_argument("screen", choices=list(SCREENS))
    p.add_argument("--project", help="랩실에서는 연구원")
    p.add_argument("--page", type=int, default=1)
    p.add_argument("--item", help="달, 날짜, 번호, 문서처럼 화면 안에서 고른 것")
    p.add_argument("--kind", choices=["notes", "principles", "records"], help="랩실 문서의 갈래")
    p = add("service", cmd_service, "등록된 서비스 켜고 끄기")
    p.add_argument("id")
    p.add_argument("to", choices=["start", "stop"])
    p.add_argument("--pid", type=int)
    p = add("drawing", cmd_drawing, "아키텍처 그림 만들기, 저장, 산출물로 내보내기, 삭제")
    p.add_argument("what", choices=["new", "save", "export", "delete"])
    p.add_argument("id", nargs="?")
    p.add_argument("--version", type=int, default=0)
    p.add_argument("--title")
    p.add_argument("--project")
    p = add("order", cmd_order, "프로젝트 목록의 차례 적기. 적지 않은 프로젝트는 그 뒤에 지금 차례대로 남음")
    p.add_argument("projects", nargs="+", metavar="project")
    p = add("cards", cmd_cards, "ohmyPM에 열려 있는 카드와 결정. 봇 항목으로 옮긴 것을 적음")
    p.add_argument("project")
    p.add_argument("--close", help="card:번호나 decision:번호")
    p.add_argument("--item", help="옮긴 봇 항목의 번호")
    p.add_argument("--why", help="옮기지 않은 까닭")
    p = add("move", cmd_move, "ohmyPM의 기록 옮기기. --run이 없으면 세기만 함")
    p.add_argument("--run", action="store_true")
    p.add_argument("--from", dest="old_home", default=str(moving.OLD_HOME))
    p.add_argument("--from-config", dest="old_config", default=str(moving.OLD_CONFIG))
    add("hook-env", cmd_hook_env, "세션에 git 훅을 거는 환경 변수")
    return top


def _show(command: str, got: dict) -> str:
    """사람이 읽는 출력."""
    if command == "check":
        lines = [f"막음: {b}" for b in got["blocked"]]
        lines += [f"비밀값: {f['file']}" + (f":{f['line']}" if f["line"] else "") + f" {f['kind']}"
                  + (f" (커밋 {f['commit']}, 번호 {f['id']})" if f["commit"] else "") for f in got["findings"]]
        return "\n".join(lines + ([f"그 밖에 {got['more']}건"] if got["more"] else []))
    if command == "hook-env":
        return "\n".join(f"export {k}={shlex.quote(v)}" for k, v in got["env"].items())
    if command == "docs" and "docs" in got:
        return "\n".join(f"[{r['mark']}] {r['stage']} {r['key']} {r['found'] or ''} {r['note']}".rstrip() for r in got["docs"])
    if command == "search" and "results" in got:
        return "\n\n".join(f"{r['title']}" + (f" › {r['section']}" if r["section"] else "") + f"\n{r['path']}\n{r['body'][:400]}"
                           for r in got["results"]) or "찾은 것이 없음"
    if command == "may-run":
        return "\n".join(got["why"])
    if "written" in got:
        return "나중에 적힘" if got.get("later") else "적음: " + ", ".join(got["written"])
    if command == "wbs" and "tasks" in got:
        rows = [f"{t['id']}\t{t['state']}\t{t['name']}\t{t.get('planned_end') or t.get('hold') or ''}" for t in got["tasks"]]
        return "\n".join([*rows, *(f"어긋남: {p}" for p in got["problems"])])
    return json.dumps(got, ensure_ascii=False, indent=2)


def main(argv: list[str]) -> int:
    as_json = "--json" in argv
    a = _parser().parse_args([x for x in argv if x != "--json"])
    try:
        code, got = a.handler(a)
    except journal.WriteFailed as e:
        code, got = NOT_WRITTEN, {"error": str(e)}
    except (journal.NotManaged, store.BrokenSettings, moving.MoveFailed, schedule.OrcaFailed) as e:
        code, got = NOT_NOW, {"error": str(e)}
    except ValueError as e:
        code, got = BAD_INPUT, {"error": str(e)}
    except (OSError, sqlite3.Error) as e:
        code, got = NOT_WRITTEN, {"error": f"기록하지 못함: {e}"}
    if as_json:
        print(json.dumps(got, ensure_ascii=False, indent=2))
    elif text := got.get("error") or _show(a.command, got):
        print(text, file=sys.stderr if code else sys.stdout)
    return code
