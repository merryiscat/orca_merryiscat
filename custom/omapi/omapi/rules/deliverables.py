"""단계마다 있어야 할 산출물의 유무와 모양."""

import functools
import html
import re
from html.parser import HTMLParser
from pathlib import Path

from omapi import paths
from omapi.gitutil import git
from omapi.rules import drawings, progress, wbs, wbs_rules
from omapi.rules.progress import PHASE_NAMES

BY_SESSION = {"plan", "references"}
SESSION_NOTE = "사용자가 대화 세션에서 쓴다 — 담당이 새로 쓰거나 다시 구성하지 않는다"
BY_USER = BY_SESSION | {"design", "interview_result"}
ITEMS = [
    ("기획", "plan", ["docs/plan.md"],
     "기획 문서 — 프로젝트 전체의 기획 한 개(사용자·해결할 문제·제공하는 것·포함/제외 범위·사용 흐름도). 목표·단계마다 새로 쓰지 않는다", None),
    ("기획", "references", ["docs/references.html"],
     "레퍼런스 수집 — 기획 문서를 바탕으로 모은 참고 자료(서비스·디자인·기술)와 무엇을 가져올지. 결론을 앞에 두고 상세는 접어 쓴다", None),
    ("기획", "interview_plan", ["docs/interview-plan.html"],
     "인터뷰 계획서 — 기획 문서·레퍼런스로 정하지 못해 사용자에게 물을 것(개요·알아낼 것·질문 표 id=\"questions\")", None),
    ("기획", "interview_result", ["docs/interview-result.html"],
     "인터뷰 결과서 — 계획서의 질문에 룸에서 받은 답만 붙인 것(답 표 id=\"answers\" — '받은 답'이 빈 줄 없이 다 차야 있음)", None),
    ("기획", "requirements", ["docs/requirements.html"],
     "기능 정의서·비기능 정의서 — 기획 문서와 레퍼런스 수집·인터뷰 결과로 확정한 기능(id=\"functional\")·비기능(id=\"nonfunctional\")을"
     " 항목마다 ID(FR-001·NFR-001)로 한 줄씩, 기획 때 증명 계획과 증명 산출물을 함께 정한다", None),
    ("기획", "wbs", ["docs/wbs.html"],
     "WBS — 기능·비기능 정의를 작업 단위로 쪼갠 표(id=\"wbs\": 번호·단계(설계·보완·구현·테스트)·묶음·작업·할 일·나온 정의 항목·크기·상태·시작·끝 — 나온 정의 항목은 정의서 항목의 ID와 이름)."
     " 할 일 칸에 '확인:'(AI가 테스트로)·'사람 확인:'(사용자가 써 보고) 줄, 상태는 할 일·진행 중·확인 대기·완료."
     " 뒤 단계 산출물마다 그것을 내는 작업이 있다. 작업량은 토큰으로 센다(숫자는 코드가)", None),
    ("설계", "design", ["docs/arch/design/*.png"],
     "시스템 아키텍처 설계서 — 아키텍처 메이커로 그린 그림(전체 구성·주요 처리 흐름·외부 연결·배치)", "소프트웨어 프로젝트면"),
    ("설계", "ui", ["docs/ui.html"],
     "화면 설계서(UI/UX) — 모든 화면을 링크로 이은 와이어프레임(docs/ui/wireframe.html: 홈·화면·수정사항)과, 그것을 걸고 화면 목록·요소·상태를"
     " 적은 docs/ui.html(2026-12-22 사용자 결정: 화면마다 그림 한 장이 아니라 눌러 보는 와이어프레임으로, 담당이 만든다)", "사용자 화면이 있으면"),
    ("설계", "data", ["docs/design.html#data"], "데이터베이스 설계서 — 데이터 관계도·주요 필드·제약·저장·삭제 정책(+ 실제 스키마)",
     "데이터를 저장하면"),
    ("설계", "interfaces", ["docs/interfaces.html"],
     "인터페이스 설계서 — 목록·요청·응답·인증·오류·호출 순서(필드·타입은 OpenAPI 등 명세 원본 기준)", "API·외부 연동이 있으면"),
    ("설계", "modules", ["docs/modules.html"],
     "프로그램·모듈 설계서 — 디렉토리 구조(id=\"tree\", 폴더별 역할)·모듈 나눔·모듈별 책임·의존 방향·주요 함수와 처리 순서", "코드 프로젝트면"),
    ("설계", "permissions", ["docs/permissions.html"],
     "권한 설계서 — 누가(역할) 어떤 데이터·파일·기능에 접근하나, 인증 방식, 권한 경계도", "사용자·역할이나 접근 제한이 있으면"),
    ("구현", "schema", ["migrations", "alembic", "schema.sql", "db/schema.sql", "src/db/schema.sql", "prisma/schema.prisma"],
     "DB 스키마 및 마이그레이션", "DB를 쓰면"),
    ("구현", "build", ["dist", "build", "out", "target", ".next"], "빌드 결과물", "빌드하는 프로젝트면"),
    ("구현", "env_example", [".env.example"], ".env.example — 필요한 키 이름과 설명(값 없이)", None),
    ("구현", "secret", [".gitignore"], ".gitignore — .env 같은 비밀값·빌드 결과물을 빼고, 실제로 커밋 안 됨(점검)", None),
    ("구현", "readme", ["README.md"], "README — 무엇을 하는지, 실행 방법 요약, 산출물 링크", None),
    ("구현", "lock", ["uv.lock", "package-lock.json", "pnpm-lock.yaml", "yarn.lock", "poetry.lock", "Cargo.lock", "go.sum"],
     "의존성 잠금 파일", "코드 프로젝트면"),
    ("구현", "setup", ["docs/setup.md"], "설치·운영 안내 — 설치·설정·실행·종료·테스트 명령·백업·복원·장애 대응",
     "실행 가능한 프로젝트면"),
    ("테스트", "tests", ["tests", "test"], "자동 테스트 코드", "테스트할 코드가 있으면"),
    ("테스트", "test_unit", ["docs/test-report.html#unit"],
     "단위 테스트 결과 — 돌린 명령·통과/실패 수·실패한 것과 이유·돌린 커밋", "테스트할 코드가 있으면"),
    ("테스트", "test_integration", ["docs/test-report.html#integration"],
     "통합 테스트 결과 — 모듈끼리·DB·API·외부 연동이 이어져 도는지(확인한 연결마다 결과)", "모듈·DB·API·외부 연동이 이어지면"),
    ("테스트", "test_flow", ["docs/test-report.html#flow"],
     "사용 흐름 테스트 결과 — 사용자가 쓰는 순서대로 처음부터 끝까지(흐름마다 한 일·기대·결과)", None),
    ("테스트", "test_performance", ["docs/test-report.html#performance"],
     "성능 점검 결과 — 비기능 정의서의 성능 항목마다(ID와 이름으로) 잰 값·통과 여부", "비기능 정의서에 성능 기준이 있으면"),
    ("테스트", "test_security", ["docs/test-report.html#security"],
     "보안 점검 결과 — 비밀값·인증·권한·입력 검사·외부 공개 범위를 점검한 결과", "사용자 입력·인증·비밀값·외부 공개가 있으면"),
    ("테스트", "log", ["docs/log.md"], "검증 기록 — 확인한 것별 결과·실행한 테스트·실패·미확인·검증한 버전", None),
    ("테스트", "mistakes", ["docs/mistakes.md"], "사고·재발 방지 기록 — 증상·원인·해결·재발 방지책·확인 방법", "사고가 났으면"),
    ("고도화", "additional", ["docs/requirements.html#additional"],
     "추가 요구사항 — 쓰면서 나온 추가 요구를 정의서의 '추가 개발 사항' 표(id=\"additional\")에 항목마다 ID로 한 줄씩."
     " 왜는 내용에 괄호로, 항목마다 증명 계획과 증명 산출물을 함께 정한다", None),
]
ITEMS_OLD = {"data": ["docs/design.md"], "interfaces": ["docs/interfaces.md"]}
PROOF_STAGES = ("설계", "구현", "테스트")
PROOF_CATALOG = {what.partition(" — ")[0]: key for stage, key, _, what, _ in ITEMS if stage in PROOF_STAGES}
PLAN_SECTIONS = ["사용자", "해결할 문제", "제공하는 것", "범위", "사용 흐름도"]
PLAN_REVIEW = "검토 필요"
_FENCE = re.compile(r"^(```|~~~).*?^\1[ \t]*$", re.S | re.M)
_MD_HEAD = re.compile(r"^#{1,6}[ \t]+(?:\d+[.)][ \t]*)?(.+?)[ \t]*$", re.M)
_TOP_BULLET = re.compile(r"^[-*][ \t]+\S", re.M)
SKELETON_MAX = 80
_NOISE = re.compile(r"<(style|script)\b.*?</\1\s*>|<!--.*?-->", re.S | re.I)
_TEMPLATE_VER = re.compile(r"""<p\s+class\s*=\s*["']ver["'][^>]*>[^<]*YYYY-MM-DD""")
_NA_LINE = re.compile(r"^\s*[-*]\s+([a-z_]+)\s*[:：]\s*(.+?)\s*$")
LOCK_STAGE = "기획"
DELTA_SECTIONS = ["추가 개발 사항", "수정 사항"]
DELTA_IDS = ["additional", "changes"]
OPEN_KEYS = {"plan", "requirements", "wbs"}
OPEN_NOTE = "화면 설계가 끝날 때까지 본문을 고쳐 쓴다 — 두 절을 만들지 않는다"
LOCK_SKIP_COMPARE = {"wbs"}
LOCK_NOTE = "확정 — 원문은 고치지 않는다. 뒤에 생긴 것은 '추가 개발 사항'·'수정 사항' 절에만 더한다"
CHANGED_NOTE = "확정된 문서의 원문이 바뀌어 있다 — 원문을 마지막 커밋 것으로 되돌리고, 바뀐 내용은 '추가 개발 사항'·'수정 사항' 절에 옮길 것"
INTERVIEW_PLAN, INTERVIEW_RESULT = "docs/interview-plan.html", "docs/interview-result.html"
NO_DELTA = {"interview_plan": INTERVIEW_PLAN, "interview_result": INTERVIEW_RESULT}
_ELSEWHERE = "기능·비기능 정의서(없으면 기획 문서)의 '추가 개발 사항'·'수정 사항' 절"
LOCK_NOTE_NO_DELTA = f"확정 — 고치지 않고 절도 더하지 않는다. 뒤에 정한 것은 {_ELSEWHERE}에 적는다"
CHANGED_NOTE_NO_DELTA = f"확정된 문서의 원문이 바뀌어 있다 — 마지막 커밋 것으로 되돌리고, 바뀐 내용은 {_ELSEWHERE}에 적을 것"
QUESTIONS_ID, ANSWERS_ID, ANSWER_COLUMN = "questions", "answers", "받은 답"
REQ_FILE = "docs/requirements.html"
PLAN_COLUMN = "증명 계획"
PROOF_COLUMN = "증명 산출물"
AUDIT_COLUMN = "감리 확인"
AUDIT_VERDICTS = ("완료", "미완료", "증명 부족", "판정 보류")
PROOF_DROPPED = "뺌"
REQ_ADDED, REQ_CHANGES = DELTA_IDS
REQ_ORIGINAL = ["functional", "nonfunctional"]
REQ_TABLES = {
    "functional": ("기능 정의", r"FR-\d{3}", ["ID", "이름", "내용", "우선순위", "출처", PLAN_COLUMN, PROOF_COLUMN, AUDIT_COLUMN]),
    "nonfunctional": ("비기능 정의", r"NFR-\d{3}", ["ID", "구분", "이름", "내용", "출처", PLAN_COLUMN, PROOF_COLUMN, AUDIT_COLUMN]),
    REQ_ADDED: ("추가 개발 사항", r"N?FR-\d{3}", ["날짜", "ID", "이름", "내용", PLAN_COLUMN, PROOF_COLUMN, AUDIT_COLUMN]),
    REQ_CHANGES: ("수정 사항", r"N?FR-\d{3}", ["날짜", "ID", "정했던 것", "바뀐 것"]),
}
REQ_EXAMPLE = {"functional": "FR-001", "nonfunctional": "NFR-001", REQ_ADDED: "FR-001·NFR-001", REQ_CHANGES: "FR-001·NFR-001"}
_MD_LEVEL = re.compile(r"^(#{1,6})[ \t]+(?:\d+[.)][ \t]*)?(.+?)[ \t]*$", re.M)
_VER_LINE_MD = re.compile(r"^>[^\n]*산출물 버전[^\n]*\n?", re.M)
_VER_LINE_HTML = re.compile(r"""<p\s+class\s*=\s*["']ver["'][^>]*>.*?</p\s*>""", re.S | re.I)
_MD_LINK = re.compile(r"\[([^\]\n]*)\]\([^)\n]*\)")
_MERMAID_HTML = re.compile(r"""<(pre|div)\b[^>]*class\s*=\s*["'][^"']*\bmermaid\b[^"']*["'][^>]*>.*?</\1\s*>""", re.S | re.I)


