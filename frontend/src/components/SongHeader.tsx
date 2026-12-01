import { useState } from 'react'
import { ApiError, linkSpotify, unlinkSpotify } from '../api/client'
import type { Song, SpotifyTrack } from '../api/types'
import { useHealth } from '../hooks/useHealth'
import { displayArtist, displayTitle, formatTime } from '../utils/format'
import { SpotifyLinkInput } from './SpotifyLinkInput'

interface Props {
  song: Song
  onSongChange: (song: Song) => void
}

// More than this and the Spotify track is probably a different version than the file.
const LENGTH_MISMATCH_SEC = 5

export function SongHeader({ song, onSongChange }: Props) {
  const health = useHealth()
  const [editing, setEditing] = useState(false)
  const [link, setLink] = useState('')
  const [track, setTrack] = useState<SpotifyTrack | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const spotify = song.spotify

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      onSongChange(await linkSpotify(song.id, link.trim()))
      setEditing(false)
      setLink('')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not link the track.')
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    setBusy(true)
    try {
      await unlinkSpotify(song.id)
      onSongChange({ ...song, spotify: null })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not remove the link.')
    } finally {
      setBusy(false)
    }
  }

  const lengthGap = spotify && song.duration_sec ? Math.abs(spotify.duration_ms / 1000 - song.duration_sec) : 0
  const artist = displayArtist(song)

  return (
    <header className="song-header with-art">
      {spotify?.image_url ? (
        <img className="cover" src={spotify.image_url} alt={`${spotify.album ?? spotify.title} cover`} />
      ) : (
        <div className="cover cover-placeholder" aria-hidden="true">
          ♪
        </div>
      )}
      <div className="song-header-text">
        <h2>{displayTitle(song)}</h2>
        <p className="muted">
          {artist ? `${artist} · ` : ''}
          {spotify?.album ? `${spotify.album}${spotify.release_year ? ` (${spotify.release_year})` : ''} · ` : ''}
          {formatTime(song.duration_sec)}
        </p>
        <p className="muted small">
          Audio: {song.original_filename}
          {spotify && (
            <>
              {' · '}
              <a href={spotify.url} target="_blank" rel="noreferrer">
                Open in Spotify ↗
              </a>
            </>
          )}
        </p>
        {spotify && lengthGap > LENGTH_MISMATCH_SEC && (
          <p className="warning small">
            Spotify's version is {formatTime(spotify.duration_ms / 1000)} but your file is {formatTime(song.duration_sec)}. It may be a
            different version (live, remaster, radio edit).
          </p>
        )}

        {health?.spotify_configured && !editing && (
          <div className="row">
            <button className="ghost small" onClick={() => setEditing(true)} disabled={busy}>
              {spotify ? 'Change Spotify track' : 'Link a Spotify track'}
            </button>
            {spotify && (
              <button className="ghost small" onClick={() => void remove()} disabled={busy}>
                Remove link
              </button>
            )}
          </div>
        )}
        {editing && (
          <div className="link-editor">
            <SpotifyLinkInput value={link} onChange={setLink} onTrack={setTrack} disabled={busy} />
            <div className="row">
              <button className="primary small" onClick={() => void save()} disabled={!track || busy}>
                Use this track
              </button>
              <button
                className="ghost small"
                onClick={() => {
                  setEditing(false)
                  setLink('')
                  setError(null)
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
        {error && <p className="error small">{error}</p>}
      </div>
    </header>
  )
}
