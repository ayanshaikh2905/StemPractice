import type { Song } from '../api/types'
import { formatTime } from '../utils/format'
import { ArtTile } from './ArtTile'

export function SongHeader({ song }: { song: Song }) {
  const analysis = song.analysis
  return (
    <header className="song-header">
      <ArtTile id={song.id} title={song.title} size="large" />
      <div className="song-header-text">
        <h2 className="song-title-large">{song.title}</h2>
        <p className="song-subtitle">
          {song.artist ?? 'Unknown artist'}
          <span className="sep" />
          {formatTime(song.duration_sec)}
        </p>
        <div className="meta-chips">
          {analysis && (
            <>
              <span className="meta-chip">
                <strong>{Math.round(analysis.bpm)}</strong> BPM
              </span>
              <span className="meta-chip">
                <strong>{analysis.time_signature}/4</strong>
              </span>
            </>
          )}
          {song.stems.length > 0 && (
            <span className="meta-chip">
              <strong>{song.stems.length}</strong> stems
            </span>
          )}
          <span className="meta-chip file" title={song.original_filename}>
            {song.original_filename}
          </span>
        </div>
      </div>
    </header>
  )
}
