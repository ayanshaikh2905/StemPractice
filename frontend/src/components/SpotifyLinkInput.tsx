import { useEffect, useState } from 'react'
import { ApiError, previewSpotify } from '../api/client'
import type { SpotifyTrack } from '../api/types'
import { SpotifyCard } from './SpotifyCard'

interface Props {
  value: string
  onChange: (value: string) => void
  // Called with the looked-up track (or null) so the parent knows whether the link is valid.
  onTrack: (track: SpotifyTrack | null) => void
  disabled?: boolean
}

// Wait for the user to stop typing before asking Spotify.
const DEBOUNCE_MS = 400

// Paste a Spotify track link and see which track it is before uploading.
export function SpotifyLinkInput({ value, onChange, onTrack, disabled = false }: Props) {
  const [track, setTrack] = useState<SpotifyTrack | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const link = value.trim()
    setError(null)
    if (!link) {
      setTrack(null)
      onTrack(null)
      return
    }
    let cancelled = false
    const timer = window.setTimeout(async () => {
      setLoading(true)
      try {
        const found = await previewSpotify(link)
        if (!cancelled) {
          setTrack(found)
          onTrack(found)
        }
      } catch (err) {
        if (!cancelled) {
          setTrack(null)
          onTrack(null)
          setError(err instanceof ApiError ? err.message : 'Could not look up that link.')
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }, DEBOUNCE_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [value])

  return (
    <div className="spotify-input">
      <input
        type="text"
        inputMode="url"
        placeholder="Spotify track link (optional)"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        aria-label="Spotify track link"
      />
      {loading && <span className="muted small">Looking up…</span>}
      {track && !loading && <SpotifyCard track={track} compact />}
      {error && !loading && <p className="error small">{error}</p>}
    </div>
  )
}