def _upto(phase: str, status: str) -> int:
    """요구할 마지막 단계의 번호. 종료면 -1(아무것도 안 묻는다), 운영이면 적어도 테스트까지, 단계를 모르면 기획."""
    if status == "종료":
        return -1
    i = PHASE_NAMES.index(phase) if phase in PHASE_NAMES else PHASE_NAMES.index("기획")
    return max(i, PHASE_NAMES.index("테스트")) if status == "운영" else i


def _present(root: Path, cands: list[str]) -> str | None:
    for c in cands:
        rel, _, anchor = c.partition("#")
        p = root / rel
        if p.is_dir() and not p.is_symlink() and any(p.iterdir()):
            return c
        if p.is_file() and not p.is_symlink():
            if not rel.endswith((".md", ".html")):
                return c
            try:
                body = p.read_text(encoding="utf-8", errors="replace")
            except OSError:
                continue
            if _counts(body, anchor):
                return c
    return None


def _counts(body: str, anchor: str = "") -> bool:
    """문서 글이 산출물로 세어지나 — 안 쓴 틀이 아니고, 그 id의 절이 있거나(경로에 '#id'가 붙은 것) 뼈대보다 길다."""
    if _TEMPLATE_VER.search(body):
        return False
    body = _NOISE.sub("", body)
    if anchor:
        return bool(re.search(rf"""\bid\s*=\s*["']{re.escape(anchor)}["']""", body))
    return len(re.sub(r"<[^>]+>", "", body).strip()) >= SKELETON_MAX


