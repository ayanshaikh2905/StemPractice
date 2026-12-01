import { useEffect, useState } from 'react'
import { barPositionAt, type BeatAnalysis } from '../audio/beats'
import type { PracticeController } from '../audio/PracticeController'
import { formatTime } from '../utils/format'

interface Props {
  controller: PracticeController
  analysis: BeatAnalysis | null
}

export function Transport({ controller, analysis }: Props) {
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [countingIn, setCountingIn] = useState(false)
  // While dragging the slider, show the drag position instead of the playhead.
  const [scrub, setScrub] = useState<number | null>(null)

  // Own animation loop so only this component re-renders 60 times a second.
  useEffect(() => {
    let frame = 0
    const tick = () => {
      setTime(controller.currentTime)
      setPlaying(controller.isPlaying)
      setCountingIn(controller.player.isPreRolling)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [controller])

  const commitScrub = () => {
    if (scrub !== null) {
      void controller.seek(scrub)
      setScrub(null)
    }
  }

  const shown = scrub ?? time
  const position = barPositionAt(analysis, shown)

  return (
    <div className="transport-wrap">
      <div className="transport">
        <button
          className="play-button"
          onClick={() => void controller.toggle()}
          aria-label={playing ? 'Pause' : 'Play'}
          title="Play / pause (Space)"
        >
          {playing ? '❚❚' : '▶'}
        </button>
        <button className="ghost" onClick={() => void controller.seek(0)} title="Back to start">
          ⏮
        </button>
        <span className="time">{formatTime(shown)}</span>
        <input
          className="seek"
          type="range"
          min={0}
          max={controller.duration}
          step={0.01}
          value={shown}
          onChange={(event) => setScrub(Number(event.target.value))}
          onPointerUp={commitScrub}
          onKeyUp={commitScrub}
          aria-label="Seek"
        />
        <span className="time">{formatTime(controller.duration)}</span>
      </div>
      {analysis && (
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
          ) : (
            <span className="muted small">Before the first beat</span>
          )}
        </div>
      )}
    </div>
  )
}
