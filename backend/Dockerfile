# Two targets from one file:
#   api    - FastAPI, no PyTorch (small image)
#   worker - Celery + PyTorch/Demucs with CUDA

FROM python:3.11-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg libsndfile1 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt

FROM base AS api
COPY app ./app
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]

FROM base AS worker
COPY requirements-worker.txt .
RUN pip install -r requirements-worker.txt
COPY app ./app
# Bake the Demucs weights into the image so the worker works offline.
RUN python -m app.cli download-models
CMD ["celery", "-A", "app.worker.celery_app", "worker", "--pool=solo", "--concurrency=1", "--loglevel=info"]
