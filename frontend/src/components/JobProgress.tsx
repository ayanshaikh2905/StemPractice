import type { Job, JobStep } from '../api/types'
import { formatPercent } from '../utils/format'
import { AlertIcon } from './icons'

const STEPS: { step: JobStep; label: string; detail: string }[] = [
  { step: 'converting', label: 'Convert', detail: 'Decoding the file' },
  { step: 'separating', label: 'Separate', detail: 'Splitting into six stems' },
  { step: 'analyzing', label: 'Analyze', detail: 'Finding the beat and bars' },
  { step: 'done', label: 'Ready', detail: 'Loading the player' },
]

const ORDER: JobStep[] = ['queued', 'converting', 'separating', 'analyzing', 'done']

export function JobProgress({ job }: { job: Job }) {
  if (job.status === 'failed') {
    return (
      <div className="panel job failed">
        <h3 className="job-failed-title">
          <AlertIcon size={18} />
          Processing failed
        </h3>
        <p>{job.error_message ?? 'Unknown error.'}</p>
        {job.error_code && <p className="hint">Error code: {job.error_code}</p>}
        <p className="hint">Fix the problem and upload the same file again to retry.</p>
      </div>
    )
  }

  const current = ORDER.indexOf(job.step)
  return (
    <div className="panel job">
      <ol className="stepper">
        {STEPS.map(({ step, label, detail }, i) => {
          const index = ORDER.indexOf(step)
          const state = index < current ? 'done' : index === current ? 'active' : 'todo'
          return (
            <li key={step} className={state}>
              <span className="step-index">{i + 1}</span>
              <span className="step-text">
                <span className="step-label">{label}</span>
                <span className="step-detail">{detail}</span>
              </span>
            </li>
          )
        })}
      </ol>
      <div className="bar">
        <div className="bar-fill" style={{ width: formatPercent(job.progress) }} />
      </div>
      <p className="job-message">
        <span>{job.status === 'queued' ? 'Waiting for the worker' : (job.message ?? 'Working')}</span>
        <span className="muted">{formatPercent(job.progress)}</span>
      </p>
    </div>
  )
}