def _starts(title: str, name: str) -> bool:
    """제목이 그 절 이름인가 — '범위 (포함·제외)'는 맞고 '사용자와 문제'는 '사용자'가 아니다."""
    return title.startswith(name) and not title[len(name):len(name) + 1].isalnum()


def _plan_text_state(body: str) -> tuple[list[str], int]:
    """기획 문서 글 → (형식에서 빠진 절 이름, '검토 필요' 절에 남은 줄 수)."""
    body = _FENCE.sub("", _NOISE.sub("", body))
    heads = list(_MD_HEAD.finditer(body))
    lack = [s for s in PLAN_SECTIONS if not any(_starts(h.group(1), s) for h in heads)]
    review = 0
    for i, h in enumerate(heads):
        if _starts(h.group(1), PLAN_REVIEW):
            end = heads[i + 1].start() if i + 1 < len(heads) else len(body)
            review += len(_TOP_BULLET.findall(body[h.end():end]))
    return lack, review


def plan_state(root: Path) -> tuple[list[str], int]:
    """기획 문서(docs/plan.md)가 형식에 맞나 → (빠진 절 이름, '검토 필요' 절에 남은 줄 수). 읽을 수 없으면 ([], 0)."""
    p = root / "docs" / "plan.md"
    try:
        body = "" if p.is_symlink() else p.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return [], 0
    return _plan_text_state(body)


_INLINE = {"a", "b", "strong", "i", "em", "code", "span", "u", "s", "sub", "sup", "mark", "small", "wbr"}
_VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}


