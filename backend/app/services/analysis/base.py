"""Beat tracking interface plus the maths that turns beat times into BPM and meter."""

from abc import ABC, abstractmethod
from collections import Counter
from dataclasses import dataclass

import numpy as np

from app.services.audio_io import AudioData

DEFAULT_TIME_SIGNATURE = 4


@dataclass
class BeatResult:
    """Raw tracker output, in seconds."""

    beats: list[float]
    downbeats: list[float]
    tracker: str


@dataclass
class BeatAnalysis:
    tracker: str
    bpm: float
    time_signature: int
    beats: list[float]
    downbeats: list[float]


class BeatTracker(ABC):
    name: str

    @abstractmethod
    def track(self, audio: AudioData) -> BeatResult:
        """Find beat and downbeat times in seconds. Raise if the audio can't be tracked."""


def estimate_bpm(beats: list[float]) -> float:
    if len(beats) < 2:
        return 0.0
    # Median beat gap ignores the odd missed or extra beat, unlike a mean.
    gaps = np.diff(np.asarray(beats))
    gaps = gaps[gaps > 0]
    if gaps.size == 0:
        return 0.0
    return float(60.0 / np.median(gaps))


def estimate_time_signature(beats: list[float], downbeats: list[float]) -> int:
    """Most common number of beats between consecutive downbeats (2..12)."""
    if len(downbeats) < 2 or len(beats) < 2:
        return DEFAULT_TIME_SIGNATURE
    beat_array = np.asarray(beats)
    # A small tolerance so a downbeat that sits exactly on a beat counts as that beat.
    tolerance = 0.03
    counts = []
    for start, end in zip(downbeats, downbeats[1:]):
        inside = np.sum((beat_array >= start - tolerance) & (beat_array < end - tolerance))
        if 2 <= inside <= 12:
            counts.append(int(inside))
    if not counts:
        return DEFAULT_TIME_SIGNATURE
    return Counter(counts).most_common(1)[0][0]


def summarize(result: BeatResult) -> BeatAnalysis:
    beats = sorted(round(float(t), 4) for t in result.beats)
    downbeats = sorted(round(float(t), 4) for t in result.downbeats)
    return BeatAnalysis(
        tracker=result.tracker,
        bpm=round(estimate_bpm(beats), 2),
        time_signature=estimate_time_signature(beats, downbeats),
        beats=beats,
        downbeats=downbeats,
    )
