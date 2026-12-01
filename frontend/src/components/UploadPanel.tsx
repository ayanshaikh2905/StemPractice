import { useRef, useState } from 'react'
import { ApiError, uploadSong } from '../api/client'
import type { UploadResult } from '../api/types'
import { formatPercent } from '../utils/format'

const ACCEPT = '.mp3,.wav,.flac,.m4a'

interface Props {
  onUploaded: (result: UploadResult) => void
}

export function UploadPanel({ onUploaded }: Props) {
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
      const result = await uploadSong(file, setProgress)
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
            <strong>Add a song</strong>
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
    </section>
  )
}