class _Rows(HTMLParser):
    """그 id의 표를 줄마다 칸으로 뽑는다 — 칸의 글자(칸 안의 목록·줄바꿈은 빈칸 하나로), 칸 안 <code>의 글자, 읽은 글에서."""

    def __init__(self, table_id: str, text: str):
        super().__init__(convert_charrefs=True)
        self.table_id, self.found = table_id, False
        self.rows: list[list[str]] = []
        self.codes: list[list[list[str]]] = []
        self.spans: list[list[tuple[int, int]]] = []
        self._lines = [0] + [i + 1 for i, c in enumerate(text) if c == "\n"]
        self._depth = 0
        self._holder: list | None = None
        self._row: list | None = None
        self._buf: list[str] | None = None
        self._code: list[str] | None = None
        self._codes: list[str] = []
        self._start = 0

    def _at(self) -> int:
        line, col = self.getpos()
        return self._lines[min(line, len(self._lines)) - 1] + col

    def _close_cell(self, end: int):
        if self._buf is not None:
            self._row[0].append(" ".join("".join(self._buf).split()))
            self._row[1].append(self._codes)
            self._row[2].append((self._start, end))
            self._buf = self._code = None

    def _close_row(self, end: int):
        self._close_cell(end)
        if self._row is not None:
            self.rows.append(self._row[0])
            self.codes.append(self._row[1])
            self.spans.append(self._row[2])
            self._row = None

    def handle_starttag(self, tag, attrs):
        if tag == "table":
            if self._depth:
                self._depth += 1
            elif not self.found and (self._holder or dict(attrs).get("id") == self.table_id):
                self.found, self._depth, self._holder = True, 1, None
        elif self._holder and tag == self._holder[0]:
            self._holder[1] += 1
        elif (not self.found and not self._depth and self._holder is None and tag not in _VOID
              and dict(attrs).get("id") == self.table_id):
            self._holder = [tag, 1]
        elif self._depth == 1:
            if tag == "tr":
                self._close_row(self._at())
                self._row = ([], [], [])
            elif tag in ("td", "th") and self._row is not None:
                self._close_cell(self._at())
                self._buf, self._codes = [], []
                self._start = self._at() + len(self.get_starttag_text() or "")
        if self._buf is not None:
            if tag == "code":
                self._code = []
            elif tag not in _INLINE:
                self._buf.append(" ")

    def handle_endtag(self, tag):
        if self._buf is not None:
            if tag == "code" and self._code is not None:
                self._codes.append(" ".join("".join(self._code).split()))
                self._code = None
            elif tag not in _INLINE:
                self._buf.append(" ")
        if tag == "table" and self._depth:
            if self._depth == 1:
                self._close_row(self._at())
            self._depth -= 1
        elif self._holder and tag == self._holder[0]:
            self._holder[1] -= 1
            if not self._holder[1]:
                self._holder = None
        elif self._depth == 1:
            if tag in ("td", "th"):
                self._close_cell(self._at())
            elif tag == "tr":
                self._close_row(self._at())

    def handle_data(self, data):
        if self._buf is not None:
            self._buf.append(data)
            if self._code is not None:
                self._code.append(data)


@functools.lru_cache(maxsize=128)
def _table(text: str, table_id: str) -> _Rows | None:
    """주석·스타일·스크립트를 뺀 글에서 그 id의 표를 읽는다."""
    p = _Rows(table_id, text)
    try:
        p.feed(text)
        p.close()
    except Exception:
        return None
    return p if p.found else None


def table_rows(body: str, table_id: str) -> list[list[str]] | None:
    """그 id의 표(또는 그 id의 절 안의 첫 표) → 줄마다 칸 글자 목록(첫 줄이 제목 칸). 그런 표가 없으면 None."""
    p = _table(_NOISE.sub("", body), table_id)
    return p.rows if p else None


_UI_IMG = re.compile(r"""<img\b[^>]*\bsrc\s*=\s*["']ui/([^"'?#]+\.svg)["']""", re.I)
WIREFRAME = "docs/ui/wireframe.html"
_UI_WIRE = re.compile(r"""\bhref\s*=\s*["']ui/wireframe\.html(?:#[^"']*)?["']""", re.I)
_WIRE_EMPTY = "<title>프로젝트 이름 — 와이어프레임</title>"


def has_wireframe(html: str | None, root) -> bool:
    """화면 설계서가 와이어프레임을 걸었고, 그것이 있으며 틀 그대로가 아니다."""
    body = _read(Path(root), WIREFRAME) if html and _UI_WIRE.search(html) else ""
    return bool(body) and _WIRE_EMPTY not in body


def ui_drawings(html: str | None, root) -> list[str]:
    """화면 설계서가 건 화면 그림 중 실제 있는 것 — docs/ui.html 기준 상대 주소 ui/<이름>.svg."""
    if not html:
        return []
    return [f"docs/ui/{n}" for n in dict.fromkeys(_UI_IMG.findall(html))
            if "/" not in n and ".." not in n and paths.exists(Path(root), f"docs/ui/{n}")]


def interview_left(result: str, plan: str = "") -> int | None:
    """인터뷰에서 아직 답을 못 받은 질문 수 — 0이면 다 물은 것이다."""
    rows = table_rows(result, ANSWERS_ID)
    if not rows or ANSWER_COLUMN not in rows[0]:
        return None
    at = rows[0].index(ANSWER_COLUMN)
    asked = [r for r in rows[1:] if any(r)]
    answered = sum(1 for r in asked if len(r) > at and r[at])
    questions = sum(1 for r in (table_rows(plan, QUESTIONS_ID) or [])[1:] if any(r))
    left = max(len(asked), questions) - answered
    return left if answered or left else None


def _req_title(sid: str) -> str:
    return REQ_TABLES[sid][0]


def _proof_change(item: dict, changed: str, codes: list[str]) -> None:
    """'수정 사항'의 한 줄은 한 칸만 바꾼다."""
    if changed.startswith(PROOF_DROPPED):
        item["dropped"] = True
    field, sep, value = changed.partition(" — ")
    if sep and field == PLAN_COLUMN:
        item["plan"] = value
    elif sep and field == PROOF_COLUMN:
        item.update(proof=value, codes=codes, legacy=False)


