"""FastAPI entry point: uvicorn app.main:app --reload"""

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from app.api import health, jobs, songs, spotify
from app.config import PROJECT_DIR, get_settings
from app.db import init_db
from app.errors import AppError
from app.worker import runner

log = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    settings.songs_dir.mkdir(parents=True, exist_ok=True)
    settings.tmp_dir.mkdir(parents=True, exist_ok=True)
    init_db(settings.resolved_database_url)
    interrupted = runner.fail_interrupted_jobs()
    if interrupted:
        log.warning("Marked %d interrupted job(s) as failed", interrupted)
    yield
    runner.shutdown()


def create_app() -> FastAPI:
    settings = get_settings()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

    app = FastAPI(title="StemPractice", version="0.1.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(AppError)
    async def app_error_handler(_request: Request, exc: AppError) -> JSONResponse:
        body = {"error": {"code": exc.code, "message": exc.message}}
        return JSONResponse(status_code=exc.http_status, content=body)

    app.include_router(health.router)
    app.include_router(songs.router)
    app.include_router(jobs.router)
    app.include_router(spotify.router)

    # Serve a production frontend build if there is one, so one process can run everything.
    dist = PROJECT_DIR / "frontend" / "dist"
    if dist.is_dir():
        app.mount("/", StaticFiles(directory=dist, html=True), name="frontend")

    return app


app = create_app()
