"""Response models for the API."""

from datetime import datetime

from pydantic import BaseModel, ConfigDict

from app.models import Job, JobStatus, JobStep, Song, SongStatus, Stem


class JobOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    song_id: str
    kind: str
    status: JobStatus
    step: JobStep
    progress: float
    message: str | None
    error_code: str | None
    error_message: str | None
    created_at: datetime
    updated_at: datetime


class StemOut(BaseModel):
    name: str
    separator: str
    media_type: str
    url: str


class SongSummary(BaseModel):
    id: str
    title: str
    artist: str | None
    duration_sec: float | None
    status: SongStatus
    created_at: datetime


class SongOut(SongSummary):
    original_filename: str
    stems: list[StemOut]
    latest_job: JobOut | None


class UploadOut(BaseModel):
    song: SongOut
    job: JobOut | None
    # True when this exact file was processed before and nothing new was queued.
    cached: bool


def stem_url(stem: Stem) -> str:
    return f"/api/songs/{stem.song_id}/stems/{stem.separator}/{stem.name}"


def song_summary(song: Song) -> SongSummary:
    return SongSummary(
        id=song.id,
        title=song.title,
        artist=song.artist,
        duration_sec=song.duration_sec,
        status=song.status,
        created_at=song.created_at,
    )


def song_out(song: Song) -> SongOut:
    stems = [
        StemOut(name=stem.name, separator=stem.separator, media_type=stem.media_type, url=stem_url(stem))
        for stem in song.stems
    ]
    latest = song.jobs[-1] if song.jobs else None
    return SongOut(
        id=song.id,
        title=song.title,
        artist=song.artist,
        duration_sec=song.duration_sec,
        status=song.status,
        created_at=song.created_at,
        original_filename=song.original_filename,
        stems=stems,
        latest_job=JobOut.model_validate(latest) if latest else None,
    )
