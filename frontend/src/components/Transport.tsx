import { useEffect, useState } from 'react'
import { barPositionAt, snapTime, type BeatAnalysis, type SnapMode } from '../audio/beats'
import { MIN_LOOP_SEC, type PracticeController } from '../audio/PracticeController'
import { useControllerVersion } from '../hooks/useController'
import { formatPrecise, formatTime } from '../utils/format'
import { Segmented } from './controls'
import { LoopIcon, PauseIcon, PlayIcon, SkipBackIcon } from './icons'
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
          className={`play-button${playing ? ' playing' : ''}`}
          onClick={() => void controller.toggle()}
          aria-label={playing ? 'Pause' : 'Play'}
          title="Play / pause (Space)"
        >
          {playing ? <PauseIcon size={22} /> : <PlayIcon size={22} />}
        </button>
        <button
          className="icon-button"
          onClick={() => controller.seek(loop && controller.loopEnabled ? loop.start : 0)}
          title="Back to start (or to A)"
          aria-label="Back to start"
        >
          <SkipBackIcon size={18} />
        </button>

        <div className="clock" aria-label="Position">
          <span className="clock-now">{formatTime(time)}</span>
          <span className="clock-total">/ {formatTime(controller.duration)}</span>
        </div>

        <div className="bar-readout" aria-live="off">
          {countingIn ? (
            <span className="count-in-label">Count-in</span>
          ) : position ? (
            <>
              <span className="bar-number">
                <span className="label">Bar</span> {position.bar}
              </span>
              <span className="beat-dots">
                {Array.from({ length: position.beatsPerBar }, (_, i) => (
                  <span key={i} className={`beat-dot${i + 1 === position.beat ? ' on' : ''}${i === 0 ? ' downbeat' : ''}`} />
                ))}
              </span>
            </>
          ) : null}
        </div>

        <div className="transport-right">
          <span className="readout-chip" title="Playback speed">
            {controller.speed}%
            {controller.semitones !== 0 && (
              <span className="muted">
                {' '}
                {controller.semitones > 0 ? '+' : ''}
                {controller.semitones} st
              </span>
            )}
          </span>
          <button
            className={`toggle-button${controller.loopEnabled ? ' on' : ''}`}
            onClick={() => controller.toggleLoop()}
            disabled={!loop}
            aria-pressed={controller.loopEnabled}
            title="Loop on/off (L)"
          >
            <LoopIcon size={15} />
            Loop
          </button>
        </div>
      </div>

      <Waveform controller={controller} analysis={analysis} snap={snap} />

      <div className="loop-row">
        <span className="loop-points">
          {loop ? (
            <>
              <span className="loop-tag">A</span> {formatPrecise(loop.start)}
              <span className="loop-sep" />
              <span className="loop-tag">B</span> {formatPrecise(loop.end)}
              <span className="muted"> · {formatPrecise(loop.end - loop.start)}</span>
            </>
          ) : pendingA !== null ? (
            <>
              <span className="loop-tag">A</span> {formatPrecise(pendingA)} <span className="muted">· now set B</span>
            </>
          ) : (
            <span className="muted">Drag across the waveform to loop a section</span>
          )}
        </span>
        <div className="button-group">
          <button className="button ghost small" onClick={setA} title="Set loop start at the playhead">
            Set A
          </button>
          <button className="button ghost small" onClick={setB} title="Set loop end at the playhead">
            Set B
          </button>
          {(loop || pendingA !== null) && (
            <button
              className="button ghost small"
              onClick={() => {
                controller.setLoop(null)
                setPendingA(null)
              }}
            >
              Clear
            </button>
          )}
        </div>
        <div className="snap">
          <span className="label">Snap</span>
          <Segmented
            label="Snap loop points to"
            value={snap}
            onChange={onSnapChange}
            disabled={!analysis}
            options={[
              { value: 'beat', label: 'Beat' },
              { value: 'bar', label: 'Bar' },
              { value: 'off', label: 'Off' },
            ]}
          />
        </div>
      </div>
    </section>
  )
}
