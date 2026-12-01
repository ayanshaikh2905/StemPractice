"""Beat and downbeat tracking with beat_this (CPJKU, ISMIR 2024).

It handles tempo drift well because it predicts every beat from the audio itself instead of
fitting one global tempo. Small model: runs fine on a 4 GB GPU or on the CPU.
"""

import logging
import threading

import numpy as np

from app.errors import ModelNotAvailableError
from app.services.analysis.base import BeatResult, BeatTracker
from app.services.audio_io import AudioData
from app.services.separation.demucs_separator import resolve_device

log = logging.getLogger(__name__)

_models: dict[tuple[str, str], object] = {}
_lock = threading.Lock()


def load_beat_this(checkpoint: str, device: str):
    key = (checkpoint, device)
    with _lock:
        if key in _models:
            return _models[key]
        try:
            from beat_this.inference import Audio2Beats
        except ImportError as exc:
            raise ModelNotAvailableError(
                "beat_this is not installed. Install the worker requirements: "
                "pip install -r requirements-worker.txt"
            ) from exc
        try:
            model = Audio2Beats(checkpoint_path=checkpoint, device=device, dbn=False)
        except Exception as exc:
            raise ModelNotAvailableError(
                f"The beat_this checkpoint '{checkpoint}' is not downloaded and could not be fetched "
                f"({exc}). Connect to the internet once and run: python -m app.cli download-models"
            ) from exc
        _models[key] = model
        return model


class BeatThisTracker(BeatTracker):
    name = "beat_this"

    def __init__(self, checkpoint: str = "final0", device: str = "auto"):
        self.checkpoint = checkpoint
        self.requested_device = device

    def track(self, audio: AudioData) -> BeatResult:
        import torch

        device = resolve_device(self.requested_device)
        # beat_this wants (frames, channels) and mixes to mono itself.
        signal = np.ascontiguousarray(audio.samples.T)
        try:
            beats, downbeats = self._run(signal, audio.sample_rate, device)
        except torch.cuda.OutOfMemoryError:
            torch.cuda.empty_cache()
            log.warning("GPU out of memory during beat tracking; retrying on the CPU.")
            beats, downbeats = self._run(signal, audio.sample_rate, "cpu")
        finally:
            if device == "cuda":
                torch.cuda.empty_cache()
        return BeatResult(beats=list(beats), downbeats=list(downbeats), tracker=self.name)

    def _run(self, signal: np.ndarray, sample_rate: int, device: str):
        import torch

        model = load_beat_this(self.checkpoint, device)
        with torch.inference_mode():
            return model(signal, sample_rate)
