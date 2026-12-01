"""Database engine and session handling."""

from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker


class Base(DeclarativeBase):
    pass


_engine: Engine | None = None
_session_factory: sessionmaker[Session] | None = None


def init_db(database_url: str) -> Engine:
    """Create the engine and tables. Safe to call again (tests point it at a fresh DB)."""
    global _engine
    global _session_factory

    if _engine is not None:
        _engine.dispose()

    connect_args = {}
    is_sqlite = database_url.startswith("sqlite")
    if is_sqlite:
        # The inline job runner writes progress from another thread.
        connect_args["check_same_thread"] = False

    engine = create_engine(database_url, connect_args=connect_args, pool_pre_ping=True)

    if is_sqlite:
        event.listen(engine, "connect", _sqlite_pragmas)

    # Import models so their tables are registered before create_all.
    from app import models  # noqa: F401

    Base.metadata.create_all(engine)
    _drop_removed_tables(engine)

    _engine = engine
    _session_factory = sessionmaker(bind=engine, expire_on_commit=False)
    return engine


def _drop_removed_tables(engine: Engine) -> None:
    # Spotify linking was removed; older databases still have its table pointing at songs.
    with engine.begin() as connection:
        connection.execute(text("DROP TABLE IF EXISTS spotify_links"))


def _sqlite_pragmas(dbapi_connection, _record) -> None:
    # WAL lets the API read job progress while the worker thread writes it.
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA journal_mode=WAL")
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()


def ensure_db() -> None:
    """Initialise from settings if nobody has yet (e.g. inside a Celery worker)."""
    if _engine is None:
        from app.config import get_settings

        settings = get_settings()
        settings.data_dir.mkdir(parents=True, exist_ok=True)
        init_db(settings.resolved_database_url)


def get_session_factory() -> sessionmaker[Session]:
    if _session_factory is None:
        raise RuntimeError("Database not initialised. Call init_db() first.")
    return _session_factory


@contextmanager
def session_scope() -> Iterator[Session]:
    session = get_session_factory()()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def get_db() -> Iterator[Session]:
    """FastAPI dependency."""
    session = get_session_factory()()
    try:
        yield session
    finally:
        session.close()
