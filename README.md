# StemPractice

Play along with any song. Upload a track, and StemPractice splits it into stems
(vocals, drums, bass, guitar, piano, other). In the mixer you can mute, solo or turn down
any of them. Mute your instrument to play along, or solo it to learn the part. A metronome
follows the song's real beat, even when the band speeds up or slows down. Slow the song
down without changing its pitch, loop a hard section, and let the speed trainer bring it
back up to tempo one step at a time.

> Audio always comes from a file you upload (MP3, WAV, FLAC, M4A). A Spotify link only
> adds the title, artist, album art and length. Spotify audio is DRM-protected and is never
> downloaded or processed, and nothing is ever taken from any streaming service.

## Status

| Phase | Feature | State |
|---|---|---|
| 1 | Upload → ffmpeg → Demucs 6-stem separation → synced playback with mixer | **Done** |
| 2 | Beat tracking, metronome locked to the beat, count-in, metronome-only mode | **Done** |
| 3 | Time-stretch speed control, pitch shift, A-B loop, speed trainer, waveform | **Done** |
| 4 | Spotify link metadata (title, artist, album art, length) | **Done** |
| 5 | SAM Audio "any instrument" text-prompt mode | Next |
| 6 | Key/chords, saved practice sessions, polish | |

## Architecture

```
 Browser (React + Vite + TS)                         Backend (Python 3.11)
┌──────────────────────────────┐   HTTP /api   ┌───────────────────────────────┐
│ UploadPanel ── POST /songs ──┼──────────────►│ FastAPI                       │
│ JobProgress ── GET /jobs/:id ┼──── poll ────►│  • validate (ext, ffprobe,    │
│                              │               │    10 min cap, size cap)      │
│ PracticeController + Timeline│◄── stems ─────│  • SHA-256 cache lookup       │
│  ├ StretchPlayer:            │   (Opus)      │  • enqueue job                │
│  │ all stems → ONE stretch   │◄── beats ─────│                               │
│  │ worklet (12 ch, WASM)     │   (JSON)      └──────┬───────────────▲────────┘
│  │ → per-stem gain → master  │                      │ job id        │ progress
│  ├ Metronome: one click per  │               ┌──────▼──────┐  ┌─────┴────────┐
│  │ beat, timed by Timeline   │               │ Redis+Celery│  │ SQLite/      │
│  └ Loop · speed trainer      │               │  or inline  │  │ PostgreSQL   │
│ Waveform · Mixer · Speed     │               │  thread     │  │ songs, stems,│
│ Pitch · Metronome · Count-in │               └──────┬──────┘  │ analyses,jobs│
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

**Why the stems stay in sync at any speed:** all six stems go into *one*
[Signalsmith Stretch](https://signalsmith-audio.co.uk/code/stretch/) node as 12 channels
(6 × stereo). It time-stretches them together in one pass, then a splitter sends each
stem to its own volume control. The stems can't drift apart because a single
processor moves them all. Mixing after the stretch keeps the faders instant. Signalsmith
Stretch was chosen over SoundTouch because it stays clean at 50% speed, where
SoundTouch's method starts to sound phasey and warbly.

**One timeline for everything:** each change (play, seek, speed, pitch, loop, a speed
trainer step) becomes a segment saying "from context time T, song position X plays
at rate R". The segment goes to the stretcher *and* is stored in a `Timeline` that mirrors
the stretcher's own arithmetic, including how it wraps the A-B loop. The playhead,
the metronome and the speed trainer all read that timeline. So clicks stay on the beat
at 60% speed, across loop jumps, and through trainer steps.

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
│   │   ├── api/              songs.py, jobs.py, spotify.py, health.py
│   │   ├── services/
│   │   │   ├── audio_io.py   ffprobe / ffmpeg convert / encode
│   │   │   ├── storage.py    file layout, hashing
│   │   │   ├── spotify.py    Client Credentials flow, track metadata (no audio)
│   │   │   ├── pipeline.py   the jobs: process (full) and analyze (beats only)
│   │   │   ├── separation/   Separator interface, chunking, Demucs
│   │   │   └── analysis/     BeatTracker interface, beat_this, librosa fallback
│   │   └── worker/           runner (celery|inline|eager), celery app, tasks
│   └── tests/
└── frontend/
    └── src/
        ├── api/              typed client
        ├── audio/            StretchPlayer, Timeline, PracticeController, Metronome, trainer,
        │                     beat maths, mixer, peaks (+ tests, incl. the real WASM worklet)
        ├── hooks/            useJob (polling), useStemPlayer, useMetronomeSettings
        └── components/       Player, Transport, Waveform, SpeedPanel, TrainerPanel, Mixer,
                              MetronomePanel, MetronomeOnly, ...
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
| GET | `/api/spotify/track?url=` | 4 | Preview a Spotify track link: title, artists, album, cover, length |
| POST | `/api/songs` + `spotify_url` | 4 | Optional form field on upload. If the link fails, the upload still works and `warnings` explains |
| PUT | `/api/songs/{id}/spotify` | 4 | `{"url": "..."}` links (or replaces) a track's metadata for this song |
| DELETE | `/api/songs/{id}/spotify` | 4 | Remove the link |
| POST | `/api/songs/{id}/separations` | 5 | `{"prompt": "violin"}` → SAM Audio job (target + rest) |
| GET/PUT | `/api/songs/{id}/practice` | 6 | Saved speed, loop points, mixer state |

Errors always look like `{"error": {"code": "...", "message": "..."}}`. Codes:
`unsupported_file`, `file_too_long`, `file_too_large`, `gpu_out_of_memory`,
`model_not_downloaded`, `ffmpeg_missing`, `not_found`, `conflict`, `interrupted`,
`analysis_missing`, `beat_tracking_failed`, `invalid_spotify_link`, `spotify_not_configured`,
`spotify_track_not_found`, `spotify_unavailable`.

## Spotify links (optional)

Paste a Spotify track link next to the upload box, and the song shows Spotify's title,
artist, album art and year. The library uses the cover and title too. Links work in
these forms: `https://open.spotify.com/track/…` (with or without `?si=…`, `intl-xx/`),
`spotify:track:…`, or the bare track id. Album and playlist links get a clear "use the song
link" message. You can also link, change or remove a track later from the song page. If
Spotify's track length differs from your file by more than 5 s, the page says it may be a
different version.