def requirements_state(body: str) -> tuple[list[str], list[dict]]:
    """정의서 글 → (형식에서 어긋난 것, 항목 [{id, name, added, plan, proof, codes, legacy, dropped}]). 원문 표 둘은 있어야 하고,."""
    text = _NOISE.sub("", body)
    problems, by_id, dup = [], {}, []
    for sid, (title, pattern, cols) in REQ_TABLES.items():
        p = _table(text, sid)
        if p is None or not p.rows:
            if sid in REQ_ORIGINAL or re.search(rf"""\bid\s*=\s*["']{sid}["']""", text):
                problems.append(f"'{title}' 표 없음")
            continue
        if not any(_starts(h, PLAN_COLUMN) for h in p.rows[0]):
            cols = [c for c in cols if c not in (PLAN_COLUMN, AUDIT_COLUMN)]
        lack = [c for c in cols if not any(_starts(h, c) for h in p.rows[0])]
        if lack:
            problems.append(f"'{title}' 표에 없는 칸: " + ", ".join(lack))
            continue
        at = {c: next(i for i, h in enumerate(p.rows[0]) if _starts(h, c)) for c in cols}
        rows = [(r, cs) for r, cs in zip(p.rows[1:], p.codes[1:]) if any(r)]
        bad, unknown, odd = 0, [], []
        for r, cs in rows:
            cell = lambda c: r[at[c]] if c in at and at[c] < len(r) else ""
            codes = lambda c: [s for s in cs[at[c]] if s] if at[c] < len(cs) else []
            if sid == REQ_CHANGES:
                ids = re.findall(pattern, cell("ID"))
                bad += not ids
                for rid in ids:
                    if rid in by_id:
                        _proof_change(by_id[rid], cell("바뀐 것"), codes("바뀐 것"))
                    elif rid not in unknown:
                        unknown.append(rid)
                continue
            rid = cell("ID")
            if not re.fullmatch(pattern, rid):
                bad += 1
                continue
            if rid in by_id and rid not in dup:
                dup.append(rid)
            legacy = PLAN_COLUMN not in at
            by_id[rid] = {"id": rid, "name": cell("이름"), "added": sid == REQ_ADDED, "proof": cell(PROOF_COLUMN),
                          "plan": cell(PLAN_COLUMN), "legacy": legacy, "codes": codes(PROOF_COLUMN),
                          "dropped": legacy and cell(PROOF_COLUMN).startswith(PROOF_DROPPED), "audit": cell(AUDIT_COLUMN)}
            if cell(AUDIT_COLUMN) and not cell(AUDIT_COLUMN).startswith(AUDIT_VERDICTS):
                odd.append(rid)
        if bad:
            problems.append(f"'{title}' 표에서 ID가 {REQ_EXAMPLE[sid]} 꼴이 아닌 줄 {bad}")
        if unknown:
            problems.append(f"'{title}' 표에 정의에 없는 ID: " + ", ".join(unknown))
        if odd:
            problems.append(f"'{title}' 표의 {AUDIT_COLUMN} 칸이 감리 판정({'·'.join(AUDIT_VERDICTS)})으로 시작하지 않는 줄: "
                            + ", ".join(odd))
        if sid == "functional" and not rows:
            problems.append(f"'{title}' 표에 항목이 없음")
    if dup:
        problems.append("겹치는 ID: " + ", ".join(dup))
    return problems, list(by_id.values())


def _proof_ref(code: str) -> tuple[str, str, str] | None:
    """증명 산출물 칸의 <code> 하나 → (경로, 절 id, 이름). '경로#id'는 그 파일 안의 절, '경로::이름'은 그 파일 안의 이름."""
    rel, anchor, name = code.strip(), "", ""
    if "::" in rel:
        rel, name = rel.split("::", 1)
    elif "#" in rel:
        rel, anchor = rel.split("#", 1)
    rel = rel.strip().removeprefix("./").rstrip("/")
    if not rel or rel.startswith(("/", "~")) or "\\" in rel or re.match(r"[A-Za-z]:", rel):
        return None
    if any(p in ("", ".", "..") for p in rel.split("/")):
        return None
    return rel, anchor.strip(), name.strip()


def _proof_found(root: Path, code: str, cache: dict) -> bool:
    """증명 산출물 경로 하나가 실제로 있나 — 파일·비지 않은 폴더, '#id'면 그 절, '::이름'이면 그 이름이 파일에 있다."""
    ref = _proof_ref(code)
    if ref is None:
        return False
    rel, anchor, name = ref
    if paths.is_dir(root, rel):
        return not (anchor or name) and any((root / rel).iterdir())
    if rel not in cache:
        try:
            data = paths.read_bytes(root, rel)
        except (paths.UnsafePath, OSError):
            data = None
        cache[rel] = None if data is None else data.decode("utf-8", errors="replace")
    text = cache[rel]
    if text is None:
        return False
    if anchor:
        if rel.lower().endswith((".html", ".htm")):
            return bool(re.search(rf"""\bid\s*=\s*["']{re.escape(anchor)}["']""", _NOISE.sub("", text)))
        if rel.lower().endswith(".md"):
            return any(anchor in h.group(1) for h in _MD_HEAD.finditer(_FENCE.sub("", text)))
        return anchor in text
    for part in filter(None, name.split("::")):
        part = part.split("[", 1)[0]
        if not re.search(rf"(?<!\w){re.escape(part)}(?!\w)", text):
            return False
    return True


