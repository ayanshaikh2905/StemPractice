import { useEffect, useState } from 'react'
import type { StemPlayer } from '../audio/StemPlayer'
import { formatTime } from '../utils/format'

interface Props {
  player: StemPlayer
}

export function Transport({ player }: Props) {
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  // While dragging the slider, show the drag position instead of the playhead.
  const [scrub, setScrub] = useState<number | null>(null)

  // Own animation loop so only this component re-renders 60 times a second.
  useEffect(() => {
    let frame = 0
    const tick = () => {
      setTime(player.currentTime)
      setPlaying(player.isPlaying)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [player])

  const commitScrub = () => {
    if (scrub !== null) {
      void player.seek(scrub)
      setScrub(null)
    }
  }

  const shown = scrub ?? time

  return (
    <div className="transport">
      <button
        className="play-button"
        onClick={() => void player.toggle()}
        aria-label={playing ? 'Pause' : 'Play'}
        title="Play / pause (Space)"
      >
        {playing ? '❚❚' : '▶'}
      </button>
      <button className="ghost" onClick={() => void player.seek(0)} title="Back to start">
        ⏮
      </button>
      <span className="time">{formatTime(shown)}</span>
      <input
        className="seek"
        type="range"
        min={0}
        max={player.duration}
        step={0.01}
        value={shown}
        onChange={(event) => setScrub(Number(event.target.value))}
        onPointerUp={commitScrub}
        onKeyUp={commitScrub}
        aria-label="Seek"
      />
      <span className="time">{formatTime(player.duration)}</span>
    </div>
  )
}
