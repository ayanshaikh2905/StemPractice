import os

from app.errors import GpuOutOfMemoryError
from tests.conftest import requires_ffmpeg, write_tone


def upload(client, path, filename=None):
    with open(path, "rb") as fh:
        files = {"file": (filename or path.name, fh, "application/octet-stream")}
        return client.post("/api/songs", files=files)


def test_health(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["job_backend"] == "eager"


@requires_ffmpeg
def test_upload_processes_song_and_serves_stems(client, tone_wav):
    response = upload(client, tone_wav, "My Song.wav")
    assert response.status_code == 202
    body = response.json()
    assert body["cached"] is False

    job = client.get(f"/api/jobs/{body['job']['id']}").json()
    assert job["status"] == "succeeded"
    assert job["step"] == "done"
    assert job["progress"] == 1.0

    song = client.get(f"/api/songs/{body['song']['id']}").json()
    assert song["status"] == "ready"
    assert song["title"] == "My Song"
    assert abs(song["duration_sec"] - 3.0) < 0.05
    # Stems come back in mixer order (vocals before guitar), not dict order.
    assert [stem["name"] for stem in song["stems"]] == ["vocals", "guitar"]

    stem_response = client.get(song["stems"][0]["url"])
    assert stem_response.status_code == 200
    assert stem_response.headers["content-type"].startswith("audio/ogg")
    assert len(stem_response.content) > 1000


@requires_ffmpeg
def test_same_file_is_not_processed_twice(client, tone_wav, fake_separator):
    first = upload(client, tone_wav).json()
    second = upload(client, tone_wav, "renamed copy.wav")

    assert second.status_code == 200
    body = second.json()
    assert body["cached"] is True
    assert body["job"] is None
    assert body["song"]["id"] == first["song"]["id"]
    assert fake_separator.calls == 1


@requires_ffmpeg
def test_failed_job_reports_clear_error_and_can_retry(client, tone_wav, fake_separator):
    fake_separator.error = GpuOutOfMemoryError("The GPU ran out of memory while separating.")
    first = upload(client, tone_wav).json()
    job = client.get(f"/api/jobs/{first['job']['id']}").json()
    assert job["status"] == "failed"
    assert job["error_code"] == "gpu_out_of_memory"
    assert "out of memory" in job["error_message"]
    assert client.get(f"/api/songs/{first['song']['id']}").json()["status"] == "failed"

    # Uploading the same file again retries instead of returning the failed result.
    fake_separator.error = None
    retry = upload(client, tone_wav).json()
    assert retry["song"]["id"] == first["song"]["id"]
    assert retry["job"]["id"] != first["job"]["id"]
    assert retry["job"]["status"] == "succeeded"
    assert retry["song"]["status"] == "ready"


@requires_ffmpeg
def test_retry_of_failed_song_is_validated_again(client, settings, tone_wav, fake_separator):
    fake_separator.error = GpuOutOfMemoryError("The GPU ran out of memory while separating.")
    upload(client, tone_wav)

    # The limit changed since the first attempt; the retry must not skip the checks.
    settings.max_duration_sec = 1.0
    fake_separator.error = None
    retry = upload(client, tone_wav)
    assert retry.status_code == 413
    assert fake_separator.calls == 1


def test_rejects_unsupported_extension(client, tmp_path):
    path = tmp_path / "notes.txt"
    path.write_text("not audio")
    response = upload(client, path)
    assert response.status_code == 415
    assert response.json()["error"]["code"] == "unsupported_file"


@requires_ffmpeg
def test_rejects_corrupt_audio(client, tmp_path):
    path = tmp_path / "broken.mp3"
    path.write_bytes(os.urandom(4096))
    response = upload(client, path)
    assert response.status_code == 415
    assert response.json()["error"]["code"] == "unsupported_file"


@requires_ffmpeg
def test_rejects_junk_with_audio_extension(client, tmp_path):
    # ffprobe "finds" a FLAC stream here purely from the extension.
    path = tmp_path / "junk.flac"
    path.write_bytes(b"garbage")
    response = upload(client, path)
    assert response.status_code == 415
    assert client.get("/api/songs").json() == []


@requires_ffmpeg
def test_rejects_song_longer_than_cap(client, settings, tmp_path):
    settings.max_duration_sec = 2.0
    path = write_tone(tmp_path / "long.wav", seconds=4.0)
    response = upload(client, path)
    assert response.status_code == 413
    error = response.json()["error"]
    assert error["code"] == "file_too_long"
    assert "0:04" in error["message"]


def test_rejects_file_over_size_limit(client, settings, tone_wav):
    settings.max_upload_mb = 0
    response = upload(client, tone_wav)
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "file_too_large"


@requires_ffmpeg
def test_list_and_delete_song(client, tone_wav, settings):
    song_id = upload(client, tone_wav).json()["song"]["id"]
    listed = client.get("/api/songs").json()
    assert [song["id"] for song in listed] == [song_id]

    assert client.delete(f"/api/songs/{song_id}").status_code == 204
    assert client.get(f"/api/songs/{song_id}").status_code == 404
    assert not (settings.songs_dir / song_id).exists()


def test_unknown_ids_return_404(client):
    assert client.get("/api/songs/nope").json()["error"]["code"] == "not_found"
    assert client.get("/api/jobs/nope").status_code == 404
    assert client.get("/api/songs/nope/stems/fake/guitar").status_code == 404


# --- Phase 2: beat analysis -------------------------------------------------


@requires_ffmpeg
def test_upload_also_analyzes_beats(client, tone_wav):
    song_id = upload(client, tone_wav).json()["song"]["id"]

    song = client.get(f"/api/songs/{song_id}").json()
    assert song["analysis"] == {"tracker": "fake", "bpm": 120.0, "time_signature": 4}

    analysis = client.get(f"/api/songs/{song_id}/analysis").json()
    assert analysis["beats"][:3] == [0.25, 0.75, 1.25]
    assert analysis["downbeats"][:2] == [0.25, 2.25]


@requires_ffmpeg
def test_failed_beat_tracking_still_delivers_stems(client, tone_wav, fake_tracker):
    from app.errors import BeatTrackingError

    fake_tracker.error = BeatTrackingError("no beat")
    body = upload(client, tone_wav).json()

    job = client.get(f"/api/jobs/{body['job']['id']}").json()
    assert job["status"] == "succeeded"
    assert "beat could not be found" in job["message"]
    song = client.get(f"/api/songs/{body['song']['id']}").json()
    assert song["status"] == "ready"
    assert song["analysis"] is None

    missing = client.get(f"/api/songs/{body['song']['id']}/analysis")
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "analysis_missing"


@requires_ffmpeg
def test_analyze_existing_song_on_request(client, tone_wav, fake_tracker):
    fake_tracker.error = RuntimeError("first run fails")
    song_id = upload(client, tone_wav).json()["song"]["id"]
    assert client.get(f"/api/songs/{song_id}").json()["analysis"] is None

    fake_tracker.error = None
    response = client.post(f"/api/songs/{song_id}/analysis")
    assert response.status_code == 202
    job = response.json()
    assert job["kind"] == "analyze"
    assert job["status"] == "succeeded"
    assert client.get(f"/api/songs/{song_id}/analysis").status_code == 200


@requires_ffmpeg
def test_failed_reanalysis_keeps_song_ready(client, tone_wav, fake_tracker):
    from app.services.analysis import set_trackers

    song_id = upload(client, tone_wav).json()["song"]["id"]
    fake_tracker.error = RuntimeError("tracker broke")
    set_trackers([fake_tracker])

    job = client.post(f"/api/songs/{song_id}/analysis").json()
    assert job["status"] == "failed"
    assert job["error_code"] == "beat_tracking_failed"
    song = client.get(f"/api/songs/{song_id}").json()
    assert song["status"] == "ready"
    # The earlier good analysis is kept.
    assert song["analysis"]["tracker"] == "fake"


def test_analysis_of_unknown_song_is_404(client):
    assert client.get("/api/songs/nope/analysis").status_code == 404
    assert client.post("/api/songs/nope/analysis").status_code == 404
