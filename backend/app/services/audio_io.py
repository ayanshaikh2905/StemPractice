"""Audio file I/O built on ffmpeg/ffprobe and soundfile."""

import json
import logging
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import soundfile as sf

from app.config import get_settings
from app.errors import FfmpegMissingError, FileTooLongError, UnsupportedFileError

log = logging.getLogger(__name__)

TARGET_SAMPLE_RATE = 44100
TARGET_CHANNELS = 2

STEM_CODECS = {
    "opus": {"ext": ".opus", "codec": "libopus", "media_type": "audio/ogg"},
    "mp3": {"ext": ".mp3", "codec": "libmp3lame", "media_type": "audio/mpeg"},
}


@dataclass
class AudioData:
    # Shape (channels, frames), float32 in roughly [-1, 1].
    samples: np.ndarray
    sample_rate: int

    @property
    def duration_sec(self) -> float:
        return self.samples.shape[1] / self.sample_rate


@dataclass
class ProbeResult:
    duration_sec: float | None
    title: str | None
    artist: str | None


def ffmpeg_available() -> bool:
    settings = get_settings()
    has_ffmpeg = shutil.which(settings.ffmpeg_bin) is not None
    has_ffprobe = shutil.which(settings.ffprobe_bin) is not None
    return has_ffmpeg and has_ffprobe


def _run(args: list[str], stdin_bytes: bytes | None = None) -> subprocess.CompletedProcess:
    try:
        return subprocess.run(args, input=stdin_bytes, capture_output=True, check=False)
    except FileNotFoundError as exc:
        raise FfmpegMissingError(
            f"'{args[0]}' was not found. Install ffmpeg and make sure ffmpeg and ffprobe "
            "are on PATH, or set FFMPEG_BIN / FFPROBE_BIN in .env."
        ) from exc


def probe(path: Path) -> ProbeResult:
    """Check that the file is decodable audio and read its duration and tags."""
    settings = get_settings()
    args = [
        settings.ffprobe_bin,
        "-v", "error",
        "-print_format", "json",
        "-show_format",
        "-show_streams",
        str(path),
    ]
    result = _run(args)
    if result.returncode != 0:
        raise UnsupportedFileError("This file could not be read as audio. Upload an MP3, WAV, FLAC or M4A file.")

    info = json.loads(result.stdout or b"{}")
    streams = info.get("streams", [])
    # ffprobe guesses the format from the extension, so a junk ".flac" still "has" a FLAC
    # stream. A real one also reports a sample rate and channel count.
    has_audio = any(_is_real_audio_stream(stream) for stream in streams)
    if not has_audio:
        raise UnsupportedFileError("This file has no audio track. Upload an MP3, WAV, FLAC or M4A file.")

    fmt = info.get("format", {})
    duration = _parse_float(fmt.get("duration"))
    # Tag keys vary in case between containers.
    tags = {key.lower(): value for key, value in fmt.get("tags", {}).items()}
    return ProbeResult(duration_sec=duration, title=tags.get("title"), artist=tags.get("artist"))


def check_duration(duration_sec: float | None) -> None:
    max_sec = get_settings().max_duration_sec
    if duration_sec is None:
        return
    if duration_sec > max_sec + 0.5:
        raise FileTooLongError(
            f"This song is {_fmt_minutes(duration_sec)} long. "
            f"The limit is {_fmt_minutes(max_sec)} for now."
        )


def convert_to_wav(src: Path, dst: Path) -> None:
    """Decode any supported input to 44.1 kHz stereo float WAV."""
    settings = get_settings()
    # Stop decoding just past the cap so a mislabeled 3-hour file can't fill the disk.
    max_seconds = settings.max_duration_sec + 1
    args = [
        settings.ffmpeg_bin,
        "-nostdin",
        "-hide_banner",
        "-loglevel", "error",
        "-y",
        "-i", str(src),
        "-vn",
        "-ac", str(TARGET_CHANNELS),
        "-ar", str(TARGET_SAMPLE_RATE),
        "-c:a", "pcm_f32le",
        "-t", f"{max_seconds:.0f}",
        str(dst),
    ]
    result = _run(args)
    if result.returncode != 0:
        detail = result.stderr.decode(errors="replace").strip()
        log.warning("ffmpeg failed to convert %s: %s", src.name, detail)
        raise UnsupportedFileError(
            "This file could not be decoded as audio. It may be damaged or use an unusual codec. "
            "Try exporting it again as MP3, WAV or FLAC."
        )


def read_wav(path: Path) -> AudioData:
    data, sample_rate = sf.read(str(path), dtype="float32", always_2d=True)
    # soundfile gives (frames, channels); the models expect (channels, frames).
    samples = np.ascontiguousarray(data.T)
    return AudioData(samples=samples, sample_rate=sample_rate)


def encode_stem(samples: np.ndarray, sample_rate: int, dst_without_ext: Path) -> tuple[Path, str]:
    """Compress one stem. Returns (written path, media type)."""
    settings = get_settings()
    codec = STEM_CODECS[settings.stem_format]
    dst = dst_without_ext.with_suffix(codec["ext"])
    channels = samples.shape[0]
    # ffmpeg reads interleaved frames from stdin, so no temporary WAV is needed.
    interleaved = np.ascontiguousarray(samples.T, dtype="<f4")
    args = [
        settings.ffmpeg_bin,
        "-nostdin",
        "-hide_banner",
        "-loglevel", "error",
        "-y",
        "-f", "f32le",
        "-ar", str(sample_rate),
        "-ac", str(channels),
        "-i", "pipe:0",
        "-c:a", codec["codec"],
        "-b:a", settings.stem_bitrate,
        str(dst),
    ]
    result = _run(args, stdin_bytes=interleaved.tobytes())
    if result.returncode != 0:
        detail = result.stderr.decode(errors="replace").strip()
        raise RuntimeError(f"ffmpeg failed to encode stem {dst.name}: {detail}")
    return dst, codec["media_type"]


def _is_real_audio_stream(stream: dict) -> bool:
    if stream.get("codec_type") != "audio":
        return False
    sample_rate = _parse_float(stream.get("sample_rate")) or 0
    channels = stream.get("channels") or 0
    return sample_rate > 0 and channels > 0


def _parse_float(value) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _fmt_minutes(seconds: float) -> str:
    total = int(round(seconds))
    minutes = total // 60
    secs = total % 60
    return f"{minutes}:{secs:02d}"
