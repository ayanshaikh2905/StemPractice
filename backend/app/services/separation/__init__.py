"""Stem separation. Callers use get_separator() and the Separator interface only."""

from app.config import get_settings
from app.services.separation.base import ProgressFn, Separator

_separators: dict[str, Separator] = {}


def get_separator(kind: str = "demucs") -> Separator:
    if kind in _separators:
        return _separators[kind]

    settings = get_settings()
    if kind == "demucs":
        from app.services.separation.demucs_separator import DemucsSeparator

        separator = DemucsSeparator(
            model_name=settings.demucs_model,
            device=settings.device,
            segment_sec=settings.demucs_segment_sec,
            shifts=settings.demucs_shifts,
            chunk_sec=settings.separation_chunk_sec,
            overlap_sec=settings.separation_overlap_sec,
            cpu_fallback_on_oom=settings.cpu_fallback_on_oom,
        )
    else:
        raise ValueError(f"Unknown separator kind: {kind}")

    _separators[kind] = separator
    return separator


def set_separator(kind: str, separator: Separator) -> None:
    """Override a separator (used by tests to avoid loading real models)."""
    _separators[kind] = separator


def clear_separators() -> None:
    _separators.clear()


__all__ = ["ProgressFn", "Separator", "get_separator", "set_separator", "clear_separators"]