def proof_check(root: Path, items: list[dict]) -> dict:
    """단계와 무관하게 산출물 이름을 지정했나. 실제 산출물의 존재나 요구사항 완료를 판정하지 않는다."""
    cache: dict = {}
    out = []
    for it in items:
        codes = it["codes"]
        names = [c for c in codes if c in PROOF_CATALOG]
        found = []
        if it["dropped"]:
            state = "dropped"
        elif not it["proof"]:
            state = "empty"
        elif it["legacy"] and codes and not names:
            found = [{"path": c, "ok": _proof_found(root, c, cache)} for c in codes]
            state = "ok" if all(f["ok"] for f in found) else "missing"
        elif not codes or len(set(names)) != len(codes):
            state = "invalid"
        else:
            fields = r"[\s,·]*".join(map(re.escape, names))
            state = "assigned" if re.fullmatch(fields, it["proof"]) else "invalid"
        out.append({"id": it["id"], "name": it["name"], "added": it["added"], "plan": it.get("plan", ""),
                    "state": state, "names": names, "paths": found})
    count = {s: sum(1 for x in out if x["state"] == s) for s in ("assigned", "invalid", "empty", "dropped", "ok", "missing")}
    planned = sum(bool(x["plan"]) for x in out if x["state"] != "dropped")
    return {"items": out, "total": len(out) - count["dropped"], "planned": planned, **count}


def proof_note(proof: dict, limit: int = 12) -> str:
    """담당에게 계획 작성 수·산출물 지정 수와 보완할 항목을 알려 준다."""
    def names(state, detail=False):
        got = [x for x in proof["items"] if x["state"] == state]
        out = ", ".join(f"{x['id']} {x['name']}"
                        + (f"({', '.join(f['path'] for f in x['paths'] if not f['ok'])})" if detail else "") for x in got[:limit])
        return out + (f" 외 {len(got) - limit}개" if len(got) > limit else "")

    note = f"증명 계획 작성 {proof['planned']}/{proof['total']} · 증명 산출물 지정 {proof['assigned']}/{proof['total']}"
    if proof["invalid"]:
        note += f" · 산출물 이름·표기 오류: {names('invalid')}"
    if proof["ok"] or proof["missing"]:
        note += f" · 구형 경로 확인 {proof['ok']}/{proof['ok'] + proof['missing']}"
    if proof["missing"]:
        note += f" · 없는 경로: {names('missing', True)}"
    if proof["empty"]:
        note += f" · 비어 있음: {names('empty')}"
    return note


def lock_note(key: str, changed: bool = False) -> str:
    """확정된 산출물 줄에 붙이는 말 — 뒤에 생긴 것을 어디에 적는지가 문서마다 다르다(인터뷰 문서는 제 안에 두 절이 없다)."""
    if key in NO_DELTA:
        return CHANGED_NOTE_NO_DELTA if changed else LOCK_NOTE_NO_DELTA
    return CHANGED_NOTE if changed else LOCK_NOTE


def _mask_fences(body: str) -> str:
    """코드·그림 블록 안을 빈칸으로 가린다(자리는 그대로) — 블록 안의 '#' 줄을 제목으로 읽지 않게."""
    return _FENCE.sub(lambda m: re.sub(r"[^\n]", " ", m.group(0)), body)


def _cut_md_sections(body: str, names: list[str]) -> str:
    """그 이름으로 시작하는 절을 뺀 글 — 제목부터 같은·더 높은 수준의 다음 제목 앞까지."""
    heads = [(m.start(), len(m.group(1)), m.group(2)) for m in _MD_LEVEL.finditer(_mask_fences(body))]
    out, at = [], 0
    for i, (pos, level, title) in enumerate(heads):
        if pos < at or not any(_starts(title, n) for n in names):
            continue
        out.append(body[at:pos])
        at = next((p for p, lv, _ in heads[i + 1:] if lv <= level), len(body))
    return "".join(out) + body[at:]


def _cut_html_sections(body: str, ids: list[str]) -> str:
    """그 id의 절을 뺀 글 — <section id=…>이면 닫는 태그까지, 다른 태그(제목 등)에 붙은 id면 다음 절·제목 앞까지."""
    for sid in ids:
        m = re.search(rf"""<(\w+)\b[^>]*\bid\s*=\s*["']{re.escape(sid)}["'][^>]*>""", body, re.I)
        if not m:
            continue
        if m.group(1).lower() == "section":
            e = re.search(r"</section\s*>", body[m.end():], re.I)
            end = m.end() + e.end() if e else len(body)
        else:
            e = re.search(r"<h[12]\b|<section\b|</section\s*>|</main\s*>|</body\s*>", body[m.end():], re.I)
            end = m.end() + e.start() if e else len(body)
        body = body[:m.start()] + body[end:]
    return body


def has_delta(body: str, rel: str) -> bool:
    """뒤에 더하는 두 절('추가 개발 사항'·'수정 사항') 중 하나라도 있나 — 있으면 한 번 확정된 문서다."""
    if rel.lower().endswith(".html"):
        body = _NOISE.sub("", body)
        return any(re.search(rf"""\bid\s*=\s*["']{i}["']""", body) for i in DELTA_IDS)
    return any(_starts(m.group(2), n) for m in _MD_LEVEL.finditer(_mask_fences(body)) for n in DELTA_SECTIONS)


