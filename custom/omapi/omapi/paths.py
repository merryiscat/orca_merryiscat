"""프로젝트 파일을 연결 경로를 따라가지 않고 읽고, 바꿔치기로 쓴다."""

import contextlib
import errno
import os
import secrets
import stat
from pathlib import Path

_DIRFD = (os.open in os.supports_dir_fd and os.replace in os.supports_dir_fd
          and os.stat in os.supports_dir_fd and hasattr(os, "O_NOFOLLOW") and hasattr(os, "O_DIRECTORY"))
_NOFOLLOW = getattr(os, "O_NOFOLLOW", 0)
_BINARY = getattr(os, "O_BINARY", 0)
TMP_MARK = ".omapi-tmp-"


class UnsafePath(OSError):
    """연결 경로(심볼릭 링크·정션)나 프로젝트 밖으로 이어지는 경로 — 읽지도 쓰지도 않는다."""


def is_link(p: Path) -> bool:
    """심볼릭 링크나 윈도우 정션. 판정이 안 되면(권한 등) 연결로 본다."""
    try:
        return p.is_symlink() or (hasattr(os.path, "isjunction") and os.path.isjunction(p))
    except OSError:
        return True


def _parts(rel: str) -> list[str]:
    parts = [p for p in str(rel).replace("\\", "/").split("/") if p]
    if not parts or any(p in (".", "..") for p in parts):
        raise UnsafePath(f"허용하지 않는 상대경로: {rel!r}")
    return parts


def _check_root(root: Path) -> None:
    if is_link(Path(root)):
        raise UnsafePath(f"프로젝트 폴더가 연결 경로입니다: {root}")


def _unsafe(rel: str, part: str) -> UnsafePath:
    return UnsafePath(f"연결 경로라 따라가지 않음: {rel} ({part})")


@contextlib.contextmanager
def _dir_fd(root: Path, dirs: list[str], rel: str, create: bool):
    """root부터 dirs를 한 칸씩 O_NOFOLLOW로 열어 마지막 폴더의 fd를 준다."""
    _check_root(root)
    fd = os.open(str(root), os.O_RDONLY | os.O_DIRECTORY)
    try:
        for d in dirs:
            try:
                nfd = os.open(d, os.O_RDONLY | os.O_DIRECTORY | _NOFOLLOW, dir_fd=fd)
            except FileNotFoundError:
                if not create:
                    raise
                with contextlib.suppress(FileExistsError):
                    os.mkdir(d, dir_fd=fd)
                try:
                    nfd = os.open(d, os.O_RDONLY | os.O_DIRECTORY | _NOFOLLOW, dir_fd=fd)
                except OSError as e:
                    if e.errno in (errno.ELOOP, errno.ENOTDIR):
                        raise _unsafe(rel, d) from None
                    raise
            except OSError as e:
                if e.errno in (errno.ELOOP, errno.ENOTDIR):
                    raise _unsafe(rel, d) from None
                raise
            os.close(fd)
            fd = nfd
        yield fd
    finally:
        os.close(fd)


def _walk_plain(root: Path, parts: list[str], rel: str, create_dirs: bool) -> Path:
    """dir_fd 없는 플랫폼용 — 한 칸씩 연결인지 본다."""
    _check_root(root)
    cur = Path(root)
    for i, p in enumerate(parts):
        cur = cur / p
        if is_link(cur):
            raise _unsafe(rel, p)
        if i < len(parts) - 1 and not cur.exists():
            if not create_dirs:
                raise FileNotFoundError(str(cur))
            cur.mkdir(exist_ok=True)
            if is_link(cur):
                raise _unsafe(rel, p)
    return cur


def check_plain(root: Path, rel: str) -> None:
    """rel의 중간 폴더와 마지막 조각 중 하나라도 연결이면 UnsafePath. 없는 것은 괜찮다(읽기 전 검사용)."""
    parts = _parts(rel)
    _check_root(root)
    cur = Path(root)
    for p in parts:
        cur = cur / p
        if is_link(cur):
            raise _unsafe(rel, p)
        if not cur.exists():
            return


def exists(root: Path, rel: str) -> bool:
    """연결을 따라가지 않고 있는지 본다(연결이면 UnsafePath)."""
    check_plain(root, rel)
    return os.path.lexists(Path(root, *_parts(rel)))


