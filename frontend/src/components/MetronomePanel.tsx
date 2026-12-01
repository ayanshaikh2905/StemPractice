import { CLICK_SOUNDS, type ClickSound } from '../audio/Metronome'
import type { MetronomeSettings } from '../hooks/useMetronomeSettings'
import { Segmented, Slider } from './controls'
import { MinusIcon, PlusIcon } from './icons'

interface Props {
  settings: MetronomeSettings
  onChange: (patch: Partial<MetronomeSettings>) => void
  onPreview: () => void
  // Shown in the header, e.g. "128 BPM · 4/4".
  summary: string | null
  // Link target for metronome-only practice, prefilled with this song's tempo.
  metronomeOnlyHref: string
}

const NUDGE_STEP_MS = 5
const NUDGE_LIMIT_MS = 250

export function MetronomePanel({ settings, onChange, onPreview, summary, metronomeOnlyHref }: Props) {
  const nudge = (delta: number) => {
    const next = Math.max(-NUDGE_LIMIT_MS, Math.min(NUDGE_LIMIT_MS, settings.offsetMs + delta))
    onChange({ offsetMs: next })
  }

  return (
    <section className="panel metronome">
      <header className="panel-header">
        <h3 className="panel-title">Metronome</h3>
        {summary && <span className="panel-note">Locked to the song · {summary}</span>}
        <label className="switch">
          <input type="checkbox" checked={settings.enabled} onChange={(event) => onChange({ enabled: event.target.checked })} />
          <span className="switch-track" aria-hidden="true" />
          <span className="switch-label">{settings.enabled ? 'On' : 'Off'}</span>
        </label>
      </header>

      <div className="metronome-grid">
        <div className="field-row">
          <label className="field-label" htmlFor="metro-volume">
            Volume
          </label>
          <Slider id="metro-volume" value={settings.volume} min={0} max={100} onChange={(volume) => onChange({ volume })} />
          <span className="value">{settings.volume}</span>
        </div>

        <div className="field-row">
          <label className="field-label" htmlFor="metro-sound">
            Sound
          </label>
          <select id="metro-sound" value={settings.sound} onChange={(event) => onChange({ sound: event.target.value as ClickSound })}>
            {CLICK_SOUNDS.map((sound) => (
              <option key={sound.value} value={sound.value}>
                {sound.label}
              </option>
            ))}
          </select>
          <button className="button ghost small" onClick={onPreview}>
            Test
          </button>
        </div>

        <div className="field-row">
          <label className="field-label" htmlFor="metro-offset">
            Offset
          </label>
          <button className="icon-button bordered small" onClick={() => nudge(-NUDGE_STEP_MS)} aria-label="Click earlier">
            <MinusIcon size={14} />
          </button>
          <Slider
            id="metro-offset"
            value={settings.offsetMs}
            min={-NUDGE_LIMIT_MS}
            max={NUDGE_LIMIT_MS}
            step={NUDGE_STEP_MS}
            centered
            onChange={(offsetMs) => onChange({ offsetMs })}
          />
          <button className="icon-button bordered small" onClick={() => nudge(NUDGE_STEP_MS)} aria-label="Click later">
            <PlusIcon size={14} />
          </button>
          <span className="value wide">
            {settings.offsetMs > 0 ? '+' : ''}
            {settings.offsetMs} ms
          </span>
        </div>

        <div className="field-row">
          <span className="field-label">Count-in</span>
          <Segmented
            label="Count-in"
            value={settings.countInBars}
            onChange={(countInBars) => onChange({ countInBars })}
            options={[
              { value: 0, label: 'Off' },
              { value: 1, label: '1 bar' },
              { value: 2, label: '2 bars' },
            ]}
          />
          <span className="panel-note">Plays even with the metronome off</span>
        </div>
      </div>

      <p className="hint">
        If the clicks sound early or late, nudge the offset until they sit on the beat.{' '}
        <a href={metronomeOnlyHref}>Practice with the metronome only</a>
      </p>
    </section>
  )
}
