"""Beat/tempo analysis. Callers use analyze_beats() and never touch a tracker directly."""

import logging

from app.config import get_settings
from app.errors import AppError, BeatTrackingError
from app.services.analysis.base import BeatAnalysis, BeatResult, BeatTracker, summarize
from app.services.audio_io import AudioData

log = logging.getLogger(__name__)

_trackers: list[BeatTracker] | None = None

# Fewer beats than this means the tracker failed, not that the song is very short.
MIN_BEATS = 4


def get_trackers() -> list[BeatTracker]:
    """Preferred tracker first, librosa always last as the safety net."""
    global _trackers
    if _trackers is not None:
        return _trackers

    from app.services.analysis.beat_this_tracker import BeatThisTracker
    from app.services.analysis.librosa_tracker import LibrosaTracker

    settings = get_settings()
    trackers: list[BeatTracker] = []
    if settings.beat_tracker == "beat_this":
        trackers.append(BeatThisTracker(checkpoint=settings.beat_this_checkpoint, device=settings.device))
    trackers.append(LibrosaTracker())
    _trackers = trackers
    return trackers


def set_trackers(trackers: list[BeatTracker] | None) -> None:
    """Override the trackers (tests). None resets to the configured ones."""
    global _trackers
    _trackers = trackers


def analyze_beats(audio: AudioData) -> tuple[BeatAnalysis, list[str]]:
    """Run trackers in order until one works. Returns (analysis, warnings about fallbacks)."""
    warnings: list[str] = []
    for tracker in get_trackers():
        try:
            result = tracker.track(audio)
        except Exception as exc:
            message = exc.message if isinstance(exc, AppError) else str(exc)
            log.warning("Beat tracker %s failed: %s", tracker.name, message)
            warnings.append(f"{tracker.name} failed ({message})")
            continue
        if len(result.beats) < MIN_BEATS:
            warnings.append(f"{tracker.name} found no steady beat")
            continue
        return summarize(result), warnings
    detail = "; ".join(warnings) or "no trackers configured"
    raise BeatTrackingError(f"Could not find the beat in this song: {detail}.")


__all__ = [
    "BeatAnalysis",
    "BeatResult",
    "BeatTracker",
    "BeatTrackingError",
    "analyze_beats",
    "get_trackers",
    "set_trackers",
]
