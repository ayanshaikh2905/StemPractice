import type { PracticeController } from '../audio/PracticeController'
import { MAX_SPEED, MIN_SPEED } from '../audio/trainer'
import { useControllerVersion } from '../hooks/useController'

interface Props {
  controller: PracticeController
  // Detected tempo, to show the tempo you are actually playing at.
  bpm: number | null
}

const PRESETS = [50, 75, 100]

export function SpeedPanel({ controller, bpm }: Props) {
  useControllerVersion(controller)
  const speed = controller.speed
  const pitch = controller.semitones
  const trainerOn = controller.trainerConfig !== null

  return (
    <section className="panel speed-panel">
      <header className="mixer-header">
        <h3>Speed &amp; pitch</h3>
        {bpm ? <span className="muted small">≈ {Math.round((bpm * speed) / 100)} BPM at this speed</span> : null}
      </header>

      <div className="settings-grid">
        <label htmlFor="speed">Speed</label>
        <div className="row">
          <button className="ghost small" onClick={() => controller.setSpeed(speed - 5)} aria-label="5% slower">
            −5
          </button>
          <input
            id="speed"
            type="range"
            min={MIN_SPEED}
            max={MAX_SPEED}
            value={speed}
            onChange={(event) => controller.setSpeed(Number(event.target.value))}
          />
          <button className="ghost small" onClick={() => controller.setSpeed(speed + 5)} aria-label="5% faster">
            +5
          </button>
          <span className="value wide strong">{speed}%</span>
        </div>

        <span />
        <div className="row">
          {PRESETS.map((preset) => (
            <button
              key={preset}
              className={`chip${speed === preset ? ' on' : ''}`}
              onClick={() => controller.setSpeed(preset)}
            >
              {preset}%
            </button>
          ))}
          {trainerOn && <span className="muted small">Changing the speed stops the trainer</span>}
        </div>

        <label htmlFor="pitch">Pitch</label>
        <div className="row">
          <button className="ghost small" onClick={() => controller.setSemitones(pitch - 1)} aria-label="Down a semitone">
            −
          </button>
          <input
            id="pitch"
            type="range"
            min={-12}
            max={12}
            value={pitch}
            onChange={(event) => controller.setSemitones(Number(event.target.value))}
          />
          <button className="ghost small" onClick={() => controller.setSemitones(pitch + 1)} aria-label="Up a semitone">
            +
          </button>
          <span className="value wide">
            {pitch > 0 ? '+' : ''}
            {pitch} st
          </span>
          {pitch !== 0 && (
            <button className="ghost small" onClick={() => controller.setSemitones(0)}>
              Reset
            </button>
          )}
        </div>
      </div>
      <p className="muted small hint">↑ / ↓ change speed by 5% (hold Shift for 1%). Pitch stays the same at any speed.</p>
    </section>
  )
}
