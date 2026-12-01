"""Spotify metadata: link parsing, the Client Credentials client (mocked HTTP) and the API."""

import base64

import httpx
import pytest

from app.errors import (
    InvalidSpotifyLinkError,
    SpotifyNotConfiguredError,
    SpotifyTrackNotFoundError,
    SpotifyUnavailableError,
)
from app.services import spotify
from app.services.spotify import SpotifyClient, parse_track_id
from tests.conftest import requires_ffmpeg

TRACK_ID = "5FVd6KXrgO9B3JPmC8OPst"

TRACK_JSON = {
    "id": TRACK_ID,
    "name": "Do I Wanna Know?",
    "duration_ms": 272394,
    "artists": [{"name": "Arctic Monkeys"}],
    "album": {
        "name": "AM",
        "release_date": "2013-09-09",
        "images": [
            {"url": "https://i.scdn.co/image/small", "width": 64},
            {"url": "https://i.scdn.co/image/large", "width": 640},
            {"url": "https://i.scdn.co/image/medium", "width": 300},
        ],
    },
    "external_urls": {"spotify": f"https://open.spotify.com/track/{TRACK_ID}"},
}


class FakeSpotify:
    """Plays the Spotify token and tracks endpoints."""

    def __init__(self):
        self.token_calls = 0
        self.track_calls = 0
        self.track_status = 200
        self.expire_first_token = False
        self.seen_auth: list[str] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        if request.url.host == "accounts.spotify.com":
            self.token_calls += 1
            self.seen_auth.append(request.headers["Authorization"])
            assert b"grant_type=client_credentials" in request.content
            return httpx.Response(200, json={"access_token": f"token-{self.token_calls}", "expires_in": 3600})
        self.track_calls += 1
        if self.expire_first_token and request.headers["Authorization"] == "Bearer token-1":
            return httpx.Response(401, json={"error": {"status": 401}})
        if self.track_status != 200:
            return httpx.Response(self.track_status, headers={"Retry-After": "7"}, json={"error": {}})
        assert request.url.path == f"/v1/tracks/{TRACK_ID}"
        return httpx.Response(200, json=TRACK_JSON)

    def client(self, client_id="id", secret="secret") -> SpotifyClient:
        return SpotifyClient(client_id, secret, transport=httpx.MockTransport(self.handler))


# --- link parsing -----------------------------------------------------------------


@pytest.mark.parametrize(
    "link",
    [
        f"https://open.spotify.com/track/{TRACK_ID}",
        f"https://open.spotify.com/track/{TRACK_ID}?si=abc123def",
        f"https://open.spotify.com/intl-de/track/{TRACK_ID}",
        f"https://open.spotify.com/embed/track/{TRACK_ID}",
        f"open.spotify.com/track/{TRACK_ID}",
        f"spotify:track:{TRACK_ID}",
        f"  {TRACK_ID}  ",
    ],
)
def test_parses_track_links(link):
    assert parse_track_id(link) == TRACK_ID


def test_rejects_playlist_links_with_a_helpful_message():
    with pytest.raises(InvalidSpotifyLinkError) as info:
        parse_track_id(f"https://open.spotify.com/playlist/{TRACK_ID}")
    assert "playlist" in info.value.message
    assert "Copy song link" in info.value.message


@pytest.mark.parametrize("link", ["", "hello", "https://youtube.com/watch?v=abc", "spotify:track:short"])
def test_rejects_non_track_input(link):
    with pytest.raises(InvalidSpotifyLinkError):
        parse_track_id(link)


# --- client -------------------------------------------------------------------------


def test_fetches_metadata_with_client_credentials():
    fake = FakeSpotify()
    meta = fake.client().get_track(TRACK_ID)

    assert meta.title == "Do I Wanna Know?"
    assert meta.artists == "Arctic Monkeys"
    assert meta.album == "AM"
    assert meta.image_url == "https://i.scdn.co/image/large"
    assert meta.duration_ms == 272394
    assert meta.release_year == 2013
    expected = base64.b64encode(b"id:secret").decode()
    assert fake.seen_auth == [f"Basic {expected}"]


def test_token_is_reused_until_it_expires():
    fake = FakeSpotify()
    client = fake.client()
    client.get_track(TRACK_ID)
    client.get_track(TRACK_ID)
    assert fake.token_calls == 1
    assert fake.track_calls == 2


def test_refreshes_token_after_401():
    fake = FakeSpotify()
    fake.expire_first_token = True
    meta = fake.client().get_track(TRACK_ID)
    assert meta.title == "Do I Wanna Know?"
    assert fake.token_calls == 2


def test_unknown_track():
    fake = FakeSpotify()
    fake.track_status = 404
    with pytest.raises(SpotifyTrackNotFoundError):
        fake.client().get_track(TRACK_ID)


