"""Fallback beat tracker using librosa. No neural network, so it always works, but it is less
accurate than beat_this and it does not detect downbeats, so we estimate them (4/4 assumed)."""

import numpy as np

from app.services.analysis.base import BeatResult, BeatTracker
from app.services.audio_io import AudioData

ANALYSIS_SR = 22050
BEATS_PER_BAR = 4
# Kick drum and bass usually land on the downbeat, so look at low-frequency onsets.
LOW_BAND_FMAX = 200.0


class LibrosaTracker(BeatTracker):
    name = "librosa"

    def track(self, audio: AudioData) -> BeatResult:
        import librosa

        mono = audio.samples.mean(axis=0)
        y = librosa.resample(mono, orig_sr=audio.sample_rate, target_sr=ANALYSIS_SR)
        onset_env = librosa.onset.onset_strength(y=y, sr=ANALYSIS_SR)
        _tempo, beat_frames = librosa.beat.beat_track(onset_envelope=onset_env, sr=ANALYSIS_SR, units="frames")
        if len(beat_frames) < 2:
            raise ValueError("No steady beat found in this audio.")

        beats = librosa.frames_to_time(beat_frames, sr=ANALYSIS_SR)
        # Few mel bands: below 200 Hz there are only ~18 FFT bins to share between them.
        low_env = librosa.onset.onset_strength(y=y, sr=ANALYSIS_SR, fmax=LOW_BAND_FMAX, n_mels=8)
        phase = pick_downbeat_phase(low_env, beat_frames, BEATS_PER_BAR)
        downbeats = beats[phase::BEATS_PER_BAR]
        return BeatResult(beats=beats.tolist(), downbeats=downbeats.tolist(), tracker=self.name)


def pick_downbeat_phase(strength: np.ndarray, beat_frames: np.ndarray, beats_per_bar: int) -> int:
    """Which of the beats_per_bar possible bar alignments has the strongest low-end hits."""
    frames = np.clip(beat_frames, 0, len(strength) - 1)
    scores = [float(np.mean(strength[frames[phase::beats_per_bar]])) for phase in range(beats_per_bar)]
    return int(np.argmax(scores))
