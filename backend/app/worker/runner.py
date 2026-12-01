"""Hands jobs to whichever backend is configured (Celery, a local thread, or run-now)."""

import logging
from concurrent.futures import ThreadPoolExecutor

from sqlalchemy import select

from app.config import get_settings
from app.db import session_scope
from app.models import Job, JobStatus, Song, SongStatus
from app.services.pipeline import run_job

log = logging.getLogger(__name__)

# One worker thread: the GPU can only run one separation at a time with 4 GB of VRAM.
_executor: ThreadPoolExecutor | None = None


def enqueue_job(job_id: str) -> None:
    backend = get_settings().job_backend
    if backend == "eager":
        run_job(job_id)
        return
    if backend == "inline":
        _get_executor().submit(_run_logged, job_id)
        return
    from app.worker.tasks import run_job_task

    run_job_task.delay(job_id)


def _get_executor() -> ThreadPoolExecutor:
    global _executor
    if _executor is None:
        _executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="stem-job")
    return _executor


def _run_logged(job_id: str) -> None:
    try:
        run_job(job_id)
    except Exception:
        log.exception("Inline job %s crashed", job_id)


def fail_interrupted_jobs() -> int:
    """Inline jobs die with the API process. Mark them failed so the UI doesn't wait forever."""
    if get_settings().job_backend != "inline":
        return 0
    count = 0
    with session_scope() as session:
        unfinished = [JobStatus.queued, JobStatus.running]
        jobs = session.scalars(select(Job).where(Job.status.in_(unfinished))).all()
        for job in jobs:
            job.status = JobStatus.failed
            job.error_code = "interrupted"
            job.error_message = "Processing was interrupted because the server restarted. Upload the file again to retry."
            song = session.get(Song, job.song_id)
            # An interrupted beat analysis leaves the song's stems intact.
            if song is not None and song.status != SongStatus.ready:
                song.status = SongStatus.failed
            count += 1
    return count


def shutdown() -> None:
    global _executor
    if _executor is not None:
        _executor.shutdown(wait=False, cancel_futures=True)
        _executor = None
