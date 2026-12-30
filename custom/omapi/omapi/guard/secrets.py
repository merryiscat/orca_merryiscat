"""글 한 줄에서 비밀값처럼 보이는 것 찾기. 값은 돌려주지 않고 종류만 낸다."""

import json
import re
from pathlib import Path, PurePosixPath

TOKENS = [(p["name"], re.compile(p["pattern"])) for p in json.loads(
    (Path(__file__).resolve().parents[3] / "secret-patterns.json").read_text(encoding="utf-8"))["patterns"]
    if p["name"] != "password in URL"]  # 아래 _URL_CRED가 자리 채움 글과 localhost를 빼고 본다
LINE_LIMIT = 20000
URL_KIND = "주소에 든 비밀번호"
AUTH_KIND = "인증 머리줄의 토큰"
NAMED_KIND = "이름이 키·토큰·비밀번호인 값"
SHORT, LONG = 8, 16
_TOKEN_HINT = re.compile(r"AKIA|ASIA|AIza|ghp_|gho_|ghu_|ghs_|ghr_|github_pat_|glpat-|gsk_|sk-|sk_live_|sb_secret_|rk_live_"
                         r"|rpa_|xox|SG\.|hf_|npm_|pypi-|tskey-|eyJ|-----BEGIN|:A")
_URL_CRED = re.compile(r"\b[a-z][a-z0-9+.\-]{1,20}://[^\s:/@'\"<>]+:([^\s@'\"<>]{6,})@"
                       r"(?!localhost\b|127\.0\.0\.1\b)[A-Za-z0-9.\-]*\.[A-Za-z]")
_AUTH = re.compile(r"(?i)\bauthorization['\"]?\s*[:=]\s*['\"]?\s*(?:bearer|basic|token)\s+([A-Za-z0-9._~+/=\-]{16,})")
_WORD = (r"(?:(?:api|access|private|secret|auth|encryption)[_-]?key|secret|token|passwd|password|passphrase)"
         r"(?-i:(?![a-z]))")
_NAMED = re.compile(r"(?i)\b[A-Za-z0-9_\-]*" + _WORD + r"([A-Za-z0-9_\-]*)['\"]?\s*[:=]\s*['\"]([^'\"\s]{%d,})['\"]" % SHORT)
_BARE = re.compile(r"(?i)^\s*(?:export\s+|(?:ENV|ARG)\s+|-\s+['\"]?|Environment=['\"]?)?[A-Za-z0-9_\-.]*" + _WORD
                   + r"([A-Za-z0-9_\-]*)\s*[:=]\s*([^\s'\"#]{%d,})['\"]?\s*(?:#.*)?$" % SHORT)
_FLAG = re.compile(r"(?i)(?:^|[\s'\"])--?[a-z0-9\-]*(?:password|passwd|token|secret|api-?key)[=\s]\s*['\"]?(?!-)([^\s'\"]{%d,})" % SHORT)
_CONFIG_EXT = {".yml", ".yaml", ".toml", ".ini", ".cfg", ".conf", ".properties", ".env", ".sh", ".bash", ".zsh",
               ".service", ".tfvars"}
_FILLERS = ("example", "placeholder", "changeme", "change-me", "change_me", "your_", "your-", "xxxx", "dummy",
            "sample", "0000000000", "1234567890")


def _config_like(file: str) -> bool:
    name = PurePosixPath(file).name.lower()
    return PurePosixPath(name).suffix in _CONFIG_EXT or name.startswith(("dockerfile", ".env", "docker-compose"))


def _filler(value: str) -> bool:
    """자리 채움 글(your_password, ${DB_PASS}, ******)인가."""
    low = value.lower()
    return (any(c in value for c in "${}<>") or any(w in low for w in _FILLERS)
            or low in ("password", "passwd", "secret", "pass", "token") or len(set(value)) <= 2)


def _secretish(value: str) -> bool:
    """값이 비밀값처럼 생겼나 — 숫자와 글자가 섞인 한 덩어리. 주소·경로·자리 채움 글은 아니다."""
    if "://" in value or any(c in value for c in "()[]|\\") or _filler(value):
        return False
    if "/" in value and "." in value:
        return False
    return bool(re.search(r"\d", value) and re.search(r"[A-Za-z]", value))


def _named(m: re.Match) -> bool:
    """이름이 키·토큰·비밀번호로 끝나면(DB_PASSWORD) 짧은 값부터, 뒤에 말이 더 붙으면(token_type, secret_name) 긴 값만 본다."""
    return len(m.group(2)) >= (LONG if m.group(1) else SHORT) and _secretish(m.group(2))


def scan_line(text: str, file: str = "") -> str | None:
    """줄 하나에서 처음 걸리는 패턴의 이름(없으면 None). 값은 돌려주지 않는다."""
    text = text[:LINE_LIMIT]
    if _TOKEN_HINT.search(text):
        for name, rx in TOKENS:
            if rx.search(text):
                return name
    if "://" in text and any(not _filler(m.group(1)) for m in _URL_CRED.finditer(text)):
        return URL_KIND
    low = text.lower()
    if not ("key" in low or "secret" in low or "token" in low or "passw" in low or "passphrase" in low
            or "authorization" in low):
        return None
    if any(_secretish(m.group(1)) for m in _AUTH.finditer(text)):
        return AUTH_KIND
    if any(_named(m) for m in _NAMED.finditer(text)):
        return NAMED_KIND
    if _config_like(file):
        m = _BARE.match(text)
        if m and _named(m):
            return NAMED_KIND
    if any(_secretish(m.group(1)) for m in _FLAG.finditer(text)):
        return NAMED_KIND
    return None


_KEY_BLOCK = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----.*?(?:-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|\Z)", re.S)


def redact(text: str) -> str:
    """기록에 적기 전에 비밀값 자리를 종류 이름으로 바꾼다."""
    text = _KEY_BLOCK.sub("[개인 키]", text)
    for name, rx in TOKENS:
        text = rx.sub(f"[{name}]", text)

    def masked(kind: str, group: int, bad):
        def put(m: re.Match) -> str:
            if not bad(m):
                return m.group(0)
            a, b = m.start(group) - m.start(), m.end(group) - m.start()
            return f"{m.group(0)[:a]}[{kind}]{m.group(0)[b:]}"
        return put

    text = _URL_CRED.sub(masked(URL_KIND, 1, lambda m: not _filler(m.group(1))), text)
    text = _AUTH.sub(masked(AUTH_KIND, 1, lambda m: _secretish(m.group(1))), text)
    text = _NAMED.sub(masked(NAMED_KIND, 2, _named), text)
    lines = [_BARE.sub(masked(NAMED_KIND, 2, _named), ln) for ln in text.split("\n")]
    return _FLAG.sub(masked(NAMED_KIND, 1, lambda m: _secretish(m.group(1))), "\n".join(lines))
