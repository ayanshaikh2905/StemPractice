import { useRef, useState } from 'react'
import { ApiError, uploadSong } from '../api/client'
import type { UploadResult } from '../api/types'
import { formatPercent } from '../utils/format'
import { UploadIcon } from './icons'

const ACCEPT = '.mp3,.wav,.flac,.m4a'

interface Props {
  onUploaded: (result: UploadResult) => void
  // "hero" is the large drop target on the welcome screen.
  variant?: 'compact' | 'hero'
}

export function UploadPanel({ onUploaded, variant = 'compact' }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)

  const start = async (file: File) => {
    setError(null)
    setUploading(true)
    setProgress(0)
    try {
      onUploaded(await uploadSong(file, setProgress))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Upload failed.')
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
    <section className={`upload ${variant}`}>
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
        aria-label="Add a song: choose an audio file"
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            inputRef.current?.click()
          }
        }}
      >
        {uploading ? (
          <>
            <span className="dropzone-title">Uploading · {formatPercent(progress)}</span>
            <div className="bar">
              <div className="bar-fill" style={{ width: formatPercent(progress) }} />
            </div>
          </>
        ) : (
          <>
            <span className="dropzone-icon">
              <UploadIcon size={variant === 'hero' ? 22 : 16} />
            </span>
            <span className="dropzone-text">
              <span className="dropzone-title">{variant === 'hero' ? 'Drop an audio file here' : 'Add a song'}</span>
              <span className="dropzone-hint">MP3, WAV, FLAC or M4A · up to 10 minutes</span>
            </span>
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
      {error && <p className="form-error">{error}</p>}
    </section>
  )
}
