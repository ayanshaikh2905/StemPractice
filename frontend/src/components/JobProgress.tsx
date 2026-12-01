import type { Job, JobStep } from '../api/types'
import { formatPercent } from '../utils/format'

const STEPS: { step: JobStep; label: string }[] = [
  { step: 'converting', label: 'Converting' },
  { step: 'separating', label: 'Separating' },
  { step: 'analyzing', label: 'Analyzing' },
  { step: 'done', label: 'Done' },
]

const ORDER: JobStep[] = ['queued', 'converting', 'separating', 'analyzing', 'done']

export function JobProgress({ job }: { job: Job }) {
  if (job.status === 'failed') {
    return (
      <div className="panel job failed">
        <h3>Processing failed</h3>
        <p className="error">{job.error_message ?? 'Unknown error.'}</p>
        {job.error_code && <p className="muted small">Error code: {job.error_code}</p>}
        <p className="muted small">Fix the problem and upload the same file again to retry.</p>
      </div>
    )
  }

  const current = ORDER.indexOf(job.step)
  return (
    <div className="panel job">
      <ol className="steps">
        {STEPS.map(({ step, label }) => {
          const index = ORDER.indexOf(step)
          const state = index < current ? 'done' : index === current ? 'active' : 'todo'
          return (
            <li key={step} className={state}>
              {label}
            </li>
          )
        })}
      </ol>
      <div className="bar large">
        <div className="bar-fill" style={{ width: formatPercent(job.progress) }} />
      </div>
      <p className="muted">
        {job.status === 'queued' ? 'Waiting for the worker…' : job.message ?? 'Working…'} · {formatPercent(job.progress)}
      </p>
    </div>
  )
}
