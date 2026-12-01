"""Small admin commands.

    python -m app.cli check            # show ffmpeg / CUDA status
    python -m app.cli download-models  # fetch model weights while online
"""

import sys

from app.config import get_settings
from app.services.audio_io import ffmpeg_available


def check() -> int:
    settings = get_settings()
    print(f"ffmpeg + ffprobe found: {ffmpeg_available()}")
    try:
        import torch
    except ImportError:
        print("torch: not installed (pip install -r requirements-worker.txt)")
        return 1
    print(f"torch {torch.__version__}, CUDA build {torch.version.cuda}")
    if torch.cuda.is_available():
        props = torch.cuda.get_device_properties(0)
        print(f"GPU: {props.name}, {props.total_memory // (1024 * 1024)} MB VRAM")
    else:
        print("GPU: CUDA not available, separation will run on the CPU")
    print(f"DEVICE setting: {settings.device}")
    return 0


def download_models() -> int:
    from app.services.analysis.beat_this_tracker import load_beat_this
    from app.services.separation.demucs_separator import load_demucs_model

    settings = get_settings()
    print(f"Downloading / loading Demucs model '{settings.demucs_model}' ...")
    model = load_demucs_model(settings.demucs_model)
    print(f"OK. Stems: {', '.join(model.sources)}")

    print(f"Downloading / loading beat_this checkpoint '{settings.beat_this_checkpoint}' ...")
    load_beat_this(settings.beat_this_checkpoint, "cpu")
    print("OK.")
    return 0


def main() -> int:
    commands = {"check": check, "download-models": download_models}
    if len(sys.argv) != 2 or sys.argv[1] not in commands:
        print(f"Usage: python -m app.cli [{' | '.join(commands)}]")
        return 2
    return commands[sys.argv[1]]()


if __name__ == "__main__":
    raise SystemExit(main())
