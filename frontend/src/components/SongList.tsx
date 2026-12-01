import type { SongSummary } from '../api/types'
import { formatTime } from '../utils/format'
import { ArtTile } from './ArtTile'
import { TrashIcon } from './icons'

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
    return <p className="empty-note">No songs yet. Add one above to start practicing.</p>
  }
  return (
    <ul className="song-list">
      {songs.map((song) => (
        <li key={song.id} className={song.id === selectedId ? 'selected' : ''}>
          <button className="song-item" onClick={() => onSelect(song.id)} aria-current={song.id === selectedId ? 'page' : undefined}>
            <ArtTile id={song.id} title={song.title} />
            <span className="song-text">
              <span className="song-title">{song.title}</span>
              <span className="song-meta">
                {song.artist ? `${song.artist} · ` : ''}
                {formatTime(song.duration_sec)}
              </span>
            </span>
            {STATUS_LABEL[song.status] && <span className={`badge ${song.status}`}>{STATUS_LABEL[song.status]}</span>}
          </button>
          <button
            className="icon-button delete"
            title="Delete song"
            aria-label={`Delete ${song.title}`}
            onClick={() => {
              if (window.confirm(`Delete "${song.title}" and its stems?`)) {
                onDelete(song.id)
              }
            }}
          >
            <TrashIcon size={15} />
          </button>
        </li>
      ))}
    </ul>
  )
}