def is_dir(root: Path, rel: str) -> bool:
    """rel이 연결이 아닌 진짜 폴더인가(중간·마지막 어디든 연결이면 False)."""
    try:
        check_plain(root, rel)
    except UnsafePath:
        return False
    p = Path(root, *_parts(rel))
    return p.is_dir() and not is_link(p)


def read_bytes(root: Path, rel: str) -> bytes | None:
    """없으면 None. 중간·마지막 어디든 연결이면 UnsafePath."""
    parts = _parts(rel)
    if _DIRFD:
        try:
            with _dir_fd(root, parts[:-1], rel, create=False) as dfd:
                try:
                    fd = os.open(parts[-1], os.O_RDONLY | _NOFOLLOW, dir_fd=dfd)
                except OSError as e:
                    if e.errno == errno.ELOOP:
                        raise _unsafe(rel, parts[-1]) from None
                    raise
        except FileNotFoundError:
            return None
        with os.fdopen(fd, "rb") as f:
            if not stat.S_ISREG(os.fstat(f.fileno()).st_mode):
                raise UnsafePath(f"보통 파일이 아님: {rel}")
            return f.read()
    try:
        p = _walk_plain(root, parts, rel, create_dirs=False)
    except FileNotFoundError:
        return None
    if not p.exists():
        return None
    if not p.is_file():
        raise UnsafePath(f"보통 파일이 아님: {rel}")
    return p.read_bytes()


def read_text(root: Path, rel: str) -> str | None:
    """원문 그대로(newline 보존) 읽는다."""
    data = read_bytes(root, rel)
    return None if data is None else data.decode("utf-8")


def write_bytes(root: Path, rel: str, data: bytes, make_dirs: bool = False) -> None:
    """같은 폴더의 무작위 임시 파일(O_EXCL)에 다 쓰고 바꿔 끼운다."""
    parts = _parts(rel)
    name = parts[-1]
    tmp = f".{name}{TMP_MARK}{secrets.token_hex(6)}"
    if _DIRFD:
        with _dir_fd(root, parts[:-1], rel, create=make_dirs) as dfd:
            _refuse_link_at(dfd, name, rel)
            fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | _NOFOLLOW, 0o644, dir_fd=dfd)
            try:
                with os.fdopen(fd, "wb") as f:
                    f.write(data)
                    f.flush()
                    os.fsync(f.fileno())
                _refuse_link_at(dfd, name, rel)
                os.replace(tmp, name, src_dir_fd=dfd, dst_dir_fd=dfd)
            except BaseException:
                with contextlib.suppress(OSError):
                    os.unlink(tmp, dir_fd=dfd)
                raise
        return
    target = _walk_plain(root, parts, rel, create_dirs=make_dirs)
    tmp_path = target.with_name(tmp)
    fd = os.open(str(tmp_path), os.O_WRONLY | os.O_CREAT | os.O_EXCL | _BINARY, 0o644)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        _walk_plain(root, parts, rel, create_dirs=False)
        os.replace(tmp_path, target)
    except BaseException:
        with contextlib.suppress(OSError):
            tmp_path.unlink()
        raise


def write_text(root: Path, rel: str, text: str, make_dirs: bool = False) -> None:
    """원문 그대로(newline 변환 없이) UTF-8로 쓴다."""
    write_bytes(root, rel, text.encode("utf-8"), make_dirs=make_dirs)


def _refuse_link_at(dfd: int, name: str, rel: str) -> None:
    try:
        st = os.stat(name, dir_fd=dfd, follow_symlinks=False)
    except FileNotFoundError:
        return
    if stat.S_ISLNK(st.st_mode):
        raise _unsafe(rel, name)
    if not stat.S_ISREG(st.st_mode):
        raise UnsafePath(f"보통 파일이 아님: {rel}")


def listdir(root: Path, rel: str) -> list[str]:
    """폴더 안 이름 목록(연결 폴더면 UnsafePath, 없으면 빈 목록)."""
    parts = _parts(rel)
    if _DIRFD:
        try:
            with _dir_fd(root, parts, rel, create=False) as dfd:
                return sorted(os.listdir(dfd))
        except FileNotFoundError:
            return []
    try:
        p = _walk_plain(root, parts, rel, create_dirs=False)
    except FileNotFoundError:
        return []
    return sorted(os.listdir(p)) if p.is_dir() else []
