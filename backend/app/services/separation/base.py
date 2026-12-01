"""The interface every separation model implements, so models can be swapped."""

from abc import ABC, abstractmethod
from collections.abc import Callable

import numpy as np

from app.services.audio_io import AudioData

# progress(fraction_done, optional_note). fraction None means "just a note, no new progress".
ProgressFn = Callable[[float | None, str | None], None]


def no_progress(_fraction: float | None, _note: str | None = None) -> None:
    return None


class Separator(ABC):
    # Stored on each Stem row, so results from different models can live side by side.
    name: str

    @abstractmethod
    def separate(
        self,
        audio: AudioData,
        target: str | None = None,
        progress: ProgressFn = no_progress,
    ) -> dict[str, np.ndarray]:
        """Split `audio` into stems.

        target=None returns every stem the model knows (e.g. Demucs' six).
        target="guitar" returns {"guitar": ..., "rest": ...}.
        Each array has shape (channels, frames) at audio.sample_rate.
        """
