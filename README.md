# StemPractice

Play along with any song. Upload a track, and StemPractice splits it into stems
(vocals, drums, bass, guitar, piano, other). In the mixer you can mute, solo or turn down
any of them. Mute your instrument to play along, or solo it to learn the part. A metronome
follows the song's real beat, even when the band speeds up or slows down.

> Audio always comes from a file you upload (MP3, WAV, FLAC, M4A). Spotify links are
> used for metadata only (phase 4). Nothing is ever downloaded from a streaming service.

## Status

| Phase | Feature | State |
|---|---|---|
| 1 | Upload → ffmpeg → Demucs 6-stem separation → synced playback with mixer | **Done** |
| 2 | Beat tracking, metronome locked to the beat, count-in, metronome-only mode | **Done** |
| 3 | Time-stretch speed control, A-B loop, speed trainer, waveform | Next |
| 4 | Spotify link metadata | |
| 5 | SAM Audio "any instrument" text-prompt mode | |
| 6 | Key/chords, saved practice sessions, polish | |

## Architecture

```
 Browser (React + Vite + TS)                         Backend (Python 3.11)
┌──────────────────────────────┐   HTTP /api   ┌───────────────────────────────┐
│ UploadPanel ── POST /songs ──┼──────────────►│ FastAPI                       │
│ JobProgress ── GET /jobs/:id ┼──── poll ────►│  • validate (ext, ffprobe,    │
│                              │               │    10 min cap, size cap)      │
│ PracticeController           │◄── stems ─────│  • SHA-256 cache lookup       │
│  ├ StemPlayer: one Buffer-   │   (Opus)      │  • enqueue job                │
│  │ Source per stem, all      │◄── beats ─────│                               │
│  │ started at the same time  │   (JSON)      └──────┬───────────────▲────────┘
│  │ → GainNode per stem       │                      │ job id        │ progress
│  │ → master → speakers       │               ┌──────▼──────┐  ┌─────┴────────┐
│  └ Metronome: clicks on the  │               │ Redis+Celery│  │ SQLite/      │
│    same AudioContext clock,  │               │  or inline  │  │ PostgreSQL   │
│    one per detected beat     │               │  thread     │  │ songs, stems,│
│ Mixer · Metronome · Count-in │               └──────┬──────┘  │ analyses,jobs│
└──────────────────────────────┘                      │         └─────▲────────┘
                                      ┌───────────────▼───────────────┴───────┐
                                      │ Pipeline (worker)                     │
                                      │ 1. ffmpeg → 44.1 kHz stereo WAV       │
                                      │ 2. Separator.separate()  [GPU/CPU]    │
                                      │    DemucsSeparator (htdemucs_6s),     │
                                      │    40 s chunks with 4 s crossfade     │
                                      │ 3. ffmpeg → Opus stems on disk        │
                                      │ 4. BeatTracker: beat_this [GPU/CPU],  │
                                      │    librosa fallback → beats, bars,    │
                                      │    BPM, time signature                │
                                      └───────────────────────────────────────┘
```

**Why the stems stay in sync:** every stem is decoded to an `AudioBuffer`, and all the
`AudioBufferSourceNode`s are started with the same `when` on the AudioContext clock. They
are sample-locked and cannot drift. Phase 3 swaps the sources for one time-stretch
worklet that mixes the stems before stretching, so they stay in sync at any speed.

**Why the metronome stays on the beat:** it never counts at a fixed BPM. Beat tracking
stores every beat and downbeat time, and the metronome schedules one click per detected
beat. A small timer wakes up every 25 ms, but each click is scheduled on the
AudioContext clock, and that clock also starts the stems. Clicks and music run on the
same sample clock, so they can't drift apart. When the band speeds up, the clicks do too.

The **count-in** is computed backwards from the next real beat, using the local tempo
there. The song is delayed by just enough that it comes in exactly on time.

**Why separation is chunked:** Demucs already runs in ~8 s segments internally, which keeps
VRAM low. On top of that, the pipeline feeds it 40 s chunks with a 4 s crossfade. This
gives real progress updates and keeps RAM bounded for 10-minute songs.

## Folder structure

