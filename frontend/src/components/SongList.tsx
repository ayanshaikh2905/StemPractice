import type { SongSummary } from '../api/types'
import { displayArtist, displayTitle, formatTime } from '../utils/format'

interface Props {
  songs: SongSummary[]
  selectedId: string | null
  onSelect: (id: string) => void
  onDelete: (id: string) => void
}

const STATUS_LABEL: Record<SongSummary['status'], string> = {
  pending: 'Queued',
  processing: 'Processing',
  ready: '',
  failed: 'Failed',
}

export function SongList({ songs, selectedId, onSelect, onDelete }: Props) {
  if (songs.length === 0) {
    return <p className="muted empty">No songs yet. Upload one to start practicing.</p>
  }
  return (
    <ul className="song-list">
      {songs.map((song) => (
        <li key={song.id} className={song.id === selectedId ? 'selected' : ''}>
          <button className="song-item" onClick={() => onSelect(song.id)}>
            {song.spotify?.image_url ? (
              <img className="thumb" src={song.spotify.image_url} alt="" loading="lazy" />
            ) : (
              <span className="thumb cover-placeholder" aria-hidden="true">
                ♪
              </span>
            )}
            <span className="song-text">
              <span className="song-title">{displayTitle(song)}</span>
              <span className="song-meta">
                {displayArtist(song) ? `${displayArtist(song)} · ` : ''}
                {formatTime(song.duration_sec)}
                {STATUS_LABEL[song.status] && <span className={`badge ${song.status}`}>{STATUS_LABEL[song.status]}</span>}
              </span>
            </span>
          </button>
          <button
            className="icon-button"
            title="Delete song"
            aria-label={`Delete ${displayTitle(song)}`}
            onClick={() => {
              if (window.confirm(`Delete "${displayTitle(song)}" and its stems?`)) {
                onDelete(song.id)
              }
            }}
          >
            ×
          </button>
        </li>
      ))}
    </ul>
  )
}
