"""The background processing job: convert -> separate -> (analyze, phase 2) -> done."""

import logging

from sqlalchemy import delete

from app.db import session_scope
from app.errors import AppError
from app.models import Job, JobStatus, JobStep, Song, SongStatus, Stem
from app.services import audio_io, storage
from app.services.separation import get_separator

log = logging.getLogger(__name__)

# Mixer order in the UI. Unknown stem names go after these.
STEM_ORDER = ["vocals", "drums", "bass", "guitar", "piano", "other", "rest"]

# Share of the progress bar each phase gets.
CONVERT_END = 0.05
SEPARATE_END = 0.85
ENCODE_END = 0.98


class JobReporter:
    """Writes step/progress to the Job row so the API can report it."""

    def __init__(self, job_id: str):
        self.job_id = job_id

    def update(
        self,
        step: JobStep | None = None,
        progress: float | None = None,
        message: str | None = None,
        status: JobStatus | None = None,
    ) -> None:
        with session_scope() as session:
            job = session.get(Job, self.job_id)
            if job is None:
                return
            if step is not None:
                job.step = step
            if progress is not None:
                job.progress = round(min(max(progress, 0.0), 1.0), 4)
            if message is not None:
                job.message = message
            if status is not None:
                job.status = status


def stem_sort_key(name: str) -> tuple[int, str]:
    if name in STEM_ORDER:
        return (STEM_ORDER.index(name), name)
    return (len(STEM_ORDER), name)


def run_process_job(job_id: str) -> None:
    reporter = JobReporter(job_id)

    with session_scope() as session:
        job = session.get(Job, job_id)
        if job is None:
            log.error("Job %s not found", job_id)
            return
        song_id = job.song_id
        source_ext = job.song.source_ext
        job.status = JobStatus.running
        job.song.status = SongStatus.processing

    try:
        _process(song_id, source_ext, reporter)
    except AppError as exc:
        log.warning("Job %s failed: %s", job_id, exc.message)
        _mark_failed(job_id, song_id, exc.code, exc.message)
    except Exception as exc:
        log.exception("Job %s crashed", job_id)
        _mark_failed(job_id, song_id, "internal_error", f"Processing failed unexpectedly: {exc}")


def _process(song_id: str, source_ext: str, reporter: JobReporter) -> None:
    reporter.update(step=JobStep.converting, progress=0.01, message="Converting to 44.1 kHz stereo WAV")
    src = storage.source_path(song_id, source_ext)
    wav = storage.mix_wav_path(song_id)
    audio_io.convert_to_wav(src, wav)
    audio = audio_io.read_wav(wav)
    # ffprobe's duration can be missing or wrong for some files; the decoded length is the truth.
    audio_io.check_duration(audio.duration_sec)

    with session_scope() as session:
        song = session.get(Song, song_id)
        song.duration_sec = audio.duration_sec

    reporter.update(step=JobStep.separating, progress=CONVERT_END, message="Loading separation model")
    separator = get_separator("demucs")

    def on_progress(fraction: float | None, note: str | None) -> None:
        overall = None
        if fraction is not None:
            overall = CONVERT_END + (SEPARATE_END - CONVERT_END) * fraction
        reporter.update(progress=overall, message=note or "Separating stems")

    stems = separator.separate(audio, progress=on_progress)
    sample_rate = audio.sample_rate
    del audio

    reporter.update(progress=SEPARATE_END, message="Compressing stems")
    out_dir = storage.stems_dir(song_id, separator.name)
    out_dir.mkdir(parents=True, exist_ok=True)
    names = sorted(stems.keys(), key=stem_sort_key)
    rows = []
    for index, name in enumerate(names):
        path, media_type = audio_io.encode_stem(stems[name], sample_rate, out_dir / name)
        rows.append(
            Stem(
                song_id=song_id,
                separator=separator.name,
                name=name,
                position=index,
                relative_path=storage.relative_to_data(path),
                media_type=media_type,
            )
        )
        fraction = (index + 1) / len(names)
        reporter.update(progress=SEPARATE_END + (ENCODE_END - SEPARATE_END) * fraction)

    # Phase 2 adds JobStep.analyzing (beats, tempo) here.

    with session_scope() as session:
        # Replace stems from an earlier, failed or repeated run of the same model.
        session.execute(delete(Stem).where(Stem.song_id == song_id, Stem.separator == separator.name))
        session.add_all(rows)
        song = session.get(Song, song_id)
        song.status = SongStatus.ready

    reporter.update(step=JobStep.done, progress=1.0, message="Done", status=JobStatus.succeeded)


def _mark_failed(job_id: str, song_id: str, code: str, message: str) -> None:
    with session_scope() as session:
        job = session.get(Job, job_id)
        if job is not None:
            job.status = JobStatus.failed
            job.error_code = code
            job.error_message = message
        song = session.get(Song, song_id)
        if song is not None:
            song.status = SongStatus.failed
