"""Response models for the API."""

from datetime import datetime

from pydantic import BaseModel, ConfigDict

from app.models import Analysis, Job, JobStatus, JobStep, Song, SongStatus, SpotifyLink, Stem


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


class AnalysisSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    tracker: str
    bpm: float
    time_signature: int


class AnalysisOut(AnalysisSummary):
    song_id: str
    # Seconds. The metronome follows these, not the BPM, so tempo drift is handled.
    beats: list[float]
    # Bar starts (beat 1). A subset of `beats`.
    downbeats: list[float]
    created_at: datetime


class SpotifyOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    spotify_id: str
    title: str
    artists: str
    album: str | None
    image_url: str | None
    duration_ms: int
    release_year: int | None
    url: str


class SpotifyLinkIn(BaseModel):
    url: str


class SongSummary(BaseModel):
    id: str
    # From the file's tags (or its name). The UI prefers `spotify` when present.
    title: str
    artist: str | None
    duration_sec: float | None
    status: SongStatus
    created_at: datetime
    spotify: SpotifyOut | None = None


class SongOut(SongSummary):
    original_filename: str
    stems: list[StemOut]
    latest_job: JobOut | None
    analysis: AnalysisSummary | None


class UploadOut(BaseModel):
    song: SongOut
    job: JobOut | None
    # True when this exact file was processed before and nothing new was queued.
    cached: bool
    # Non-fatal problems, e.g. the Spotify link could not be looked up.
    warnings: list[str] = []


def stem_url(stem: Stem) -> str:
    return f"/api/songs/{stem.song_id}/stems/{stem.separator}/{stem.name}"


def spotify_out(link: SpotifyLink | None) -> SpotifyOut | None:
    return SpotifyOut.model_validate(link) if link else None


def song_summary(song: Song) -> SongSummary:
    return SongSummary(
        id=song.id,
        title=song.title,
        artist=song.artist,
        duration_sec=song.duration_sec,
        status=song.status,
        created_at=song.created_at,
        spotify=spotify_out(song.spotify),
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
        analysis=AnalysisSummary.model_validate(song.analysis) if song.analysis else None,
        spotify=spotify_out(song.spotify),
    )


def analysis_out(analysis: Analysis) -> AnalysisOut:
    return AnalysisOut.model_validate(analysis)
