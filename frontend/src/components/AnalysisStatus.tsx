import { useEffect, useState } from 'react'
import { analyzeSong, ApiError } from '../api/client'
import type { Job } from '../api/types'
import { useJob } from '../hooks/useJob'
import { formatPercent } from '../utils/format'

interface Props {
  songId: string
  onAnalyzed: () => void
}

// Shown for songs that have stems but no beat analysis (e.g. processed before Phase 2).
export function AnalysisStatus({ songId, onAnalyzed }: Props) {
  const [started, setStarted] = useState<Job | null>(null)
  const [error, setError] = useState<string | null>(null)
  const job = useJob(started)

  const start = async () => {
    setError(null)
    try {
      setStarted(await analyzeSong(songId))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not start the analysis.')
    }
  }

  useEffect(() => {
    if (job?.status === 'succeeded') {
      onAnalyzed()
    }
  }, [job?.status])

  const running = job && (job.status === 'queued' || job.status === 'running')
  const failed = job?.status === 'failed'

  return (
    <section className="banner analysis-status">
      {running ? (
        <p>
          Finding the beat · {formatPercent(job.progress)} <span className="muted">{job.message}</span>
        </p>
      ) : (
        <>
          <p>
            {failed ? (
              <span className="error">{job.error_message}</span>
            ) : (
              'This song has no beat analysis yet, so the metronome and count-in can’t follow it.'
            )}
          </p>
          <button className="button ghost small" onClick={() => void start()}>
            {failed ? 'Try again' : 'Analyze beats'}
          </button>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  )
}
