"""Domain errors with stable codes and user-facing messages.

The API turns these into `{"error": {"code", "message"}}` responses. The worker stores
the same code and message on a failed job so the frontend can show them.
"""


class AppError(Exception):
    code = "internal_error"
    http_status = 500

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


class UnsupportedFileError(AppError):
    code = "unsupported_file"
    http_status = 415


class FileTooLongError(AppError):
    code = "file_too_long"
    http_status = 413


class FileTooLargeError(AppError):
    code = "file_too_large"
    http_status = 413


class NotFoundError(AppError):
    code = "not_found"
    http_status = 404


class ConflictError(AppError):
    code = "conflict"
    http_status = 409


class FfmpegMissingError(AppError):
    code = "ffmpeg_missing"
    http_status = 503


class GpuOutOfMemoryError(AppError):
    code = "gpu_out_of_memory"
    http_status = 507


class ModelNotAvailableError(AppError):
    code = "model_not_downloaded"
    http_status = 503


class AnalysisMissingError(AppError):
    code = "analysis_missing"
    http_status = 404


class BeatTrackingError(AppError):
    code = "beat_tracking_failed"
    http_status = 500


class InvalidSpotifyLinkError(AppError):
    code = "invalid_spotify_link"
    http_status = 422


class SpotifyNotConfiguredError(AppError):
    code = "spotify_not_configured"
    http_status = 503


class SpotifyTrackNotFoundError(AppError):
    code = "spotify_track_not_found"
    http_status = 404


class SpotifyUnavailableError(AppError):
    code = "spotify_unavailable"
    http_status = 502


class UnsupportedTargetError(AppError):
    code = "unsupported_target"
    http_status = 422
