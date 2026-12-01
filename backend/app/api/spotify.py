"""Spotify link preview. Metadata only; audio always comes from the user's own file."""

from fastapi import APIRouter, Query

from app.schemas import SpotifyOut
from app.services import spotify

router = APIRouter(prefix="/api/spotify", tags=["spotify"])


@router.get("/track", response_model=SpotifyOut)
def preview_track(url: str = Query(..., description="open.spotify.com/track/... link or spotify:track:... URI")) -> SpotifyOut:
    metadata = spotify.lookup_track(url)
    return SpotifyOut.model_validate(metadata, from_attributes=True)