Setup (about 2 minutes):

1. Go to https://developer.spotify.com/dashboard and log in.
2. **Create app**: any name and description, redirect URI `http://127.0.0.1:8000/callback`
   (required by the form, but unused), and tick **Web API**.
3. Open the app's **Settings** and copy the **Client ID** and **Client secret**.
4. Put them in `.env`:
   ```
   SPOTIFY_CLIENT_ID=...
   SPOTIFY_CLIENT_SECRET=...
   ```
5. Restart the backend (`docker compose up -d` recreates the API container with the new
   `.env`). The Spotify box appears once `/api/health` reports `"spotify_configured": true`.

The Client Credentials flow needs no Spotify login from anyone. Requests go from the
backend, so the secret never reaches the browser.

## Practice tools

- **Waveform** with bar lines (numbered) and beat ticks. **Click** to jump,
  **drag** to select a loop, **drag a loop edge** to adjust it. Loop points snap to the
  nearest beat or bar (Snap: Beat / Bar / Off).
- **A-B loop**: the ⟳ Loop button or **L**. "Set A" / "Set B" mark the loop at the playhead
  while listening. Looping is seamless because the stretcher wraps internally.
- **Speed** 25–150% with the pitch unchanged: slider, ±5 buttons, 50/75/100 presets, or
  **↑ / ↓** (Shift for 1%). The panel shows the tempo you're playing at (e.g. ≈ 64 BPM).