def test_rate_limit_says_when_to_retry():
    fake = FakeSpotify()
    fake.track_status = 429
    with pytest.raises(SpotifyUnavailableError) as info:
        fake.client().get_track(TRACK_ID)
    assert "7 seconds" in info.value.message


def test_missing_keys_give_setup_instructions():
    with pytest.raises(SpotifyNotConfiguredError) as info:
        FakeSpotify().client(client_id="", secret="").get_track(TRACK_ID)
    assert "SPOTIFY_CLIENT_ID" in info.value.message


def test_wrong_keys_are_reported_as_config_problem():
    def handler(request):
        return httpx.Response(400, json={"error": "invalid_client"})

    client = SpotifyClient("bad", "keys", transport=httpx.MockTransport(handler))
    with pytest.raises(SpotifyNotConfiguredError) as info:
        client.get_track(TRACK_ID)
    assert "rejected" in info.value.message


def test_network_error_is_reported_clearly():
    def handler(request):
        raise httpx.ConnectError("offline")

    client = SpotifyClient("id", "secret", transport=httpx.MockTransport(handler))
    with pytest.raises(SpotifyUnavailableError) as info:
        client.get_track(TRACK_ID)
    assert "internet" in info.value.message


# --- API ----------------------------------------------------------------------------


@pytest.fixture
def fake_spotify():
    fake = FakeSpotify()
    spotify.set_spotify_client(fake.client())
    yield fake
    spotify.set_spotify_client(None)


def upload(client, path, spotify_url=None):
    data = {"spotify_url": spotify_url} if spotify_url is not None else {}
    with open(path, "rb") as fh:
        return client.post("/api/songs", files={"file": (path.name, fh, "audio/wav")}, data=data)


def test_preview_endpoint(client, fake_spotify):
    response = client.get("/api/spotify/track", params={"url": f"https://open.spotify.com/track/{TRACK_ID}?si=x"})
    assert response.status_code == 200
    body = response.json()
    assert body["title"] == "Do I Wanna Know?"
    assert body["image_url"].endswith("/large")


def test_preview_rejects_bad_link(client, fake_spotify):
    response = client.get("/api/spotify/track", params={"url": "https://open.spotify.com/album/" + TRACK_ID})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_spotify_link"


def test_preview_without_keys(client):
    spotify.set_spotify_client(SpotifyClient("", ""))
    try:
        response = client.get("/api/spotify/track", params={"url": TRACK_ID})
    finally:
        spotify.set_spotify_client(None)
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "spotify_not_configured"


@requires_ffmpeg
def test_upload_with_spotify_link_shows_its_metadata(client, fake_spotify, tone_wav):
    body = upload(client, tone_wav, f"spotify:track:{TRACK_ID}").json()
    assert body["warnings"] == []
    assert body["song"]["spotify"]["title"] == "Do I Wanna Know?"
    # The file's own title is kept; the UI shows Spotify's when it is there.
    assert body["song"]["title"] == "tone"

    listed = client.get("/api/songs").json()
    assert listed[0]["spotify"]["artists"] == "Arctic Monkeys"


@requires_ffmpeg
def test_bad_spotify_link_never_blocks_the_upload(client, fake_spotify, tone_wav):
    response = upload(client, tone_wav, "https://open.spotify.com/playlist/" + TRACK_ID)
    assert response.status_code == 202
    body = response.json()
    assert body["song"]["status"] == "ready"
    assert body["song"]["spotify"] is None
    assert "Spotify link not added" in body["warnings"][0]


@requires_ffmpeg
def test_link_and_unlink_existing_song(client, fake_spotify, tone_wav):
    song_id = upload(client, tone_wav).json()["song"]["id"]

    linked = client.put(f"/api/songs/{song_id}/spotify", json={"url": f"https://open.spotify.com/track/{TRACK_ID}"})
    assert linked.status_code == 200
    assert linked.json()["spotify"]["album"] == "AM"

    assert client.delete(f"/api/songs/{song_id}/spotify").status_code == 204
    assert client.get(f"/api/songs/{song_id}").json()["spotify"] is None


@requires_ffmpeg
def test_cached_reupload_can_add_a_link(client, fake_spotify, tone_wav):
    upload(client, tone_wav)
    again = upload(client, tone_wav, TRACK_ID).json()
    assert again["cached"] is True
    assert again["song"]["spotify"]["spotify_id"] == TRACK_ID


def test_link_unknown_song_is_404(client, fake_spotify):
    response = client.put("/api/songs/nope/spotify", json={"url": TRACK_ID})
    assert response.status_code == 404


def test_health_reports_spotify_setup(client, settings):
    # Explicit, so the test passes whether or not the developer's .env has real keys.
    settings.spotify_client_id = ""
    settings.spotify_client_secret = ""
    assert client.get("/api/health").json()["spotify_configured"] is False
    settings.spotify_client_id = "id"
    settings.spotify_client_secret = "secret"
    assert client.get("/api/health").json()["spotify_configured"] is True
