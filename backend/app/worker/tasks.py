"""Celery tasks. They only call into the pipeline, so the same code runs inline or in Celery."""

from app.db import ensure_db
from app.services.pipeline import run_job
from app.worker.celery_app import celery_app


@celery_app.task(name="run_job")
def run_job_task(job_id: str) -> None:
    ensure_db()
    run_job(job_id)


# Name used by Phase 1; keeps any job already queued in Redis runnable after an upgrade.
@celery_app.task(name="process_song")
def process_song_task(job_id: str) -> None:
    ensure_db()
    run_job(job_id)