- **Pitch** ±12 semitones, for down-tuned guitars or a different key.
- **Speed trainer**: needs a loop. "Start 60%, +5% every 3 loops, stop at 100%" starts
  at 60%, and after every 3 passes the next pass begins exactly at A at the new speed.
  Moving the speed yourself stops the trainer.
- **Space** plays and pauses everywhere except in text fields.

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
npm test                                 # mixer, beats, count-in, timeline, trainer, controller,
                                         # and the real stretch worklet (WASM) run in Node
```

## Performance on the dev laptop (RTX 3050 Laptop, 4 GB)

Measured with htdemucs_6s, `shifts=1`:

- About **11.6× realtime** on the GPU: a 4-minute song separates in ~20 s, a 10-minute song in under a minute.
- **~620 MB peak VRAM** allocated by PyTorch, which leaves plenty of headroom on 4 GB.
- A real 4:33 song: separation and beat tracking took 52 s in total in the Docker GPU
  worker. beat_this found 85.7 BPM in 4/4.
- Time-stretch: all 6 stems at 50% speed use about **24% of one CPU core** (measured by
  running the real WASM worklet in Node). That leaves plenty of room on the browser's
  audio thread.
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
| No sound when opened from another device (e.g. `http://192.168.x.x:8080`) | Browsers only allow the audio engine (AudioWorklet) on `localhost` or HTTPS. Use `http://localhost:…` on the same machine, or put the app behind HTTPS |
| "The audio engine stopped responding" | The stretch worklet stopped producing audio. Reload the page, and if it repeats, share the browser console (F12) output |
| Crackles or dropouts while playing | The stretcher needs CPU on the audio thread. Close heavy tabs and apps; on a laptop, plug in power |
| "Spotify rejected the client id/secret" | Re-copy both values from the dashboard into `.env` (no quotes or spaces), then restart the API |
| No Spotify box next to upload | Keys missing in `.env`, or the API wasn't restarted after adding them |
| Metronome clicks early/late | Use the offset nudge in the metronome panel (output latency differs per device) |
| "beat could not be found" | Songs with no steady beat (ambient, rubato) can fail. The stems still work. Retry from the song page |
| Stems won't load in Safari | Set `STEM_FORMAT=mp3` and re-process (Ogg Opus support varies in Safari) |
| Job stuck after restarting the API | Inline jobs die with the process. They are marked `interrupted` on startup; upload again to retry |

**Browser memory:** the stretcher needs the raw float audio of every stem: about 21 MB
per stem per minute, so ~500 MB for a 4-minute song and ~1.3 GB for 10 minutes. The audio
is handed to the worklet in 30-second chunks and then released on the page. Loading
briefly needs about twice that. This is the main reason for the 10-minute cap.

## Notes

- `torch` is pinned to 2.5.1. Demucs 4.0.1 checkpoints fail to load under the stricter
  `torch.load` defaults that arrived in torch 2.6.
- signalsmith-stretch 1.3.2 has two traps, both verified in real Chrome, and each one makes
  playback silently fail: the node must be created with `numberOfInputs: 1`, and all audio
  must be added with a single `addBuffers()` call (it can't read across several buffers).
  `src/audio/stretchSetup.ts` owns both rules, and tests guard them. A watchdog pauses
  playback with a clear message if the worklet ever stops reporting progress.
- `src/audio/stretch.test.ts` runs the real Signalsmith Stretch worklet in Node. It checks
  that 12 channels stay sample-locked, and that clicks land within 6 ms of where the
  Timeline predicts at half speed, across loop wraps, and after a speed change. These
  tests guard the "metronome on the beat at any speed" promise.
- Beat tracking uses beat_this (CPJKU) rather than madmom. madmom's last release (2018)
  does not build on Python 3.11, and beat_this is more accurate.
- Tables are created at startup with `create_all`. Add Alembic migrations once the
  schema starts changing in later phases.
