"""SQLAlchemy models."""

import enum
import uuid
from datetime import datetime, timezone

from sqlalchemy import JSON, DateTime, Enum, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


def _uuid() -> str:
    return uuid.uuid4().hex


def _now() -> datetime:
    return datetime.now(timezone.utc)


class JobKind:
    # Full pipeline for a new upload.
    process = "process"
    # Beat analysis only (songs processed before Phase 2, or a re-run).
    analyze = "analyze"


class SongStatus(str, enum.Enum):
    pending = "pending"
    processing = "processing"
    ready = "ready"
    failed = "failed"


class JobStatus(str, enum.Enum):
    queued = "queued"
    running = "running"
    succeeded = "succeeded"
    failed = "failed"


class JobStep(str, enum.Enum):
    queued = "queued"
    converting = "converting"
    separating = "separating"
    analyzing = "analyzing"
    done = "done"


class Song(Base):
    __tablename__ = "songs"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    # SHA-256 of the uploaded bytes: the cache key so a song is never processed twice.
    file_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    original_filename: Mapped[str] = mapped_column(String(512))
    source_ext: Mapped[str] = mapped_column(String(8))
    title: Mapped[str] = mapped_column(String(512))
    artist: Mapped[str | None] = mapped_column(String(512), nullable=True)
    duration_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    status: Mapped[SongStatus] = mapped_column(Enum(SongStatus), default=SongStatus.pending)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    stems: Mapped[list["Stem"]] = relationship(
        back_populates="song", cascade="all, delete-orphan", order_by="Stem.position"
    )
    jobs: Mapped[list["Job"]] = relationship(
        back_populates="song", cascade="all, delete-orphan", order_by="Job.created_at"
    )
    analysis: Mapped["Analysis | None"] = relationship(
        back_populates="song", cascade="all, delete-orphan", uselist=False
    )
    spotify: Mapped["SpotifyLink | None"] = relationship(
        back_populates="song", cascade="all, delete-orphan", uselist=False
    )


class Stem(Base):
    __tablename__ = "stems"
    __table_args__ = (UniqueConstraint("song_id", "separator", "name"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    song_id: Mapped[str] = mapped_column(ForeignKey("songs.id", ondelete="CASCADE"), index=True)
    # Which model produced it, e.g. "htdemucs_6s". Lets several separations coexist.
    separator: Mapped[str] = mapped_column(String(64))
    name: Mapped[str] = mapped_column(String(64))
    position: Mapped[int] = mapped_column(Integer, default=0)
    relative_path: Mapped[str] = mapped_column(String(512))
    media_type: Mapped[str] = mapped_column(String(64))

    song: Mapped[Song] = relationship(back_populates="stems")


class Analysis(Base):
    """Beat/tempo analysis. A separate table so adding it needed no migration of `songs`."""

    __tablename__ = "analyses"

    song_id: Mapped[str] = mapped_column(ForeignKey("songs.id", ondelete="CASCADE"), primary_key=True)
    tracker: Mapped[str] = mapped_column(String(32))
    bpm: Mapped[float] = mapped_column(Float)
    time_signature: Mapped[int] = mapped_column(Integer)
    # Seconds. Hundreds to a few thousand floats per song, so JSON is fine.
    beats: Mapped[list[float]] = mapped_column(JSON)
    downbeats: Mapped[list[float]] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    song: Mapped[Song] = relationship(back_populates="analysis")


class SpotifyLink(Base):
    """Spotify metadata shown with the uploaded audio. Metadata only: no Spotify audio is used."""

    __tablename__ = "spotify_links"

    song_id: Mapped[str] = mapped_column(ForeignKey("songs.id", ondelete="CASCADE"), primary_key=True)
    spotify_id: Mapped[str] = mapped_column(String(32), index=True)
    title: Mapped[str] = mapped_column(String(512))
    artists: Mapped[str] = mapped_column(String(512))
    album: Mapped[str | None] = mapped_column(String(512), nullable=True)
    image_url: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    duration_ms: Mapped[int] = mapped_column(Integer)
    release_year: Mapped[int | None] = mapped_column(Integer, nullable=True)
    url: Mapped[str] = mapped_column(String(512))
    linked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    song: Mapped[Song] = relationship(back_populates="spotify")


class Job(Base):
    __tablename__ = "jobs"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    song_id: Mapped[str] = mapped_column(ForeignKey("songs.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(32), default=JobKind.process)
    status: Mapped[JobStatus] = mapped_column(Enum(JobStatus), default=JobStatus.queued)
    step: Mapped[JobStep] = mapped_column(Enum(JobStep), default=JobStep.queued)
    progress: Mapped[float] = mapped_column(Float, default=0.0)
    message: Mapped[str | None] = mapped_column(Text, nullable=True)
    error_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)

    song: Mapped[Song] = relationship(back_populates="jobs")
