import { useEffect, useRef, useState } from 'react'
import { ApiError, getSong } from '../api/client'
import type { Song } from '../api/types'
import { useJob } from '../hooks/useJob'
import { formatTime } from '../utils/format'
import { JobProgress } from './JobProgress'
import { Player } from './Player'

interface Props {
  songId: string
  // Called when the song's status changes so the sidebar list can refresh.
  onStatusChange: () => void
}

export function SongView({ songId, onStatusChange }: Props) {
  const [song, setSong] = useState<Song | null>(null)
  const [error, setError] = useState<string | null>(null)
  const job = useJob(song && song.status !== 'ready' ? song.latest_job : null)

  const load = async () => {
    try {
      setSong(await getSong(songId))
      setError(null)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load the song.')
    }
  }

  useEffect(() => {
    setSong(null)
    void load()
  }, [songId])

  // When a running job finishes, reload the song to pick up its stems.
  const previousStatus = useRef<string | null>(null)
  useEffect(() => {
    const before = previousStatus.current
    previousStatus.current = job?.status ?? null
    const wasActive = before === 'queued' || before === 'running'
    const nowFinished = job?.status === 'succeeded' || job?.status === 'failed'
    if (wasActive && nowFinished) {
      void load()
      onStatusChange()
    }
  }, [job?.status])

  if (error) {
    return <p className="panel error">{error}</p>
  }
  if (!song) {
    return <p className="muted">Loading…</p>
  }

  return (
    <article className="song-view">
      <header className="song-header">
        <div>
          <h2>{song.title}</h2>
          <p className="muted">
            {song.artist ? `${song.artist} · ` : ''}
            {formatTime(song.duration_sec)} · {song.original_filename}
          </p>
        </div>
      </header>
      {song.status === 'ready' && <Player song={song} />}
      {song.status !== 'ready' && job && <JobProgress job={job} />}
      {song.status !== 'ready' && !job && <p className="muted">No processing job found. Upload the file again.</p>}
    </article>
  )
}
