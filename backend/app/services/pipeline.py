"""Background jobs.

process: convert -> separate -> analyze beats -> done (a new upload)
analyze: analyze beats only (songs from before Phase 2, or a re-run)
"""

import logging

from sqlalchemy import delete

from app.db import session_scope
from app.errors import AppError
from app.models import Analysis, Job, JobKind, JobStatus, JobStep, Song, SongStatus, Stem
from app.services import audio_io, storage
from app.services.analysis import BeatAnalysis, analyze_beats
from app.services.separation import get_separator

log = logging.getLogger(__name__)

# Mixer order in the UI. Unknown stem names go after these.
STEM_ORDER = ["vocals", "drums", "bass", "guitar", "piano", "other", "rest"]

# Share of the progress bar each phase of a "process" job gets.
CONVERT_END = 0.05
SEPARATE_END = 0.80
ENCODE_END = 0.90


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


def run_job(job_id: str) -> None:
    reporter = JobReporter(job_id)

    with session_scope() as session:
        job = session.get(Job, job_id)
        if job is None:
            log.error("Job %s not found", job_id)
            return
        song_id = job.song_id
        source_ext = job.song.source_ext
        kind = job.kind
        job.status = JobStatus.running
        if kind == JobKind.process:
            job.song.status = SongStatus.processing

    try:
        if kind == JobKind.analyze:
            _analyze_only(song_id, source_ext, reporter)
        else:
            _process(song_id, source_ext, reporter)
    except AppError as exc:
        log.warning("Job %s failed: %s", job_id, exc.message)
        _mark_failed(job_id, song_id, exc.code, exc.message, fail_song=kind == JobKind.process)
    except Exception as exc:
        log.exception("Job %s crashed", job_id)
        message = f"Processing failed unexpectedly: {exc}"
        _mark_failed(job_id, song_id, "internal_error", message, fail_song=kind == JobKind.process)


def _process(song_id: str, source_ext: str, reporter: JobReporter) -> None:
    reporter.update(step=JobStep.converting, progress=0.01, message="Converting to 44.1 kHz stereo WAV")
    audio = _load_mix(song_id, source_ext)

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

    reporter.update(progress=SEPARATE_END, message="Compressing stems")
    out_dir = storage.stems_dir(song_id, separator.name)
    out_dir.mkdir(parents=True, exist_ok=True)
    names = sorted(stems.keys(), key=stem_sort_key)
    rows = []
    for index, name in enumerate(names):
        path, media_type = audio_io.encode_stem(stems[name], audio.sample_rate, out_dir / name)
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
    del stems

    with session_scope() as session:
        # Replace stems from an earlier, failed or repeated run of the same model.
        session.execute(delete(Stem).where(Stem.song_id == song_id, Stem.separator == separator.name))
        session.add_all(rows)

    reporter.update(step=JobStep.analyzing, progress=ENCODE_END, message="Finding the beat")
    final_message = "Done"
    try:
        analysis, warnings = analyze_beats(audio)
        _save_analysis(song_id, analysis)
        if warnings:
            final_message = f"Done (beat tracking used the {analysis.tracker} fallback)"
    except AppError as exc:
        # Stems are still useful without a beat grid; the user can retry the analysis later.
        log.warning("Beat analysis failed for %s: %s", song_id, exc.message)
        final_message = f"Stems ready, but the beat could not be found: {exc.message}"

    with session_scope() as session:
        song = session.get(Song, song_id)
        song.status = SongStatus.ready

    reporter.update(step=JobStep.done, progress=1.0, message=final_message, status=JobStatus.succeeded)


def _analyze_only(song_id: str, source_ext: str, reporter: JobReporter) -> None:
    reporter.update(step=JobStep.analyzing, progress=0.05, message="Loading audio")
    audio = _load_mix(song_id, source_ext)
    reporter.update(progress=0.2, message="Finding the beat")
    analysis, warnings = analyze_beats(audio)
    _save_analysis(song_id, analysis)
    message = "Done"
    if warnings:
        message = f"Done (used the {analysis.tracker} fallback)"
    reporter.update(step=JobStep.done, progress=1.0, message=message, status=JobStatus.succeeded)


def _load_mix(song_id: str, source_ext: str) -> audio_io.AudioData:
    wav = storage.mix_wav_path(song_id)
    if not wav.exists():
        src = storage.source_path(song_id, source_ext)
        audio_io.convert_to_wav(src, wav)
    audio = audio_io.read_wav(wav)
    # ffprobe's duration can be missing or wrong for some files; the decoded length is the truth.
    audio_io.check_duration(audio.duration_sec)
    return audio


def _save_analysis(song_id: str, analysis: BeatAnalysis) -> None:
    with session_scope() as session:
        row = session.get(Analysis, song_id)
        if row is None:
            row = Analysis(song_id=song_id)
            session.add(row)
        row.tracker = analysis.tracker
        row.bpm = analysis.bpm
        row.time_signature = analysis.time_signature
        row.beats = analysis.beats
        row.downbeats = analysis.downbeats


def _mark_failed(job_id: str, song_id: str, code: str, message: str, fail_song: bool) -> None:
    with session_scope() as session:
        job = session.get(Job, job_id)
        if job is not None:
            job.status = JobStatus.failed
            job.error_code = code
            job.error_message = message
        song = session.get(Song, song_id)
        # A failed re-analysis must not hide a song whose stems are fine.
        if song is not None and fail_song:
            song.status = SongStatus.failed