```
StemPractice/
├── docker-compose.yml        postgres, redis, api, worker (GPU), frontend (nginx)
├── .env.example              copy to .env
├── backend/
│   ├── Dockerfile            targets: api (no torch), worker (torch + demucs)
│   ├── requirements.txt      API
│   ├── requirements-worker.txt  + torch (CUDA 12.4) + demucs
│   ├── requirements-dev.txt  + pytest
│   ├── app/
│   │   ├── main.py           FastAPI app, error handler, serves frontend/dist if built
│   │   ├── config.py         settings from env / .env
│   │   ├── db.py, models.py  SQLAlchemy: Song, Stem, Job
│   │   ├── schemas.py        API response models
│   │   ├── errors.py         error codes + user-facing messages
│   │   ├── cli.py            `check`, `download-models`
│   │   ├── api/              songs.py, jobs.py, health.py
│   │   ├── services/
│   │   │   ├── audio_io.py   ffprobe / ffmpeg convert / encode
│   │   │   ├── storage.py    file layout, hashing
│   │   │   ├── pipeline.py   the jobs: process (full) and analyze (beats only)
│   │   │   ├── separation/   Separator interface, chunking, Demucs
│   │   │   └── analysis/     BeatTracker interface, beat_this, librosa fallback
│   │   └── worker/           runner (celery|inline|eager), celery app, tasks
│   └── tests/
└── frontend/
    └── src/
        ├── api/              typed client
        ├── audio/            StemPlayer, Metronome, PracticeController, beat maths, mixer (+ tests)
        ├── hooks/            useJob (polling), useStemPlayer, useMetronomeSettings
        └── components/       Player, Transport, Mixer, MetronomePanel, MetronomeOnly, ...
```

## API

| Method | Path | Phase | Purpose |
|---|---|---|---|
| GET | `/api/health` | 1 | ffmpeg found, job backend, GPU name + VRAM |
| POST | `/api/songs` | 1 | Upload (multipart `file`). `202` + job, or `200` + `cached: true` if this exact file was done before |
| GET | `/api/songs` | 1 | Library list |
| GET | `/api/songs/{id}` | 1 | Song with stems and latest job |
| DELETE | `/api/songs/{id}` | 1 | Delete song and files (`409` while processing) |
| GET | `/api/songs/{id}/stems/{separator}/{name}` | 1 | Stem audio file (supports range requests) |
| GET | `/api/jobs/{id}` | 1 | `status`, `step` (converting / separating / analyzing / done), `progress` 0–1, `error_code`, `error_message` |
| GET | `/api/songs/{id}/analysis` | 2 | BPM, time signature, every beat and downbeat time (`404 analysis_missing` if none) |
| POST | `/api/songs/{id}/analysis` | 2 | (Re)run beat tracking only, e.g. for songs uploaded before Phase 2 |
| GET | `/api/spotify/track?url=` | 4 | Preview metadata for a Spotify link |
| PUT | `/api/songs/{id}/spotify` | 4 | Attach Spotify metadata to a song |
| POST | `/api/songs/{id}/separations` | 5 | `{"prompt": "violin"}` → SAM Audio job (target + rest) |
| GET/PUT | `/api/songs/{id}/practice` | 6 | Saved speed, loop points, mixer state |

Errors always look like `{"error": {"code": "...", "message": "..."}}`. Codes:
`unsupported_file`, `file_too_long`, `file_too_large`, `gpu_out_of_memory`,
`model_not_downloaded`, `ffmpeg_missing`, `not_found`, `conflict`, `interrupted`,
`analysis_missing`, `beat_tracking_failed`.

## Using the metronome

- **Metronome panel** (under the mixer): on/off, volume, sound (click, woodblock, beep)
  and an **offset nudge** in ms. Bluetooth headphones and some sound cards add delay, so
  if the clicks sound early or late, nudge until they sit on the beat. The setting is
  remembered in this browser.
- **Count-in**: off, 1 bar or 2 bars before playback starts. It plays even with the
  metronome off.
- The bar/beat readout under the transport shows where you are (`Bar 12 ● ● ○ ○`).
- **Metronome only** (sidebar link): manual BPM, beats per bar, tap tempo. Opening it
  from a song fills in that song's tempo.

## Windows setup (local dev)

### 1. Prerequisites

- **Python 3.11**: `py -3.11 --version` should work. If not, install it from python.org.
- **Node.js 20+**: `node --version`
- **NVIDIA driver**: a recent Game Ready or Studio driver. Check with `nvidia-smi`.
  You do **not** need the CUDA Toolkit. The PyTorch wheels ship their own CUDA 12.4 runtime.
- **ffmpeg** (includes ffprobe), installed with one of:
  - `winget install Gyan.FFmpeg` (winget comes with "App Installer" from the Microsoft Store)
  - `choco install ffmpeg`
  - Manual: download `ffmpeg-release-essentials.zip` from https://www.gyan.dev/ffmpeg/builds/,
    extract it to `C:\ffmpeg`, and add `C:\ffmpeg\bin` to your user `PATH`.

  Open a new terminal and check `ffmpeg -version` and `ffprobe -version`. If you'd rather
  not touch PATH, set `FFMPEG_BIN` and `FFPROBE_BIN` in `.env` to the full `.exe` paths.

