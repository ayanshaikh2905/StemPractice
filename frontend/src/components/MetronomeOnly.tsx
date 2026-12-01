import { useEffect, useRef, useState } from 'react'
import { FixedTempoGrid } from '../audio/beats'
import { CLICK_SOUNDS, Metronome, type ClickSound } from '../audio/Metronome'
import { sliderToGain } from '../audio/mixer'
import { Timeline } from '../audio/timeline'
import { useMetronomeSettings } from '../hooks/useMetronomeSettings'
import { Kbd, Slider } from './controls'
import { MinusIcon, PlayIcon, PlusIcon, StopIcon } from './icons'

const MIN_BPM = 30
const MAX_BPM = 300
// Taps further apart than this start a new measurement.
const TAP_RESET_MS = 2000

function clampBpm(value: number): number {
  return Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(value)))
}

function readParams(): { bpm: number; beats: number } {
  const query = window.location.hash.split('?')[1] ?? ''
  const params = new URLSearchParams(query)
  const bpm = Number(params.get('bpm')) || 100
  const beats = Number(params.get('beats')) || 4
  return { bpm: clampBpm(bpm), beats: Math.min(12, Math.max(1, beats)) }
}

// Practice with just a click at a fixed tempo, no song.
export function MetronomeOnly() {
  const initial = readParams()
  const [bpm, setBpm] = useState(initial.bpm)
  const [beatsPerBar, setBeatsPerBar] = useState(initial.beats)
  const [running, setRunning] = useState(false)
  const [currentBeat, setCurrentBeat] = useState(-1)
  const [settings, update] = useMetronomeSettings()
  const metronomeRef = useRef<Metronome | null>(null)
  const startCtxRef = useRef(0)
  const tapsRef = useRef<number[]>([])

  // Created lazily on first start: browsers only allow audio after a user gesture.
  const getMetronome = (): Metronome => {
    if (!metronomeRef.current) {
      metronomeRef.current = new Metronome(new AudioContext({ latencyHint: 'interactive' }))
    }
    return metronomeRef.current
  }

  useEffect(() => {
    return () => {
      const metronome = metronomeRef.current
      if (metronome) {
        metronome.dispose()
        void metronome.ctx.close()
      }
    }
  }, [])

  useEffect(() => {
    const metronome = metronomeRef.current
    if (!metronome) {
      return
    }
    metronome.sound = settings.sound
    metronome.setVolume(sliderToGain(settings.volume))
  }, [settings.sound, settings.volume])

  const begin = async (nextBpm = bpm, nextBeats = beatsPerBar) => {
    const metronome = getMetronome()
    if (metronome.ctx.state !== 'running') {
      await metronome.ctx.resume()
    }
    metronome.enabled = true
    metronome.sound = settings.sound
    metronome.setVolume(sliderToGain(settings.volume))
    metronome.setGrid(new FixedTempoGrid(nextBpm, nextBeats))
    const start = metronome.ctx.currentTime + 0.05
    startCtxRef.current = start
    // A plain 1x timeline starting at song time 0: the grid's beats map straight to clicks.
    const timeline = new Timeline()
    timeline.push({ ctx: start, input: 0, rate: 1, active: true, loopStart: 0, loopEnd: 0 }, metronome.ctx.currentTime)
    metronome.follow(timeline, start)
    setRunning(true)
  }

  const end = () => {
    metronomeRef.current?.stop()
    setRunning(false)
    setCurrentBeat(-1)
  }

  // Changing the tempo while running restarts the grid on the new tempo.
  const changeTempo = (nextBpm: number, nextBeats = beatsPerBar) => {
    setBpm(nextBpm)
    setBeatsPerBar(nextBeats)
    if (running) {
      void begin(nextBpm, nextBeats)
    }
  }

  const tap = () => {
    const now = performance.now()
    const taps = tapsRef.current.filter((t) => now - t < TAP_RESET_MS)
    taps.push(now)
    tapsRef.current = taps.slice(-8)
    if (tapsRef.current.length >= 2) {
      const list = tapsRef.current
      const avgGap = (list[list.length - 1] - list[0]) / (list.length - 1)
      changeTempo(clampBpm(60000 / avgGap))
    }
  }

  // Beat lights.
  useEffect(() => {
    if (!running) {
      return
    }
    let frame = 0
    const tick = () => {
      const metronome = metronomeRef.current
      if (metronome) {
        const elapsed = metronome.ctx.currentTime - startCtxRef.current
        const beat = elapsed < 0 ? -1 : Math.floor(elapsed / (60 / bpm)) % beatsPerBar
        setCurrentBeat(beat)
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [running, bpm, beatsPerBar])

  // Space starts and stops.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName
      if (event.code !== 'Space' || tag === 'INPUT' || tag === 'SELECT') {
        return
      }
      event.preventDefault()
      if (!event.repeat) {
        if (running) {
          end()
        } else {
          void begin()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [running, bpm, beatsPerBar, settings])

  return (
    <article className="song-view metronome-only">
      <header className="page-header">
        <p className="eyebrow">Tool</p>
        <h2 className="song-title-large">Metronome</h2>
        <p className="song-subtitle">
          Practice without the song. <Kbd>Space</Kbd> starts and stops.
        </p>
      </header>

      <section className="panel tempo-panel">
        <div className="tempo-display">
          <button className="icon-button bordered large" onClick={() => changeTempo(clampBpm(bpm - 1))} aria-label="Slower">
            <MinusIcon size={20} />
          </button>
          <div className="tempo-value">
            <input
              type="number"
              min={MIN_BPM}
              max={MAX_BPM}
              value={bpm}
              onChange={(event) => changeTempo(clampBpm(Number(event.target.value) || MIN_BPM))}
              aria-label="Beats per minute"
            />
            <span className="big-unit">BPM</span>
          </div>
          <button className="icon-button bordered large" onClick={() => changeTempo(clampBpm(bpm + 1))} aria-label="Faster">
            <PlusIcon size={20} />
          </button>
        </div>
        <Slider label="Tempo" value={bpm} min={MIN_BPM} max={MAX_BPM} onChange={(value) => changeTempo(value)} />

        <div className="beat-lights">
          {Array.from({ length: beatsPerBar }, (_, i) => (
            <span key={i} className={`beat-light${i === currentBeat ? ' on' : ''}${i === 0 ? ' downbeat' : ''}`} />
          ))}
        </div>

        <div className="tempo-actions">
          <button
            className={`play-button${running ? ' playing' : ''}`}
            onClick={() => (running ? end() : void begin())}
            aria-label={running ? 'Stop' : 'Start'}
          >
            {running ? <StopIcon size={20} /> : <PlayIcon size={22} />}
          </button>
          <button className="button ghost" onClick={tap}>
            Tap tempo
          </button>
        </div>

        <div className="divider" />

        <div className="metronome-grid">
          <div className="field-row">
            <label className="field-label" htmlFor="only-beats">
              Beats per bar
            </label>
            <select id="only-beats" value={beatsPerBar} onChange={(event) => changeTempo(bpm, Number(event.target.value))}>
              {[2, 3, 4, 5, 6, 7, 8, 9, 12].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>

          <div className="field-row">
            <label className="field-label" htmlFor="only-sound">
              Sound
            </label>
            <select id="only-sound" value={settings.sound} onChange={(event) => update({ sound: event.target.value as ClickSound })}>
              {CLICK_SOUNDS.map((sound) => (
                <option key={sound.value} value={sound.value}>
                  {sound.label}
                </option>
              ))}
            </select>
          </div>

          <div className="field-row">
            <label className="field-label" htmlFor="only-volume">
              Volume
            </label>
            <Slider id="only-volume" value={settings.volume} min={0} max={100} onChange={(volume) => update({ volume })} />
            <span className="value">{settings.volume}</span>
          </div>
        </div>
      </section>
    </article>
  )
}
