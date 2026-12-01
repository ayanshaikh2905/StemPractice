"""Beat analysis: the BPM / meter maths, the librosa fallback, and tracker fallback order."""

import os

import numpy as np
import pytest

from app.errors import BeatTrackingError, ModelNotAvailableError
from app.services.analysis import analyze_beats, set_trackers
from app.services.analysis.base import (
    BeatResult,
    BeatTracker,
    estimate_bpm,
    estimate_time_signature,
    summarize,
)
from app.services.analysis.librosa_tracker import LibrosaTracker, pick_downbeat_phase
from app.services.audio_io import AudioData

SR = 44100


def click_track(bpm: float, seconds: float, beats_per_bar: int = 4, start: float = 0.5) -> AudioData:
    """Clicks on every beat, with a louder low thump on beat 1 like a kick drum."""
    total = int(seconds * SR)
    signal = np.zeros(total, dtype=np.float32)
    interval = 60.0 / bpm
    click_len = int(0.03 * SR)
    t = np.arange(click_len) / SR
    envelope = np.exp(-t * 120)
    high = 0.5 * np.sin(2 * np.pi * 2000 * t) * envelope
    low = 0.9 * np.sin(2 * np.pi * 60 * t) * envelope
    index = 0
    time = start
    while time < seconds - 0.05:
        pos = int(time * SR)
        click = high + (low if index % beats_per_bar == 0 else 0)
        end = min(total, pos + click_len)
        signal[pos:end] += click[: end - pos]
        index += 1
        time += interval
    return AudioData(samples=np.stack([signal, signal]), sample_rate=SR)


class StaticTracker(BeatTracker):
    def __init__(self, name, beats=None, error=None):
        self.name = name
        self.beats = beats or []
        self.error = error

    def track(self, audio):
        if self.error:
            raise self.error
        return BeatResult(beats=self.beats, downbeats=self.beats[::4], tracker=self.name)


@pytest.fixture(autouse=True)
def reset_trackers():
    yield
    set_trackers(None)


def test_bpm_from_median_gap_ignores_one_missed_beat():
    beats = [0.0, 0.5, 1.0, 1.5, 2.5, 3.0, 3.5]
    assert estimate_bpm(beats) == pytest.approx(120.0)


def test_time_signature_counts_beats_per_bar():
    beats = list(np.arange(0, 12, 0.5))
    assert estimate_time_signature(beats, beats[::3]) == 3
    assert estimate_time_signature(beats, beats[::4]) == 4
    # Not enough bars to tell: default to 4/4.
    assert estimate_time_signature(beats, beats[:1]) == 4


def test_summarize_rounds_and_sorts():
    result = BeatResult(beats=[1.000049, 0.5, 1.5], downbeats=[0.5], tracker="x")
    analysis = summarize(result)
    assert analysis.beats == [0.5, 1.0, 1.5]
    assert analysis.bpm == 120.0


def test_drifting_tempo_keeps_every_beat():
    # A live take speeding up from 100 to 110 BPM: the beat list must be kept as-is.
    gaps = np.linspace(0.6, 60 / 110, 40)
    beats = list(np.cumsum(gaps))
    analysis = summarize(BeatResult(beats=beats, downbeats=beats[::4], tracker="x"))
    assert len(analysis.beats) == 40
    assert analysis.beats[-1] == pytest.approx(beats[-1], abs=1e-3)


def test_downbeat_phase_picks_strongest_beat():
    strength = np.zeros(100)
    frames = np.arange(0, 80, 10)
    strength[frames[2::4]] = 5.0
    assert pick_downbeat_phase(strength, frames, 4) == 2


def test_librosa_finds_tempo_and_bar_starts():
    audio = click_track(bpm=120, seconds=16)
    result = LibrosaTracker().track(audio)
    analysis = summarize(result)

    assert analysis.bpm == pytest.approx(120, abs=3)
    # The accented clicks (bar starts) are at 0.5, 2.5, 4.5 ... seconds.
    first_down = analysis.downbeats[0]
    assert (first_down - 0.5) % 2.0 == pytest.approx(0, abs=0.06) or (first_down - 0.5) % 2.0 == pytest.approx(2.0, abs=0.06)


def test_falls_back_when_first_tracker_fails():
    grid = list(np.arange(0, 10, 0.5))
    set_trackers([
        StaticTracker("broken", error=ModelNotAvailableError("weights missing")),
        StaticTracker("backup", beats=grid),
    ])
    analysis, warnings = analyze_beats(click_track(120, 2))
    assert analysis.tracker == "backup"
    assert "weights missing" in warnings[0]


def test_tracker_finding_no_beats_counts_as_failure():
    set_trackers([StaticTracker("empty", beats=[1.0]), StaticTracker("backup", beats=list(np.arange(0, 5, 0.5)))])
    analysis, warnings = analyze_beats(click_track(120, 2))
    assert analysis.tracker == "backup"
    assert "no steady beat" in warnings[0]


def test_all_trackers_failing_raises_clear_error():
    set_trackers([StaticTracker("a", error=RuntimeError("boom"))])
    with pytest.raises(BeatTrackingError) as info:
        analyze_beats(click_track(120, 2))
    assert "boom" in info.value.message


@pytest.mark.skipif(os.environ.get("RUN_MODEL_TESTS") != "1", reason="set RUN_MODEL_TESTS=1 to load real beat_this")
def test_real_beat_this_on_click_track():
    pytest.importorskip("beat_this")
    from app.services.analysis.beat_this_tracker import BeatThisTracker

    audio = click_track(bpm=100, seconds=20)
    analysis = summarize(BeatThisTracker().track(audio))
    assert analysis.bpm == pytest.approx(100, abs=2)
    assert len(analysis.downbeats) >= 3