### 2. Backend

```powershell
copy .env.example .env
cd backend
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements-worker.txt -r requirements-dev.txt   # ~2.5 GB, includes CUDA torch
python -m app.cli check             # should list your GPU and "ffmpeg + ffprobe found: True"
python -m app.cli download-models   # fetches Demucs (~52 MB) and beat_this weights once
uvicorn app.main:app --reload --port 8000
```

With the default `JOB_BACKEND=inline`, jobs run in a background thread of the API.
No Redis is needed.

### 3. Frontend

```powershell
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. Vite forwards `/api` to the backend on port 8000.

To skip the Vite server, run `npm run build`. FastAPI then serves the built app at
http://localhost:8000.

### 4. Optional: Celery + Redis instead of inline jobs

```powershell
docker compose up -d redis
# in .env: JOB_BACKEND=celery
cd backend
.\.venv\Scripts\Activate.ps1
celery -A app.worker.celery_app worker --pool=solo --concurrency=1 --loglevel=info
```

`--pool=solo` is required on Windows. It also guarantees one GPU job at a time.

## Docker Compose

```powershell
docker compose up --build
```

Then open http://localhost:8080. The worker requests the GPU, which needs Docker Desktop
with the WSL2 backend and a recent NVIDIA driver. To run on the CPU instead, delete the
`deploy:` block under `worker`. The worker image downloads the Demucs weights at build
time, so it works offline afterwards.

## Tests

```powershell
cd backend
pytest                                   # fast; uses a fake separator, needs ffmpeg
$env:RUN_MODEL_TESTS=1; pytest           # also runs real htdemucs_6s and beat_this

cd ..\frontend
npm test                                 # mixer, beat grid, count-in maths
```

## Performance on the dev laptop (RTX 3050 Laptop, 4 GB)

Measured with htdemucs_6s, `shifts=1`:

- About **11.6× realtime** on the GPU: a 4-minute song separates in ~20 s, a 10-minute song in under a minute.
- **~620 MB peak VRAM** allocated by PyTorch, which leaves plenty of headroom on 4 GB.
- Beat tracking with beat_this: ~160 MB VRAM, a few seconds per song. On a synthetic
  groove that speeds up from 96 to 112 BPM, it found 98.5% of beats within 70 ms and every
  downbeat. librosa locked onto double time on the same groove, which is why it is only
  the fallback.
- If the GPU still runs out of memory (another app holding VRAM), the job finishes the
  rest of the song on the CPU and tells you so (`CPU_FALLBACK_ON_OOM=true`). Set it to `false`
  to fail with a clear error instead. Lowering `DEMUCS_SEGMENT_SEC=4` reduces VRAM further.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `ffmpeg_missing` | Install ffmpeg (see above) or set `FFMPEG_BIN` / `FFPROBE_BIN` in `.env` |
| `model_not_downloaded` | Run `python -m app.cli download-models` while online |
| `gpu_out_of_memory` | Close other GPU apps, set `DEMUCS_SEGMENT_SEC=4`, or `DEVICE=cpu` |
| `/api/health` shows `"cuda": false` | CPU-only torch got installed: `pip install --force-reinstall torch==2.5.1 torchaudio==2.5.1 --index-url https://download.pytorch.org/whl/cu124` |
| Metronome clicks early/late | Use the offset nudge in the metronome panel (output latency differs per device) |
| "beat could not be found" | Songs with no steady beat (ambient, rubato) can fail. The stems still work. Retry from the song page |
| Stems won't load in Safari | Set `STEM_FORMAT=mp3` and re-process (Ogg Opus support varies in Safari) |
| Job stuck after restarting the API | Inline jobs die with the process. They are marked `interrupted` on startup; upload again to retry |

**Browser memory:** stems are decoded to raw float audio so they can play sample-locked.
That costs about 21 MB per stem per minute. A 4-minute song is ~500 MB for six stems, and a
10-minute song ~1.3 GB. Chrome and Firefox handle this, but it is the main reason for
the 10-minute cap.

## Notes

- `torch` is pinned to 2.5.1. Demucs 4.0.1 checkpoints fail to load under the stricter
  `torch.load` defaults that arrived in torch 2.6.
- Beat tracking uses beat_this (CPJKU) rather than madmom. madmom's last release (2018)
  does not build on Python 3.11, and beat_this is more accurate.
- Tables are created at startup with `create_all`. Add Alembic migrations once the
  schema starts changing in later phases.
