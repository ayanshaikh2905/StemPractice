"""Split long audio into overlapping chunks, process each one, and crossfade the results.

This keeps RAM and VRAM bounded for long songs and gives us real progress updates.
"""

from collections.abc import Callable

import numpy as np

from app.services.separation.base import ProgressFn, no_progress

ChunkFn = Callable[[np.ndarray], dict[str, np.ndarray]]


def chunk_bounds(total: int, chunk: int, overlap: int) -> list[tuple[int, int]]:
    if total <= chunk:
        return [(0, total)]
    hop = chunk - overlap
    bounds = []
    start = 0
    while True:
        end = min(start + chunk, total)
        bounds.append((start, end))
        if end == total:
            break
        start += hop
    return bounds


def _fade_weights(length: int, overlap: int, fade_in: bool, fade_out: bool) -> np.ndarray:
    weights = np.ones(length, dtype=np.float32)
    # Strictly inside (0, 1) so the weight sum never hits zero; in + out sums to 1.
    ramp = np.linspace(0.0, 1.0, overlap + 2, dtype=np.float32)[1:-1]
    ramp_len = min(overlap, length)
    if fade_in:
        weights[:ramp_len] = ramp[:ramp_len]
    if fade_out:
        weights[length - ramp_len:] = ramp[::-1][overlap - ramp_len:]
    return weights


def process_in_chunks(
    samples: np.ndarray,
    sample_rate: int,
    chunk_sec: float,
    overlap_sec: float,
    fn: ChunkFn,
    progress: ProgressFn = no_progress,
) -> dict[str, np.ndarray]:
    channels, total = samples.shape
    chunk = max(int(chunk_sec * sample_rate), 1)
    overlap = int(overlap_sec * sample_rate)
    overlap = min(overlap, chunk // 2)
    bounds = chunk_bounds(total, chunk, overlap)

    outputs: dict[str, np.ndarray] = {}
    weight_sum = np.zeros(total, dtype=np.float32)

    for index, (start, end) in enumerate(bounds):
        piece = np.ascontiguousarray(samples[:, start:end])
        result = fn(piece)
        is_first = index == 0
        is_last = index == len(bounds) - 1
        weights = _fade_weights(end - start, overlap, fade_in=not is_first, fade_out=not is_last)

        for name, stem in result.items():
            if name not in outputs:
                outputs[name] = np.zeros((stem.shape[0], total), dtype=np.float32)
            outputs[name][:, start:end] += stem * weights

        weight_sum[start:end] += weights
        progress((index + 1) / len(bounds), None)

    for name in outputs:
        outputs[name] /= weight_sum
    return outputs
