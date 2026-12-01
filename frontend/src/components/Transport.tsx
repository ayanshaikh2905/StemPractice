import { useEffect, useState } from 'react'
import { barPositionAt, snapTime, type BeatAnalysis, type SnapMode } from '../audio/beats'
import { MIN_LOOP_SEC, type PracticeController } from '../audio/PracticeController'
import { useControllerVersion } from '../hooks/useController'
import { formatPrecise, formatTime } from '../utils/format'
import { Waveform } from './Waveform'

interface Props {
  controller: PracticeController
  analysis: BeatAnalysis | null
  snap: SnapMode
  onSnapChange: (mode: SnapMode) => void
}

export function Transport({ controller, analysis, snap, onSnapChange }: Props) {
  useControllerVersion(controller)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [countingIn, setCountingIn] = useState(false)
  // "Set A" before any loop exists remembers A until "Set B" is pressed.
  const [pendingA, setPendingA] = useState<number | null>(null)

  // Own animation loop so only this component re-renders 60 times a second.
  useEffect(() => {
    let frame = 0
    const tick = () => {
      setTime(controller.currentTime)
      setPlaying(controller.isPlaying)
      setCountingIn(controller.isCountingIn)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [controller])

  const position = barPositionAt(analysis, time)
  const loop = controller.loopRegion
  const here = () => snapTime(controller.currentTime, analysis, snap)

  const setA = () => {
    const a = here()
    if (loop && a < loop.end - MIN_LOOP_SEC) {
      controller.setLoop({ start: a, end: loop.end })
      return
    }
    setPendingA(a)
  }

  const setB = () => {
    const b = here()
    const a = pendingA ?? loop?.start ?? null
    if (a !== null && b > a + MIN_LOOP_SEC) {
      controller.setLoop({ start: a, end: b })
      setPendingA(null)
    }
  }

  return (
    <section className="panel transport-panel">
      <div className="transport">
        <button
          className="play-button"
          onClick={() => void controller.toggle()}
          aria-label={playing ? 'Pause' : 'Play'}
          title="Play / pause (Space)"
        >
          {playing ? '❚❚' : '▶'}
        </button>
        <button className="ghost" onClick={() => controller.seek(loop && controller.loopEnabled ? loop.start : 0)} title="Back to start (or to A)">
          ⏮
        </button>
        <span className="time">
          {formatTime(time)} <span className="muted">/ {formatTime(controller.duration)}</span>
        </span>
        <div className="bar-readout" aria-live="off">
          {countingIn ? (
            <span className="count-in-label">Count-in…</span>
          ) : position ? (
            <>
              <span className="bar-number">Bar {position.bar}</span>
              <span className="beat-dots">
                {Array.from({ length: position.beatsPerBar }, (_, i) => (
                  <span key={i} className={`beat-dot${i + 1 === position.beat ? ' on' : ''}${i === 0 ? ' downbeat' : ''}`} />
                ))}
              </span>
            </>
          ) : null}
        </div>
        <span className="speed-badge" title="Playback speed">
          {controller.speed}%{controller.semitones !== 0 && ` · ${controller.semitones > 0 ? '+' : ''}${controller.semitones} st`}
        </span>
      </div>

      <Waveform controller={controller} analysis={analysis} snap={snap} />

      <div className="loop-row">
        <button
          className={`toggle-button${controller.loopEnabled ? ' on' : ''}`}
          onClick={() => controller.toggleLoop()}
          disabled={!loop}
          aria-pressed={controller.loopEnabled}
          title="Loop on/off (L)"
        >
          ⟳ Loop
        </button>
        <span className="loop-points">
          {loop ? (
            <>
              A {formatPrecise(loop.start)} – B {formatPrecise(loop.end)}
              <span className="muted"> ({formatPrecise(loop.end - loop.start)})</span>
            </>
          ) : pendingA !== null ? (
            <>A {formatPrecise(pendingA)} – set B…</>
          ) : (
            <span className="muted">Drag across the waveform to loop a section</span>
          )}
        </span>
        <button className="ghost small" onClick={setA} title="Set loop start at the playhead">
          Set A
        </button>
        <button className="ghost small" onClick={setB} title="Set loop end at the playhead">
          Set B
        </button>
        {(loop || pendingA !== null) && (
          <button
            className="ghost small"
            onClick={() => {
              controller.setLoop(null)
              setPendingA(null)
            }}
          >
            Clear
          </button>
        )}
        <label className="snap">
          Snap
          <select value={snap} onChange={(event) => onSnapChange(event.target.value as SnapMode)} disabled={!analysis}>
            <option value="beat">Beat</option>
            <option value="bar">Bar</option>
            <option value="off">Off</option>
          </select>
        </label>
      </div>
    </section>
  )
}
