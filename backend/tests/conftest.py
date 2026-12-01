import shutil
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
from fastapi.testclient import TestClient

from app.config import get_settings
from app.services.analysis import set_trackers
from app.services.analysis.base import BeatResult, BeatTracker
from app.services.audio_io import AudioData
from app.services.separation import clear_separators, set_separator
from app.services.separation.base import Separator, no_progress


def _ffmpeg_found() -> bool:
    settings = get_settings()
    found = shutil.which(settings.ffmpeg_bin) and shutil.which(settings.ffprobe_bin)
    get_settings.cache_clear()
    return bool(found)


requires_ffmpeg = pytest.mark.skipif(not _ffmpeg_found(), reason="ffmpeg/ffprobe not found")


class FakeSeparator(Separator):
    """Splits the mix into two scaled copies. Fast and deterministic."""

    name = "fake"

    def __init__(self):
        self.error: Exception | None = None
        self.calls = 0

    def separate(self, audio: AudioData, target=None, progress=no_progress):
        self.calls += 1
        if self.error is not None:
            raise self.error
        progress(0.5, None)
        progress(1.0, None)
        return {
            "guitar": audio.samples * 0.25,
            "vocals": audio.samples * 0.75,
        }


class FakeTracker(BeatTracker):
    """A steady 120 BPM 4/4 grid across the whole clip."""

    name = "fake"

    def __init__(self):
        self.error: Exception | None = None
        self.calls = 0

    def track(self, audio: AudioData) -> BeatResult:
        self.calls += 1
        if self.error is not None:
            raise self.error
        beats = list(np.arange(0.25, audio.duration_sec, 0.5))
        return BeatResult(beats=beats, downbeats=beats[::4], tracker=self.name)


@pytest.fixture
def settings(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("DATABASE_URL", "")
    monkeypatch.setenv("JOB_BACKEND", "eager")
    get_settings.cache_clear()
    yield get_settings()
    get_settings.cache_clear()


@pytest.fixture
def fake_separator():
    separator = FakeSeparator()
    set_separator("demucs", separator)
    yield separator
    clear_separators()


@pytest.fixture
def fake_tracker():
    tracker = FakeTracker()
    set_trackers([tracker])
    yield tracker
    set_trackers(None)


@pytest.fixture
def client(settings, fake_separator, fake_tracker):
    from app.main import create_app

    with TestClient(create_app()) as test_client:
        yield test_client


def write_tone(path: Path, seconds: float = 3.0, sample_rate: int = 44100, channels: int = 2, freq: float = 440.0) -> Path:
    t = np.arange(int(seconds * sample_rate)) / sample_rate
    tone = 0.3 * np.sin(2 * np.pi * freq * t)
    data = np.stack([tone] * channels, axis=1).astype(np.float32)
    sf.write(str(path), data, sample_rate)
    return path


@pytest.fixture
def tone_wav(tmp_path) -> Path:
    return write_tone(tmp_path / "tone.wav")
