"""Song upload, listing, and stem file serving."""

from pathlib import Path

from fastapi import APIRouter, Depends, File, Response, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.errors import AnalysisMissingError, ConflictError, NotFoundError, UnsupportedFileError
from app.models import Job, JobKind, JobStatus, Song, SongStatus, Stem
from app.schemas import (
    AnalysisOut,
    JobOut,
    SongOut,
    SongSummary,
    UploadOut,
    analysis_out,
    song_out,
    song_summary,
)
from app.services import audio_io, storage
from app.worker.runner import enqueue_job

router = APIRouter(prefix="/api/songs", tags=["songs"])


@router.post("", response_model=UploadOut, status_code=202)
def upload_song(response: Response, file: UploadFile = File(...), db: Session = Depends(get_db)) -> UploadOut:
    """Upload audio and queue it for separation and beat analysis."""
    settings = get_settings()
    filename = file.filename or "upload"
    ext = Path(filename).suffix.lower()
    if ext not in settings.allowed_extensions:
        shown = ext or "files without an extension"
        raise UnsupportedFileError(f"{shown} is not supported. Upload an MP3, WAV, FLAC or M4A file.")

    tmp_path, file_hash = storage.save_upload_to_temp(file.file, ext)
    try:
        existing = db.scalar(select(Song).where(Song.file_hash == file_hash))
        if existing is not None:
            shortcut = _cached_or_active(response, existing)
            if shortcut is not None:
                return shortcut

        # Validate before any (re)processing, including retries of an earlier failure.
        probe = audio_io.probe(tmp_path)
        audio_io.check_duration(probe.duration_sec)

        if existing is not None:
            return _retry_failed(db, existing, tmp_path)

        song = Song(
            file_hash=file_hash,
            original_filename=filename,
            source_ext=ext,
            title=probe.title or Path(filename).stem,
            artist=probe.artist,
            duration_sec=probe.duration_sec,
            status=SongStatus.pending,
        )
        db.add(song)
        try:
            db.flush()
        except IntegrityError:
            # Someone uploaded the same file at the same moment.
            db.rollback()
            existing = db.scalar(select(Song).where(Song.file_hash == file_hash))
            shortcut = _cached_or_active(response, existing)
            if shortcut is not None:
                return shortcut
            return _retry_failed(db, existing, tmp_path)

        storage.move_into_song(tmp_path, song.id, ext)
        job = Job(song_id=song.id)
        db.add(job)
        db.commit()
    finally:
        tmp_path.unlink(missing_ok=True)

    return _enqueue_and_respond(db, song.id, job.id)


def _cached_or_active(response: Response, song: Song) -> UploadOut | None:
    """Same file seen before: return the finished result or the job still working on it."""
    if song.status == SongStatus.ready:
        response.status_code = 200
        return UploadOut(song=song_out(song), job=None, cached=True)

    active = [job for job in song.jobs if job.status in (JobStatus.queued, JobStatus.running)]
    if active:
        return UploadOut(song=song_out(song), job=JobOut.model_validate(active[-1]), cached=False)
    return None


def _retry_failed(db: Session, song: Song, tmp_path: Path) -> UploadOut:
    """The earlier attempt failed: keep the song row and process it again."""
    source = storage.source_path(song.id, song.source_ext)
    if not source.exists():
        storage.move_into_song(tmp_path, song.id, song.source_ext)
    job = Job(song_id=song.id)
    db.add(job)
    song.status = SongStatus.pending
    db.commit()
    return _enqueue_and_respond(db, song.id, job.id)


def _enqueue_and_respond(db: Session, song_id: str, job_id: str) -> UploadOut:
    enqueue_job(job_id)
    # The job may have run already (eager mode) in another session; reload fresh rows.
    db.expire_all()
    song = db.get(Song, song_id)
    job = db.get(Job, job_id)
    return UploadOut(song=song_out(song), job=JobOut.model_validate(job), cached=False)


@router.get("", response_model=list[SongSummary])
def list_songs(db: Session = Depends(get_db)) -> list[SongSummary]:
    songs = db.scalars(select(Song).order_by(Song.created_at.desc())).all()
    return [song_summary(song) for song in songs]


@router.get("/{song_id}", response_model=SongOut)
def get_song(song_id: str, db: Session = Depends(get_db)) -> SongOut:
    return song_out(_get_song(db, song_id))


@router.delete("/{song_id}", status_code=204)
def delete_song(song_id: str, db: Session = Depends(get_db)) -> Response:
    song = _get_song(db, song_id)
    busy = any(job.status in (JobStatus.queued, JobStatus.running) for job in song.jobs)
    if busy:
        raise ConflictError("This song is still being processed. Delete it after the job finishes.")
    db.delete(song)
    db.commit()
    storage.delete_song_files(song_id)
    return Response(status_code=204)


@router.get("/{song_id}/stems/{separator}/{name}")
def get_stem_file(song_id: str, separator: str, name: str, db: Session = Depends(get_db)) -> FileResponse:
    stem = db.scalar(
        select(Stem).where(Stem.song_id == song_id, Stem.separator == separator, Stem.name == name)
    )
    if stem is None:
        raise NotFoundError(f"No '{name}' stem for this song.")
    path = storage.resolve(stem.relative_path)
    if not path.exists():
        raise NotFoundError(f"The '{name}' stem file is missing on disk. Re-upload the song.")
    headers = {"Cache-Control": "private, max-age=86400"}
    return FileResponse(path, media_type=stem.media_type, headers=headers)


@router.get("/{song_id}/analysis", response_model=AnalysisOut)
def get_analysis(song_id: str, db: Session = Depends(get_db)) -> AnalysisOut:
    song = _get_song(db, song_id)
    if song.analysis is None:
        raise AnalysisMissingError("This song has not been analyzed yet. POST to this URL to analyze it.")
    return analysis_out(song.analysis)


@router.post("/{song_id}/analysis", response_model=JobOut, status_code=202)
def start_analysis(song_id: str, db: Session = Depends(get_db)) -> JobOut:
    """(Re)run beat tracking, e.g. for songs processed before beat analysis existed."""
    song = _get_song(db, song_id)
    if song.status != SongStatus.ready:
        raise ConflictError("Beats can be analyzed once the song has finished processing.")
    busy = any(job.status in (JobStatus.queued, JobStatus.running) for job in song.jobs)
    if busy:
        raise ConflictError("This song already has a job running. Wait for it to finish.")
    job = Job(song_id=song.id, kind=JobKind.analyze)
    db.add(job)
    db.commit()
    job_id = job.id
    enqueue_job(job_id)
    db.expire_all()
    return JobOut.model_validate(db.get(Job, job_id))


def _get_song(db: Session, song_id: str) -> Song:
    song = db.get(Song, song_id)
    if song is None:
        raise NotFoundError("Song not found.")
    return song
