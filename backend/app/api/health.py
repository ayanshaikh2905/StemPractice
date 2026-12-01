"""Health and environment info (useful when setting up CUDA and ffmpeg)."""

from functools import lru_cache

from fastapi import APIRouter

from app.config import get_settings
from app.services.audio_io import ffmpeg_available

router = APIRouter(prefix="/api", tags=["health"])


@lru_cache
def _gpu_info() -> dict:
    # Importing torch takes a few seconds, so do it once and only when asked.
    try:
        import torch
    except ImportError:
        return {"torch": False, "cuda": False, "gpu_name": None, "vram_mb": None}
    if not torch.cuda.is_available():
        return {"torch": True, "cuda": False, "gpu_name": None, "vram_mb": None}
    props = torch.cuda.get_device_properties(0)
    return {
        "torch": True,
        "cuda": True,
        "gpu_name": props.name,
        "vram_mb": props.total_memory // (1024 * 1024),
    }


@router.get("/health")
def health() -> dict:
    settings = get_settings()
    info = {
        "status": "ok",
        "ffmpeg": ffmpeg_available(),
        "job_backend": settings.job_backend,
        "separator": settings.demucs_model,
        "max_duration_sec": settings.max_duration_sec,
        # The UI hides the Spotify link box until keys are in .env.
        "spotify_configured": bool(settings.spotify_client_id and settings.spotify_client_secret),
    }
    # With Celery the GPU lives in the worker, so the API process can't speak for it.
    if settings.job_backend != "celery":
        info["gpu"] = _gpu_info()
    return info
