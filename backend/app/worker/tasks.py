"""Celery tasks. They only call into the pipeline, so the same code runs inline or in Celery."""

from app.db import ensure_db
from app.services.pipeline import run_process_job
from app.worker.celery_app import celery_app


@celery_app.task(name="process_song")
def process_song_task(job_id: str) -> None:
    ensure_db()
    run_process_job(job_id)
