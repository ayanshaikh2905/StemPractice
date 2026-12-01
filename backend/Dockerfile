# syntax=docker/dockerfile:1
# Two targets from one file:
#   api    - FastAPI, no PyTorch (small image)
#   worker - Celery + PyTorch/Demucs/beat_this with CUDA

FROM python:3.11-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg libsndfile1 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
# The pip cache mount keeps downloads between builds without bloating the image.
RUN --mount=type=cache,target=/root/.cache/pip pip install -r requirements.txt

FROM base AS api
COPY app ./app
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]

FROM base AS worker
# torch gets its own layer: it is ~2.5 GB and rarely changes, while the other
# worker requirements grow every phase.
RUN --mount=type=cache,target=/root/.cache/pip \
    pip install torch==2.5.1 torchaudio==2.5.1 --index-url https://download.pytorch.org/whl/cu124
COPY requirements-worker.txt .
RUN --mount=type=cache,target=/root/.cache/pip pip install -r requirements-worker.txt
COPY app ./app
# Bake the model weights into the image so the worker works offline.
RUN python -m app.cli download-models
CMD ["celery", "-A", "app.worker.celery_app", "worker", "--pool=solo", "--concurrency=1", "--loglevel=info"]
