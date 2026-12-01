import { CLICK_SOUNDS, type ClickSound } from '../audio/Metronome'
import type { MetronomeSettings } from '../hooks/useMetronomeSettings'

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
      <header className="mixer-header">
        <h3>
          Metronome {summary && <span className="muted small">· {summary}</span>}
        </h3>
        <label className="switch">
          <input type="checkbox" checked={settings.enabled} onChange={(event) => onChange({ enabled: event.target.checked })} />
          <span>{settings.enabled ? 'On' : 'Off'}</span>
        </label>
      </header>

      <div className="settings-grid">
        <label htmlFor="metro-volume">Volume</label>
        <div className="row">
          <input
            id="metro-volume"
            type="range"
            min={0}
            max={100}
            value={settings.volume}
            onChange={(event) => onChange({ volume: Number(event.target.value) })}
          />
          <span className="value">{settings.volume}</span>
        </div>

        <label htmlFor="metro-sound">Sound</label>
        <div className="row">
          <select
            id="metro-sound"
            value={settings.sound}
            onChange={(event) => onChange({ sound: event.target.value as ClickSound })}
          >
            {CLICK_SOUNDS.map((sound) => (
              <option key={sound.value} value={sound.value}>
                {sound.label}
              </option>
            ))}
          </select>
          <button className="ghost small" onClick={onPreview}>
            Test
          </button>
        </div>

        <label htmlFor="metro-offset">Offset</label>
        <div className="row">
          <button className="ghost small" onClick={() => nudge(-NUDGE_STEP_MS)} aria-label="Click earlier">
            −
          </button>
          <input
            id="metro-offset"
            type="range"
            min={-NUDGE_LIMIT_MS}
            max={NUDGE_LIMIT_MS}
            step={NUDGE_STEP_MS}
            value={settings.offsetMs}
            onChange={(event) => onChange({ offsetMs: Number(event.target.value) })}
          />
          <button className="ghost small" onClick={() => nudge(NUDGE_STEP_MS)} aria-label="Click later">
            +
          </button>
          <span className="value wide">
            {settings.offsetMs > 0 ? '+' : ''}
            {settings.offsetMs} ms
          </span>
        </div>

        <label htmlFor="metro-countin">Count-in</label>
        <div className="row">
          <select
            id="metro-countin"
            value={settings.countInBars}
            onChange={(event) => onChange({ countInBars: Number(event.target.value) })}
          >
            <option value={0}>Off</option>
            <option value={1}>1 bar</option>
            <option value={2}>2 bars</option>
          </select>
          <span className="muted small">Plays before the song, even with the metronome off</span>
        </div>
      </div>

      <p className="muted small hint">
        If the clicks sound early or late, nudge the offset until they sit on the beat.{' '}
        <a href={metronomeOnlyHref}>Practice with the metronome only →</a>
      </p>
    </section>
  )
}
