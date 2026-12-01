import type { SpotifyTrack } from '../api/types'
import { formatTime } from '../utils/format'

interface Props {
  track: SpotifyTrack
  compact?: boolean
}

// Metadata from Spotify, credited and linked back as Spotify's guidelines ask.
export function SpotifyCard({ track, compact = false }: Props) {
  return (
    <div className={`spotify-card${compact ? ' compact' : ''}`}>
      {track.image_url ? (
        <img src={track.image_url} alt={`${track.album ?? track.title} cover`} loading="lazy" />
      ) : (
        <div className="cover-placeholder" aria-hidden="true">
          ♪
        </div>
      )}
      <div className="spotify-text">
        <strong>{track.title}</strong>
        <span>{track.artists}</span>
        <span className="muted small">
          {[track.album, track.release_year, formatTime(track.duration_ms / 1000)].filter(Boolean).join(' · ')}
        </span>
        <a className="small" href={track.url} target="_blank" rel="noreferrer">
          Open in Spotify ↗
        </a>
      </div>
    </div>
  )
}