def _cut_legacy_proof(body: str) -> str:
    """원문이 아닌 칸을 뺀다 — 감리 확인 칸(제목 칸까지, 확정 뒤에 생기거나 채워진다)과, 증명 계획 칸이 없는 구형 표의."""
    cuts = []
    for sid in REQ_ORIGINAL:
        p = _table(body, sid)
        if not p or not p.rows:
            continue
        audit = next((i for i, h in enumerate(p.rows[0]) if _starts(h, AUDIT_COLUMN)), None)
        if audit is not None:
            cuts += [row[audit] for row in p.spans if audit < len(row)]
        if any(_starts(h, PLAN_COLUMN) for h in p.rows[0]):
            continue
        col = next((i for i, h in enumerate(p.rows[0]) if _starts(h, PROOF_COLUMN)), None)
        if col is not None:
            cuts += [row[col] for row in p.spans[1:] if col < len(row)]
    for start, end in sorted(cuts, reverse=True):
        body = body[:start] + body[end:]
    return body


def original_text(body: str, rel: str) -> str:
    """확정된 산출물의 '원문'만 — 두 판을 견줄 때 쓴다."""
    body = _NOISE.sub("", body)
    if rel.lower().endswith(".html"):
        body = _cut_html_sections(_VER_LINE_HTML.sub("", _cut_legacy_proof(body), count=1), DELTA_IDS)
        body = html.unescape(re.sub(r"<[^>]+>", " ", _MERMAID_HTML.sub("", body)))
    else:
        body = _cut_md_sections(_VER_LINE_MD.sub("", body, count=1), [*DELTA_SECTIONS, PLAN_REVIEW])
        body = _MD_LINK.sub(r"\1", _FENCE.sub("", body))
    return " ".join(body.split())


def past_planning(phase: str, status: str = "") -> bool:
    """기획 단계를 넘어갔나 — 지금 목표의 단계가 기획 뒤이거나, 운영 중인 프로젝트다(운영이면 기획을 한 번은 지났다:."""
    return status == "운영" or (phase in PHASE_NAMES and PHASE_NAMES.index(phase) > PHASE_NAMES.index(LOCK_STAGE))


def planning_open(phase: str, status: str, wbs_html: str) -> bool:
    """기획 단계를 넘었지만 화면 설계 중이라 기획 문서·정의서·WBS를 아직 고쳐 쓰는 때인가."""
    if status == "운영" or phase != "설계":
        return False
    return any(t.get("state") != "완료" for t in wbs.parse(wbs_html)
               if t.get("phase") == "보완" or (t.get("phase") == "설계" and wbs_rules.UI_FILE in (t.get("output") or "")))


def _open_until_commit(project_path: str, phase: str, status: str) -> bool:
    """원문 비교를 쉬는 때 — 지금 열려 있거나, 마지막 커밋의 WBS로는 열려 있었다."""
    if planning_open(phase, status, _read(Path(project_path), "docs/wbs.html")):
        return True
    if phase != "설계":
        return False
    r = git(project_path, "show", "HEAD:./docs/wbs.html", timeout=10, strip=False)
    return r.ok and planning_open(phase, status, r.out)


def _read(root: Path, rel: str) -> str:
    p = root / rel
    try:
        return "" if p.is_symlink() else p.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


def original_changed(project_path: str, key: str, cand: str, past: bool) -> bool:
    """그 산출물의 원문이 마지막 커밋과 달라졌나. 마지막 커밋의 것이 확정된 원문일 때만 본다 — 다 쓴 문서이고."""
    rel, _, anchor = cand.partition("#")
    if key in LOCK_SKIP_COMPARE or not rel.lower().endswith((".md", ".html")):
        return False
    r = git(project_path, "show", f"HEAD:./{rel}", timeout=10, strip=False)
    if not r.ok or not _counts(r.out, anchor) or (key == "plan" and _plan_text_state(r.out)[0]):
        return False
    if key == "requirements" and requirements_state(r.out)[0]:
        return False
    if key == "interview_result" and interview_left(r.out, _read(Path(project_path), INTERVIEW_PLAN)) != 0:
        return False
    if not (past or has_delta(r.out, rel)):
        return False
    now = _read(Path(project_path), rel)
    if has_delta(r.out, rel) != has_delta(now, rel):
        return has_delta(r.out, rel)
    return original_text(now, rel) != original_text(r.out, rel)


def not_applicable(project_path: str) -> dict[str, str]:
    """담당이 progress.md '# 해당 없는 산출물' 절에 적은 {키: 이유}. 조건부 항목에만 쓴다."""
    f = progress.progress_file(project_path)
    raw = progress.read_managed(project_path, f.relative_to(project_path).as_posix()) or ""
    body = progress._sections(raw).get("해당 없는 산출물", "")
    return {m.group(1): m.group(2) for ln in body.splitlines() if (m := _NA_LINE.match(ln))}


def _env_example_needed(root: Path) -> bool:
    return (root / ".env").exists() or (root / ".env.example").exists()


def _secret_ok(root: Path) -> bool | None:
    """.env가 막혀 있나. .gitignore가 없으면 None(없음 — .env가 커밋됐으면 그래도 False)."""
    gi = root / ".gitignore"
    listed = gi.is_file() and any(ln.strip().lstrip("/") in (".env", ".env*", "*.env", ".env.*")
                                  for ln in gi.read_text(encoding="utf-8", errors="replace").splitlines())
    r = git(str(root), "ls-files", "--", ".env", timeout=10)
    tracked = r.ok and bool(r.out)
    if tracked:
        return False
    if not gi.is_file():
        return False if (root / ".env").exists() else None
    return listed or not (root / ".env").exists()


def wbs_needed(na: dict[str, str]) -> list[tuple[str, str, list[str]]]:
    """WBS에 그것을 내는 작업이 있어야 하는 뒤 단계 산출물 [(키, 이름, 경로 후보)] — 해당 없다고 적은 것은 뺀다."""
    return [(key, what.partition(" — ")[0], cands) for _, key, cands, what, _ in ITEMS
            if key in wbs_rules.NEEDED and key not in na]


