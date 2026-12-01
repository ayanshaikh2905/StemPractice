"""Demucs (htdemucs_6s) stem separation: vocals, drums, bass, guitar, piano, other."""

import logging
import threading

import numpy as np

from app.errors import GpuOutOfMemoryError, ModelNotAvailableError, UnsupportedTargetError
from app.services.audio_io import AudioData
from app.services.separation.base import ProgressFn, Separator, no_progress
from app.services.separation.chunking import process_in_chunks

log = logging.getLogger(__name__)

# Loading weights takes seconds, so keep each model in memory for the worker's lifetime.
_model_cache: dict[str, object] = {}
_model_lock = threading.Lock()


def resolve_device(requested: str) -> str:
    import torch

    if requested == "cpu":
        return "cpu"
    if torch.cuda.is_available():
        return "cuda"
    if requested == "cuda":
        log.warning("DEVICE=cuda was requested but CUDA is not available. Using CPU.")
    return "cpu"


def load_demucs_model(model_name: str):
    with _model_lock:
        if model_name in _model_cache:
            return _model_cache[model_name]
        try:
            from demucs.pretrained import get_model
        except ImportError as exc:
            raise ModelNotAvailableError(
                "Demucs is not installed. Install the worker requirements: "
                "pip install -r requirements-worker.txt"
            ) from exc
        try:
            model = get_model(model_name)
        except Exception as exc:
            raise ModelNotAvailableError(
                f"The Demucs model '{model_name}' is not downloaded and could not be fetched "
                f"({exc}). Connect to the internet once and run: python -m app.cli download-models"
            ) from exc
        model.eval()
        _model_cache[model_name] = model
        return model


class DemucsSeparator(Separator):
    def __init__(
        self,
        model_name: str = "htdemucs_6s",
        device: str = "auto",
        segment_sec: float | None = None,
        shifts: int = 1,
        chunk_sec: float = 40.0,
        overlap_sec: float = 4.0,
        cpu_fallback_on_oom: bool = True,
    ):
        self.name = model_name
        self.requested_device = device
        self.segment_sec = segment_sec
        self.shifts = shifts
        self.chunk_sec = chunk_sec
        self.overlap_sec = overlap_sec
        self.cpu_fallback_on_oom = cpu_fallback_on_oom

    def separate(
        self,
        audio: AudioData,
        target: str | None = None,
        progress: ProgressFn = no_progress,
    ) -> dict[str, np.ndarray]:
        import torch

        model = load_demucs_model(self.name)
        sources = list(model.sources)

        if target is not None and target not in sources:
            raise UnsupportedTargetError(
                f"'{target}' is not one of this model's stems ({', '.join(sources)}). "
                "Use 'any instrument' mode for other sounds."
            )
        if audio.sample_rate != model.samplerate:
            raise ValueError(f"Demucs expects {model.samplerate} Hz audio, got {audio.sample_rate} Hz.")

        device = resolve_device(self.requested_device)
        log.info("Separating %.1fs of audio with %s on %s", audio.duration_sec, self.name, device)

        # Same normalisation as the Demucs CLI: the model was trained on unit-variance input.
        mono = audio.samples.mean(axis=0)
        mean = float(mono.mean())
        std = float(mono.std()) + 1e-8
        normalized = (audio.samples - mean) / std

        state = {"device": device}

        def run_chunk(chunk: np.ndarray) -> dict[str, np.ndarray]:
            separated = self._apply_with_fallback(model, chunk, state, progress)
            return {name: separated[index] for index, name in enumerate(sources)}

        try:
            stems = process_in_chunks(
                normalized.astype(np.float32),
                audio.sample_rate,
                self.chunk_sec,
                self.overlap_sec,
                run_chunk,
                progress,
            )
        finally:
            if state["device"] == "cuda":
                # Hand VRAM back so other apps (and the browser) don't starve between jobs.
                torch.cuda.empty_cache()

        for name in stems:
            stems[name] = stems[name] * std + mean

        if target is None:
            return stems
        rest = sum(stems[name] for name in sources if name != target)
        return {target: stems[target], "rest": rest}

    def _apply_with_fallback(self, model, chunk: np.ndarray, state: dict, progress: ProgressFn) -> np.ndarray:
        import torch

        try:
            return self._apply(model, chunk, state["device"])
        except torch.cuda.OutOfMemoryError as exc:
            torch.cuda.empty_cache()
            if not self.cpu_fallback_on_oom:
                raise GpuOutOfMemoryError(
                    "The GPU ran out of memory while separating. Close other apps using the GPU, "
                    "set DEMUCS_SEGMENT_SEC=4 in .env, or set DEVICE=cpu."
                ) from exc
            log.warning("GPU out of memory; continuing this song on the CPU.")
            state["device"] = "cpu"
            progress(None, "GPU ran out of memory, continuing on the CPU (slower).")
            return self._apply(model, chunk, "cpu")

    def _apply(self, model, chunk: np.ndarray, device: str) -> np.ndarray:
        import torch
        from demucs.apply import apply_model

        mix = torch.from_numpy(chunk).unsqueeze(0)
        with torch.inference_mode():
            # split=True makes Demucs run its own ~8 s segments, which keeps VRAM low.
            out = apply_model(
                model,
                mix,
                shifts=self.shifts,
                split=True,
                overlap=0.25,
                progress=False,
                device=device,
                segment=self.segment_sec,
            )
        return out[0].cpu().numpy()
