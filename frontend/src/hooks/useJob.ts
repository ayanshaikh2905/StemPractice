import { useEffect, useState } from 'react'
import { getJob } from '../api/client'
import type { Job } from '../api/types'

const POLL_MS = 1000

export function isFinished(job: Job): boolean {
  return job.status === 'succeeded' || job.status === 'failed'
}

// Polls a job until it succeeds or fails.
export function useJob(initial: Job | null): Job | null {
  const [job, setJob] = useState<Job | null>(initial)

  useEffect(() => {
    setJob(initial)
    if (!initial || isFinished(initial)) {
      return
    }
    let cancelled = false
    let timer: number | undefined

    const poll = async () => {
      try {
        const next = await getJob(initial.id)
        if (cancelled) {
          return
        }
        setJob(next)
        if (isFinished(next)) {
          return
        }
      } catch {
        // A missed poll is harmless; try again on the next tick.
      }
      if (!cancelled) {
        timer = window.setTimeout(poll, POLL_MS)
      }
    }

    timer = window.setTimeout(poll, POLL_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [initial?.id])

  return job
}
