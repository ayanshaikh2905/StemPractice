import type { PracticeController } from '../audio/PracticeController'
import { MAX_SPEED, MIN_SPEED } from '../audio/trainer'
import { useControllerVersion } from '../hooks/useController'
import { Kbd, Slider } from './controls'
import { MinusIcon, PlusIcon } from './icons'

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
      <header className="panel-header">
        <h3 className="panel-title">Speed &amp; pitch</h3>
        {bpm ? <span className="panel-note">{Math.round((bpm * speed) / 100)} BPM at this speed</span> : null}
      </header>

      <div className="big-value">
        <span className="big-number">{speed}</span>
        <span className="big-unit">%</span>
      </div>

      <div className="control-row">
        <button className="icon-button bordered" onClick={() => controller.setSpeed(speed - 5)} aria-label="5% slower">
          <MinusIcon size={16} />
        </button>
        <Slider label="Speed" value={speed} min={MIN_SPEED} max={MAX_SPEED} onChange={(value) => controller.setSpeed(value)} />
        <button className="icon-button bordered" onClick={() => controller.setSpeed(speed + 5)} aria-label="5% faster">
          <PlusIcon size={16} />
        </button>
      </div>
      <div className="preset-row">
        {PRESETS.map((preset) => (
          <button key={preset} className={`chip${speed === preset ? ' on' : ''}`} onClick={() => controller.setSpeed(preset)}>
            {preset}%
          </button>
        ))}
        {trainerOn && <span className="panel-note">Changing the speed stops the trainer</span>}
      </div>

      <div className="divider" />

      <div className="field-row">
        <label className="field-label" htmlFor="pitch">
          Pitch
        </label>
        <button className="icon-button bordered small" onClick={() => controller.setSemitones(pitch - 1)} aria-label="Down a semitone">
          <MinusIcon size={14} />
        </button>
        <Slider id="pitch" value={pitch} min={-12} max={12} centered onChange={(value) => controller.setSemitones(value)} />
        <button className="icon-button bordered small" onClick={() => controller.setSemitones(pitch + 1)} aria-label="Up a semitone">
          <PlusIcon size={14} />
        </button>
        <button
          className="value-button"
          onClick={() => controller.setSemitones(0)}
          disabled={pitch === 0}
          title={pitch === 0 ? 'Original key' : 'Back to the original key'}
        >
          {pitch > 0 ? '+' : ''}
          {pitch} st
        </button>
      </div>
      <p className="hint">
        <Kbd>↑</Kbd> <Kbd>↓</Kbd> change speed by 5%, with <Kbd>Shift</Kbd> by 1%. The pitch stays the same at any speed.
      </p>
    </section>
  )
}