def wbs_problems(body: str, na: dict[str, str]) -> list[str]:
    return wbs_rules.state(body, wbs_needed(na))


def check(project_path: str, phase: str, status: str = "", ahead: bool = False) -> list[dict]:
    """지금 목표의 단계(와 프로젝트 상태)까지 있어야 할 산출물."""
    root = Path(project_path)
    upto = _upto(phase, status)
    past = past_planning(phase, status)
    opened = planning_open(phase, status, _read(root, "docs/wbs.html"))
    uncompared = OPEN_KEYS if opened or _open_until_commit(project_path, phase, status) else set()
    na = not_applicable(project_path)
    out = []
    for st, key, cands, what, when in ITEMS:
        later = PHASE_NAMES.index(st) > upto
        if later and not (ahead and upto >= 0):
            continue
        row = {"stage": st, "key": key, "what": what, "paths": cands, "when": when, "found": None, "note": ""}
        if later:
            row["later"] = True
        if key == "secret":
            ok = _secret_ok(root)
            row["status"] = "missing" if ok is None else ("ok" if ok else "leak")
            row["found"] = ".gitignore" if ok else None
        elif key == "env_example" and not _env_example_needed(root):
            row["status"] = "na"
        elif key == "design":
            row["by"] = "user"
            pngs = [d["path"] for d in drawings.listing(project_path) if d["path"].startswith(f"{drawings.EXPORT_DIR}/design/")]
            if pngs:
                row["status"], row["found"] = "ok", pngs[0]
            elif key in na:
                row["status"], row["note"] = "na", na[key]
            else:
                row["status"] = "missing"
                row["note"] = "사용자가 아키텍처 메이커에서 그려 '산출물로 저장'한다 — 담당이 쓰지 않는다"
        else:
            row["found"] = _present(root, cands)
            left = None
            if key == "ui" and row["found"]:
                html = _read(root, "docs/ui.html")
                if not has_wireframe(html, root) and not ui_drawings(html, root):
                    row["found"] = None
                    row["note"] = f"와이어프레임({WIREFRAME})을 건 곳이 없거나 아직 틀 그대로"
            if key == "interview_result":
                left = interview_left(_read(root, INTERVIEW_RESULT), _read(root, INTERVIEW_PLAN))
                if left != 0:
                    row["found"] = None
            old = None if row["found"] else _present(root, ITEMS_OLD.get(key, []))
            if row["found"]:
                row["status"] = "ok"
            elif when and key in na:
                row["status"], row["note"] = "na", na[key]
            elif old:
                row["status"], row["found"] = "old", old
            else:
                row["status"] = "missing"
            if key == "plan" and row["status"] == "ok":
                lack, review = plan_state(root)
                if lack:
                    row["status"], row["note"] = "format", "형식에 없는 절: " + ", ".join(lack)
                if review and not past:
                    row["review"] = review
                    if not lack:
                        row["note"] = f"검토 필요 {review}건 — 사용자가 정할 것(룸에서 묻는다)"
            if key == "requirements" and row["status"] == "ok":
                problems, items = requirements_state(_read(root, REQ_FILE))
                if problems:
                    row["status"], row["note"] = "format", " · ".join(problems)
                else:
                    row["proof"] = proof_check(root, items)
                    row["note"] = proof_note(row["proof"])
            if key == "wbs" and row["status"] == "ok" and (phase == LOCK_STAGE or opened):
                problems = wbs_problems(_read(root, "docs/wbs.html"), na)
                if problems:
                    row["status"], row["note"] = "format", " · ".join(problems)
            if key == "interview_result" and row["status"] == "missing":
                row["note"] = ("담당이 룸에서 사용자에게 묻고 받은 답으로 완성한다 — 주간보고 때 쓰지 않는다"
                               + (f"(묻는 중 — 답을 못 받은 질문 {left}개)" if left else ""))
                if _present(root, [INTERVIEW_PLAN]):
                    row["by"] = "talk"
            if key in BY_SESSION and row["status"] in ("missing", "old", "format"):
                row["by"] = "session"
            if opened and key in OPEN_KEYS and row["found"]:
                row["open"] = True
            elif st == LOCK_STAGE and row["status"] == "ok":
                rel = row["found"].partition("#")[0]
                if rel.lower().endswith((".md", ".html")) and (past or has_delta(_read(root, rel), rel)):
                    row["locked"] = True
                    if key not in uncompared and original_changed(project_path, key, row["found"], past):
                        row["status"], row["note"] = "changed", lock_note(key, changed=True)
        out.append(row)
    return out


def next_missing(rows: list[dict]) -> dict | None:
    """이번 주에 담당에게 요구할 하나 — 비밀키 사고가 먼저, 그다음 원문이 바뀐 확정 문서(그대로면 그 파일이 커밋되지."""
    rows = [r for r in rows if not r.get("later")]
    first = [r for r in rows if r["status"] == "leak"] or [r for r in rows if r["status"] == "changed"]
    if first:
        return first[0]
    if any(r["key"] == "plan" and r["status"] in ("missing", "old", "format") for r in rows):
        return None
    missing = [r for r in rows if r["status"] in ("missing", "old", "format") and r["key"] not in BY_USER]
    return next((r for r in missing if r["when"] is None), missing[0] if missing else None)


MARK = {"ok": "있음", "old": "옛 형식 — HTML로 옮길 것", "format": "형식 안 맞음 — 형식에 맞춰 다시 구성할 것",
        "changed": "원문 바뀜 — 원문을 되돌릴 것",
        "missing": "없음", "na": "해당 없음", "leak": "위험"}
