import numpy as np

from app.services import audio_io
from tests.conftest import requires_ffmpeg, write_tone


@requires_ffmpeg
def test_convert_resamples_mono_to_44k_stereo(settings, tmp_path):
    src = write_tone(tmp_path / "mono.wav", seconds=2.0, sample_rate=22050, channels=1)
    dst = tmp_path / "out.wav"

    audio_io.convert_to_wav(src, dst)
    audio = audio_io.read_wav(dst)

    assert audio.sample_rate == 44100
    assert audio.samples.shape[0] == 2
    assert abs(audio.duration_sec - 2.0) < 0.01


@requires_ffmpeg
def test_probe_reads_duration(settings, tone_wav):
    result = audio_io.probe(tone_wav)
    assert abs(result.duration_sec - 3.0) < 0.01


@requires_ffmpeg
def test_encode_stem_makes_decodable_file(settings, tmp_path):
    samples = np.zeros((2, 44100), dtype=np.float32)
    path, media_type = audio_io.encode_stem(samples, 44100, tmp_path / "vocals")

    assert path.suffix == ".opus"
    assert media_type == "audio/ogg"
    assert abs(audio_io.probe(path).duration_sec - 1.0) < 0.05


@requires_ffmpeg
def test_encode_stem_mp3(settings, tmp_path):
    settings.stem_format = "mp3"
    samples = np.zeros((2, 44100), dtype=np.float32)
    path, media_type = audio_io.encode_stem(samples, 44100, tmp_path / "bass")
    assert path.suffix == ".mp3"
    assert media_type == "audio/mpeg"


def test_duration_cap_message(settings):
    settings.max_duration_sec = 600
    audio_io.check_duration(599.0)
    audio_io.check_duration(None)
    try:
        audio_io.check_duration(725.0)
    except audio_io.FileTooLongError as exc:
        assert "12:05" in exc.message
        assert "10:00" in exc.message
    else:
        raise AssertionError("expected FileTooLongError")
