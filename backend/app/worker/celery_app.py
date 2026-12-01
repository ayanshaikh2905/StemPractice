"""Celery app. Start a worker with:

    celery -A app.worker.celery_app worker --pool=solo --concurrency=1 --loglevel=info

--pool=solo is required on Windows and keeps one GPU job at a time.
"""

from celery import Celery

from app.config import get_settings

settings = get_settings()

celery_app = Celery("stempractice", broker=settings.redis_url, include=["app.worker.tasks"])
celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    # A job is only removed from Redis once it finished, so a crashed worker retries it.
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1,
    broker_connection_retry_on_startup=True,
)
