"""산출물 폴더의 구성도 목록."""

from pathlib import Path

from omapi import paths

EXPORT_DIR = "docs/arch"
STAGES = {"plan": "기획", "design": "설계"}


def listing(project: str) -> list[dict]:
    """프로젝트 산출물 폴더에 있는 아키텍처 그림(룸 '산출물' 칸용) — [{stage, name, path, source}]."""
    root, out = Path(project), []
    for key, label in STAGES.items():
        rel = f"{EXPORT_DIR}/{key}"
        try:
            names = sorted(paths.listdir(root, rel)) if paths.is_dir(root, rel) else []
        except OSError:
            names = []
        for n in names:
            if n.lower().endswith(".png"):
                src = n[:-4] + ".excalidraw"
                out.append({"stage": label, "name": n[:-4], "path": f"{rel}/{n}",
                            "source": f"{rel}/{src}" if src in names else None})
    return out
