"""Where files live on disk. Everything for one song sits under data/songs/<song_id>/."""

import hashlib
import shutil
import uuid
from pathlib import Path
from typing import BinaryIO

from app.config import get_settings
from app.errors import FileTooLargeError

CHUNK_BYTES = 1024 * 1024


def song_dir(song_id: str) -> Path:
    return get_settings().songs_dir / song_id


def source_path(song_id: str, ext: str) -> Path:
    return song_dir(song_id) / f"source{ext}"


def mix_wav_path(song_id: str) -> Path:
    return song_dir(song_id) / "mix.wav"


def stems_dir(song_id: str, separator: str) -> Path:
    return song_dir(song_id) / "stems" / separator


def resolve(relative_path: str) -> Path:
    return get_settings().data_dir / relative_path


def relative_to_data(path: Path) -> str:
    return path.relative_to(get_settings().data_dir).as_posix()


def save_upload_to_temp(stream: BinaryIO, suffix: str) -> tuple[Path, str]:
    """Stream an upload to a temp file while hashing it. Returns (path, sha256 hex)."""
    settings = get_settings()
    settings.tmp_dir.mkdir(parents=True, exist_ok=True)
    tmp_path = settings.tmp_dir / f"{uuid.uuid4().hex}{suffix}"
    hasher = hashlib.sha256()
    written = 0
    try:
        with tmp_path.open("wb") as out:
            while True:
                chunk = stream.read(CHUNK_BYTES)
                if not chunk:
                    break
                written += len(chunk)
                if written > settings.max_upload_bytes:
                    raise FileTooLargeError(f"The file is larger than {settings.max_upload_mb} MB.")
                hasher.update(chunk)
                out.write(chunk)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise
    return tmp_path, hasher.hexdigest()


def move_into_song(tmp_path: Path, song_id: str, ext: str) -> Path:
    dst = source_path(song_id, ext)
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(str(tmp_path), dst)
    return dst


def delete_song_files(song_id: str) -> None:
    shutil.rmtree(song_dir(song_id), ignore_errors=True)
