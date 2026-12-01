import { useEffect, useState } from 'react'
import type { PracticeController } from '../audio/PracticeController'
import { DEFAULT_TRAINER, MAX_SPEED, MIN_SPEED, validateTrainer, type TrainerConfig } from '../audio/trainer'
import { useControllerVersion } from '../hooks/useController'

const KEY = 'stempractice.trainer'

function loadConfig(): TrainerConfig {
  try {
    const raw = window.localStorage.getItem(KEY)
    return raw ? { ...DEFAULT_TRAINER, ...(JSON.parse(raw) as Partial<TrainerConfig>) } : DEFAULT_TRAINER
  } catch {
    return DEFAULT_TRAINER
  }
}

interface FieldProps {
  label: string
  value: number
  min: number
  max: number
  suffix: string
  onChange: (value: number) => void
}

function Field({ label, value, min, max, suffix, onChange }: FieldProps) {
  return (
    <label className="trainer-field">
      <span className="field-label">{label}</span>
      <span className="number-input">
        <input type="number" min={min} max={max} value={value} onChange={(event) => onChange(Number(event.target.value))} />
        <span className="suffix">{suffix}</span>
      </span>
    </label>
  )
}

// Start slow, speed up every few loops, stop at the target: e.g. 60% +5% every 3 loops to 100%.
export function TrainerPanel({ controller }: { controller: PracticeController }) {
  useControllerVersion(controller)
  const [config, setConfig] = useState<TrainerConfig>(loadConfig)
  const status = controller.trainerStatus
  const running = status !== null
  const error = validateTrainer(config)
  const hasLoop = controller.loopEnabled

  useEffect(() => {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(config))
    } catch {
      // Storage blocked: the settings just won't be remembered.
    }
  }, [config])

  const update = (patch: Partial<TrainerConfig>) => setConfig((prev) => ({ ...prev, ...patch }))

  return (
    <section className="panel trainer-panel">
      <header className="panel-header">
        <h3 className="panel-title">Speed trainer</h3>
        <span className="panel-note">Speeds up as you loop</span>
        {running ? (
          <button className="button ghost small" onClick={() => controller.stopTrainer()}>
            Stop
          </button>
        ) : (
          <button
            className="button primary small"
            onClick={() => {
              controller.startTrainer(config)
              void controller.play()
            }}
            disabled={!hasLoop || error !== null}
          >
            Start
          </button>
        )}
      </header>

      <div className="trainer-fields">
        <Field label="Start at" value={config.start} min={MIN_SPEED} max={MAX_SPEED} suffix="%" onChange={(start) => update({ start })} />
        <Field label="Speed up by" value={config.step} min={1} max={50} suffix="%" onChange={(step) => update({ step })} />
        <Field label="Every" value={config.everyLoops} min={1} max={50} suffix="loops" onChange={(everyLoops) => update({ everyLoops })} />
        <Field label="Stop at" value={config.target} min={MIN_SPEED} max={MAX_SPEED} suffix="%" onChange={(target) => update({ target })} />
      </div>

      {running && status ? (
        <div className="trainer-status">
          <span className="big-number small-big">{status.speed}%</span>
          {status.finished ? (
            <span className="muted">Target reached. Keep looping, or stop the trainer.</span>
          ) : (
            <span className="muted">
              Loop {status.loopInStep + 1} of {status.everyLoops} · next {status.nextSpeed}%
            </span>
          )}
          <div className="bar">
            <div
              className="bar-fill"
              style={{ width: `${Math.round(((status.speed - config.start) / Math.max(1, config.target - config.start)) * 100)}%` }}
            />
          </div>
        </div>
      ) : !hasLoop ? (
        <p className="hint">Select a loop on the waveform first by dragging across it.</p>
      ) : error ? (
        <p className="hint error">{error}</p>
      ) : null}
    </section>
  )
}
