"""App settings, read from environment variables and the project `.env` file."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_DIR = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(PROJECT_DIR / ".env", BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Storage
    data_dir: Path = PROJECT_DIR / "data"
    database_url: str = ""

    # Jobs: "celery" needs Redis + a worker process.
    # "inline" runs jobs in a background thread of the API (handy on Windows without Redis).
    # "eager" runs jobs synchronously inside the request (tests only).
    job_backend: Literal["celery", "inline", "eager"] = "inline"
    redis_url: str = "redis://localhost:6379/0"

    # Upload limits
    max_duration_sec: float = 600.0
    max_upload_mb: int = 200
    allowed_extensions: tuple[str, ...] = (".mp3", ".wav", ".flac", ".m4a")

    # External tools
    ffmpeg_bin: str = "ffmpeg"
    ffprobe_bin: str = "ffprobe"

    # Separation
    device: Literal["auto", "cuda", "cpu"] = "auto"
    cpu_fallback_on_oom: bool = True
    demucs_model: str = "htdemucs_6s"
    # Lower this (e.g. 4) if the GPU runs out of memory. None = model default (~7.8 s).
    demucs_segment_sec: float | None = None
    demucs_shifts: int = 1
    # We cut long songs into chunks so progress can be reported and RAM stays bounded.
    separation_chunk_sec: float = 40.0
    separation_overlap_sec: float = 4.0

    # Beat tracking. librosa is always tried as a fallback after beat_this.
    beat_tracker: Literal["beat_this", "librosa"] = "beat_this"
    beat_this_checkpoint: str = "final0"

    # Stem files sent to the browser
    stem_format: Literal["opus", "mp3"] = "opus"
    stem_bitrate: str = "160k"

    # Frontend dev server
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    # Used in later phases
    hf_token: str = ""
    spotify_client_id: str = ""
    spotify_client_secret: str = ""

    @property
    def resolved_database_url(self) -> str:
        if self.database_url:
            return self.database_url
        return f"sqlite:///{(self.data_dir / 'stempractice.db').as_posix()}"

    @property
    def songs_dir(self) -> Path:
        return self.data_dir / "songs"

    @property
    def tmp_dir(self) -> Path:
        return self.data_dir / "tmp"

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024


@lru_cache
def get_settings() -> Settings:
    return Settings()
