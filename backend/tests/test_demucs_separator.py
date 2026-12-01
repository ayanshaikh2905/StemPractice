"""DemucsSeparator logic with the model mocked out. A real-model test runs with RUN_MODEL_TESTS=1."""

import os
from types import SimpleNamespace

import numpy as np
import pytest

torch = pytest.importorskip("torch")
pytest.importorskip("demucs")

from app.errors import GpuOutOfMemoryError, UnsupportedTargetError  # noqa: E402
from app.services.audio_io import AudioData  # noqa: E402
from app.services.separation import demucs_separator as ds  # noqa: E402

FAKE_MODEL = SimpleNamespace(sources=["drums", "guitar", "other"], samplerate=44100)
SHARES = np.array([0.2, 0.3, 0.5], dtype=np.float32)


def make_audio(seconds=3.0):
    rng = np.random.default_rng(1)
    samples = (0.1 * rng.standard_normal((2, int(44100 * seconds)))).astype(np.float32)
    return AudioData(samples=samples, sample_rate=44100)


@pytest.fixture
def fake_model(monkeypatch):
    monkeypatch.setattr(ds, "load_demucs_model", lambda _name: FAKE_MODEL)
    monkeypatch.setattr(ds, "resolve_device", lambda _req: "cpu")

    def fake_apply(self, model, chunk, device):
        # Each "source" is a fixed share of the (normalised) input.
        return np.stack([chunk * share for share in SHARES])

    monkeypatch.setattr(ds.DemucsSeparator, "_apply", fake_apply)


def test_stems_sum_back_to_the_mix(fake_model):
    audio = make_audio()
    stems = ds.DemucsSeparator(chunk_sec=1.0, overlap_sec=0.2).separate(audio)

    assert set(stems) == {"drums", "guitar", "other"}
    # Denormalisation adds the mean back per stem; the shares sum to 1 so the mix matches.
    total = stems["drums"] + stems["guitar"] + stems["other"]
    mean = audio.samples.mean(axis=0).mean()
    np.testing.assert_allclose(total, audio.samples + 2 * mean, atol=1e-4)


def test_target_returns_stem_and_rest(fake_model):
    stems = ds.DemucsSeparator().separate(make_audio(), target="guitar")
    assert set(stems) == {"guitar", "rest"}


def test_unknown_target_is_rejected(fake_model):
    with pytest.raises(UnsupportedTargetError):
        ds.DemucsSeparator().separate(make_audio(), target="violin")


def test_oom_falls_back_to_cpu(fake_model, monkeypatch):
    monkeypatch.setattr(ds, "resolve_device", lambda _req: "cuda")
    monkeypatch.setattr(torch.cuda, "empty_cache", lambda: None)
    devices = []

    def flaky_apply(self, model, chunk, device):
        devices.append(device)
        if device == "cuda":
            raise torch.cuda.OutOfMemoryError("CUDA out of memory")
        return np.stack([chunk * share for share in SHARES])

    monkeypatch.setattr(ds.DemucsSeparator, "_apply", flaky_apply)
    notes = []
    separator = ds.DemucsSeparator(chunk_sec=1.0, overlap_sec=0.2)
    separator.separate(make_audio(), progress=lambda _f, note: notes.append(note))

    # Only the first chunk tries the GPU; after the OOM the rest stays on the CPU.
    assert devices[:2] == ["cuda", "cpu"]
    assert "cuda" not in devices[2:]
    assert any(note and "CPU" in note for note in notes)


def test_oom_without_fallback_raises_clear_error(fake_model, monkeypatch):
    monkeypatch.setattr(ds, "resolve_device", lambda _req: "cuda")
    monkeypatch.setattr(torch.cuda, "empty_cache", lambda: None)

    def oom(self, model, chunk, device):
        raise torch.cuda.OutOfMemoryError("CUDA out of memory")

    monkeypatch.setattr(ds.DemucsSeparator, "_apply", oom)
    with pytest.raises(GpuOutOfMemoryError):
        ds.DemucsSeparator(cpu_fallback_on_oom=False).separate(make_audio())


@pytest.mark.skipif(os.environ.get("RUN_MODEL_TESTS") != "1", reason="set RUN_MODEL_TESTS=1 to load real Demucs")
def test_real_htdemucs_6s():
    audio = make_audio(seconds=6.0)
    stems = ds.DemucsSeparator(model_name="htdemucs_6s").separate(audio)
    assert set(stems) == {"vocals", "drums", "bass", "guitar", "piano", "other"}
    for stem in stems.values():
        assert stem.shape == audio.samples.shape
