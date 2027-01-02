"""감리 종류와 읽을 지침. 단계가 앞으로 가면 도는 것과, 시킬 때만 도는 것."""

from pathlib import Path

from omapi import paths
from omapi.rules.progress import PHASE_NAMES

KINDS = {
    "deliverables": ("산출물 감리", ("spec-to-code-compliance", "docs-sync-audit", "deliverables-audit")),
    "design": ("디자인 감리", ("design-review",)),
    "security": ("보안 감리", ("security-review", "insecure-defaults", "personal-data")),
    "quality": ("코드 품질 감리", ("silent-failure-hunter", "test-gap-analyzer", "code-simplifier")),
}


def on_advance(project: str) -> list[str]:
    root = Path(project)
    has_screens = paths.exists(root, "docs/ui.html") or paths.is_dir(root, "docs/ui")
    return ["deliverables", *(["design"] if has_screens else [])]


def direction(before: str, after: str) -> int:
    if before == after or before not in PHASE_NAMES or after not in PHASE_NAMES:
        return 0
    return 1 if PHASE_NAMES.index(after) > PHASE_NAMES.index(before) else -1
