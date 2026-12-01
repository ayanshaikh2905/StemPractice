"""Spotify Web API: track METADATA only (title, artist, album art, duration).

Spotify audio is DRM-protected and is never downloaded or processed here; the audio
always comes from the file the user uploads. Uses the Client Credentials flow, which
needs no user login: just the app's client id and secret from .env.
"""

import base64
import logging
import re
import threading
import time
from dataclasses import dataclass

import httpx

from app.config import get_settings
from app.errors import (
    InvalidSpotifyLinkError,
    SpotifyNotConfiguredError,
    SpotifyTrackNotFoundError,
    SpotifyUnavailableError,
)

log = logging.getLogger(__name__)

TOKEN_URL = "https://accounts.spotify.com/api/token"
API_URL = "https://api.spotify.com/v1"
# Refresh the token a bit before Spotify says it expires.
TOKEN_SAFETY_SEC = 60
TIMEOUT_SEC = 10.0

# Spotify ids are 22 base-62 characters.
_ID = r"[A-Za-z0-9]{22}"
_URL_RE = re.compile(rf"open\.spotify\.com/(?:intl-[a-z-]+/)?(?:embed/)?(track|album|playlist|artist|episode|show)/({_ID})")
_URI_RE = re.compile(rf"^spotify:(track|album|playlist|artist|episode|show):({_ID})$")
_BARE_RE = re.compile(rf"^{_ID}$")


@dataclass
class TrackMetadata:
    spotify_id: str
    title: str
    artists: str
    album: str | None
    image_url: str | None
    duration_ms: int
    release_year: int | None
    url: str


def parse_track_id(link: str) -> str:
    """Accepts open.spotify.com/track/... links (with ?si=, intl-xx/, embed/), spotify:track:... URIs,
    or a bare track id."""
    text = (link or "").strip()
    if not text:
        raise InvalidSpotifyLinkError("Paste a Spotify track link, e.g. https://open.spotify.com/track/...")
    match = _URL_RE.search(text) or _URI_RE.match(text)
    if match:
        kind, spotify_id = match.group(1), match.group(2)
        if kind != "track":
            raise InvalidSpotifyLinkError(
                f"That is a Spotify {kind} link. Open the song itself and use Share → Copy song link."
            )
        return spotify_id
    if _BARE_RE.match(text):
        return text
    raise InvalidSpotifyLinkError("That doesn't look like a Spotify track link. It should look like https://open.spotify.com/track/...")


def _largest_image(images: list[dict]) -> str | None:
    if not images:
        return None
    best = max(images, key=lambda image: (image.get("width") or 0))
    return best.get("url")


def _release_year(album: dict) -> int | None:
    date = album.get("release_date") or ""
    if len(date) >= 4 and date[:4].isdigit():
        return int(date[:4])
    return None


class SpotifyClient:
    def __init__(self, client_id: str, client_secret: str, transport: httpx.BaseTransport | None = None):
        self.client_id = client_id
        self.client_secret = client_secret
        # A transport can be injected so tests never touch the network.
        self._http = httpx.Client(timeout=TIMEOUT_SEC, transport=transport)
        self._token: str | None = None
        self._token_expires = 0.0
        self._lock = threading.Lock()

    @property
    def configured(self) -> bool:
        return bool(self.client_id and self.client_secret)

    def get_track(self, track_id: str) -> TrackMetadata:
        if not self.configured:
            raise SpotifyNotConfiguredError(
                "Spotify isn't set up. Add SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET to .env "
                "(create an app at developer.spotify.com/dashboard) and restart the server."
            )
        response = self._get(f"/tracks/{track_id}")
        if response.status_code == 401:
            # Token revoked or expired early: get a new one and try once more.
            self._token = None
            response = self._get(f"/tracks/{track_id}")
        if response.status_code in (400, 404):
            raise SpotifyTrackNotFoundError("Spotify has no track with that link. Check that the link is complete.")
        if response.status_code == 429:
            wait = response.headers.get("Retry-After", "a few")
            raise SpotifyUnavailableError(f"Spotify is rate-limiting requests. Try again in {wait} seconds.")
        if response.status_code >= 400:
            raise SpotifyUnavailableError(f"Spotify returned an error ({response.status_code}). Try again later.")
        return self._to_metadata(response.json())

    def _get(self, path: str) -> httpx.Response:
        token = self._access_token()
        try:
            return self._http.get(f"{API_URL}{path}", headers={"Authorization": f"Bearer {token}"})
        except httpx.HTTPError as exc:
            raise SpotifyUnavailableError(f"Could not reach Spotify ({exc.__class__.__name__}). Check your internet connection.") from exc

    def _access_token(self) -> str:
        with self._lock:
            if self._token and time.time() < self._token_expires:
                return self._token
            credentials = f"{self.client_id}:{self.client_secret}".encode()
            headers = {"Authorization": f"Basic {base64.b64encode(credentials).decode()}"}
            try:
                response = self._http.post(TOKEN_URL, data={"grant_type": "client_credentials"}, headers=headers)
            except httpx.HTTPError as exc:
                raise SpotifyUnavailableError(f"Could not reach Spotify ({exc.__class__.__name__}). Check your internet connection.") from exc
            if response.status_code in (400, 401):
                raise SpotifyNotConfiguredError(
                    "Spotify rejected the client id/secret. Check SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in .env."
                )
            if response.status_code >= 400:
                raise SpotifyUnavailableError(f"Spotify login failed ({response.status_code}). Try again later.")
            body = response.json()
            self._token = body["access_token"]
            self._token_expires = time.time() + int(body.get("expires_in", 3600)) - TOKEN_SAFETY_SEC
            return self._token

    @staticmethod
    def _to_metadata(track: dict) -> TrackMetadata:
        album = track.get("album") or {}
        artists = ", ".join(artist.get("name", "") for artist in track.get("artists", []) if artist.get("name"))
        return TrackMetadata(
            spotify_id=track["id"],
            title=track.get("name") or "Unknown title",
            artists=artists or "Unknown artist",
            album=album.get("name"),
            image_url=_largest_image(album.get("images") or []),
            duration_ms=int(track.get("duration_ms") or 0),
            release_year=_release_year(album),
            url=(track.get("external_urls") or {}).get("spotify") or f"https://open.spotify.com/track/{track['id']}",
        )


_client: SpotifyClient | None = None


def get_spotify_client() -> SpotifyClient:
    global _client
    if _client is None:
        settings = get_settings()
        _client = SpotifyClient(settings.spotify_client_id, settings.spotify_client_secret)
    return _client


def set_spotify_client(client: SpotifyClient | None) -> None:
    """Override the client (tests). None resets to one built from settings."""
    global _client
    _client = client


def lookup_track(link: str) -> TrackMetadata:
    return get_spotify_client().get_track(parse_track_id(link))
