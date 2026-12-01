import { useEffect, useState } from 'react'
import type { Song } from '../api/types'
import { effectiveGains, initialMixer, sliderToGain, type MixerState } from '../audio/mixer'
import { useStemPlayer } from '../hooks/useStemPlayer'
import { formatPercent } from '../utils/format'
import { Mixer } from './Mixer'
import { Transport } from './Transport'

const DEFAULT_MASTER = 90

export function Player({ song }: { song: Song }) {
  const { player, progress, label, error } = useStemPlayer(song)
  const names = song.stems.map((stem) => stem.name)
  const [mixer, setMixer] = useState<MixerState>(() => initialMixer(names))
  const [master, setMaster] = useState(DEFAULT_MASTER)

  useEffect(() => {
    setMixer(initialMixer(names))
  }, [song.id])

  useEffect(() => {
    player?.setGains(effectiveGains(mixer))
  }, [player, mixer])

  useEffect(() => {
    player?.setMasterVolume(sliderToGain(master))
  }, [player, master])

  // Space = play/pause anywhere on the page, except while typing.
  useEffect(() => {
    if (!player) {
      return
    }
    const isTyping = (target: EventTarget | null) => {
      const el = target as HTMLElement | null
      if (!el) {
        return false
      }
      const typingInput = el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'text'
      return typingInput || el.tagName === 'TEXTAREA' || el.isContentEditable
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || isTyping(event.target)) {
        return
      }
      // Stops a focused button from also being "clicked" by the space bar.
      event.preventDefault()
      if (!event.repeat) {
        void player.toggle()
      }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space' && !isTyping(event.target)) {
        event.preventDefault()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [player])

  if (error) {
    return <p className="panel error">{error}</p>
  }

  if (!player) {
    return (
      <div className="panel loading">
        <p>
          {label}… {formatPercent(progress)}
        </p>
        <div className="bar large">
          <div className="bar-fill" style={{ width: formatPercent(progress) }} />
        </div>
      </div>
    )
  }

  return (
    <div className="player">
      <Transport player={player} />
      <Mixer
        names={names}
        mixer={mixer}
        onChange={setMixer}
        onReset={() => setMixer(initialMixer(names))}
        masterVolume={master}
        onMasterVolume={setMaster}
      />
      <p className="muted small hint">Space: play / pause</p>
    </div>
  )
}
