import { useRef, useState } from 'react'
import { ApiError, uploadSong } from '../api/client'
import type { SpotifyTrack, UploadResult } from '../api/types'
import { useHealth } from '../hooks/useHealth'
import { formatPercent } from '../utils/format'
import { SpotifyLinkInput } from './SpotifyLinkInput'

const ACCEPT = '.mp3,.wav,.flac,.m4a'

interface Props {
  onUploaded: (result: UploadResult) => void
}

export function UploadPanel({ onUploaded }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const health = useHealth()
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  const [dragOver, setDragOver] = useState(false)
  const [spotifyLink, setSpotifyLink] = useState('')
  const [spotifyTrack, setSpotifyTrack] = useState<SpotifyTrack | null>(null)

  const start = async (file: File) => {
    setError(null)
    setWarnings([])
    setUploading(true)
    setProgress(0)
    try {
      // Only send a link that resolved to a track; the audio itself always comes from the file.
      const link = spotifyTrack ? spotifyLink.trim() : null
      const result = await uploadSong(file, link, setProgress)
      setWarnings(result.warnings ?? [])
      setSpotifyLink('')
      onUploaded(result)
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Upload failed.'
      setError(message)
    } finally {
      setUploading(false)
      if (inputRef.current) {
        inputRef.current.value = ''
      }
    }
  }

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault()
    setDragOver(false)
    const file = event.dataTransfer.files[0]
    if (file && !uploading) {
      void start(file)
    }
  }

  return (
    <section className="panel upload">
      {health?.spotify_configured ? (
        <SpotifyLinkInput value={spotifyLink} onChange={setSpotifyLink} onTrack={setSpotifyTrack} disabled={uploading} />
      ) : health ? (
        <p className="muted small">Tip: add Spotify keys to .env to show album art and track info.</p>
      ) : null}
      <div
        className={`dropzone${dragOver ? ' over' : ''}${uploading ? ' busy' : ''}`}
        onDragOver={(event) => {
          event.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        onClick={() => !uploading && inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            inputRef.current?.click()
          }
        }}
      >
        {uploading ? (
          <>
            <strong>Uploading… {formatPercent(progress)}</strong>
            <div className="bar">
              <div className="bar-fill" style={{ width: formatPercent(progress) }} />
            </div>
          </>
        ) : (
          <>
            <strong>{spotifyTrack ? `Add the audio file for "${spotifyTrack.title}"` : 'Add a song'}</strong>
            <span className="muted">Drop a file or click · MP3, WAV, FLAC, M4A · up to 10 min</span>
          </>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) {
            void start(file)
          }
        }}
      />
      {error && <p className="error">{error}</p>}
      {warnings.map((warning) => (
        <p key={warning} className="warning small">
          {warning}
        </p>
      ))}
    </section>
  )
}
