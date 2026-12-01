import { useEffect, useRef } from 'react'
import { DEFAULT_CHANNEL, isAudible, setVolume, toggleMute, toggleSolo, type MixerState } from '../audio/mixer'
import type { PracticeController } from '../audio/PracticeController'
import { Follower, faderDb } from '../audio/visuals'
import { stemColor, stemLabel } from '../utils/format'
import { Fader } from './controls'
import { ResetIcon } from './icons'

interface Props {
  controller: PracticeController
  names: string[]
  mixer: MixerState
  onChange: (next: MixerState) => void
  onReset: () => void
  masterVolume: number
  onMasterVolume: (value: number) => void
}

export const DEFAULT_MASTER = 90

// Live level meters, updated straight on the DOM every frame (no React re-render).
function useMeters(controller: PracticeController, count: number) {
  const refs = useRef<(HTMLDivElement | null)[]>([])

  useEffect(() => {
    const followers = Array.from({ length: count }, () => new Follower(0.01, 0.3))
    const levels = new Float32Array(count)
    let last = performance.now()
    let frame = 0
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.1)
      last = now
      if (controller.isPlaying) {
        controller.player.readLevels(levels)
      } else {
        levels.fill(0)
      }
      for (let i = 0; i < count; i++) {
        const value = followers[i].update(levels[i], dt)
        const el = refs.current[i]
        if (el) {
          el.style.transform = `scaleY(${value.toFixed(3)})`
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [controller, count])

  return (index: number) => (el: HTMLDivElement | null) => {
    refs.current[index] = el
  }
}

function Meter({ meterRef }: { meterRef: (el: HTMLDivElement | null) => void }) {
  return (
    <div className="meter" aria-hidden="true">
      <div className="meter-fill" ref={meterRef} />
    </div>
  )
}

export function Mixer({ controller, names, mixer, onChange, onReset, masterVolume, onMasterVolume }: Props) {
  const meterRef = useMeters(controller, names.length + 1)
  const anySolo = names.some((name) => mixer[name]?.soloed)

  return (
    <section className="panel mixer">
      <header className="panel-header">
        <h3 className="panel-title">Mixer</h3>
        <span className="panel-note">{anySolo ? 'Solo active' : 'Mute your part to play along'}</span>
        <button className="button ghost small" onClick={onReset} title="Reset all faders">
          <ResetIcon size={14} />
          Reset
        </button>
      </header>
      <div className="strips">
        {names.map((name, index) => {
          const channel = mixer[name]
          if (!channel) {
            return null
          }
          const audible = isAudible(name, mixer)
          return (
            <div key={name} className={`strip${audible ? '' : ' silent'}`} style={{ ['--stem' as string]: stemColor(name) }}>
              <span className="strip-name">
                <span className="dot" />
                {stemLabel(name)}
              </span>
              <Fader
                value={channel.volume}
                onChange={(volume) => onChange(setVolume(mixer, name, volume))}
                label={`${stemLabel(name)} volume`}
                valueText={`${faderDb(channel.volume)} dB`}
                defaultValue={DEFAULT_CHANNEL.volume}
                color={stemColor(name)}
                dimmed={!audible}
              >
                <Meter meterRef={meterRef(index)} />
              </Fader>
              <span className="strip-db">{faderDb(channel.volume)}</span>
              <div className="strip-buttons">
                <button
                  className={`ms mute${channel.muted ? ' on' : ''}`}
                  onClick={() => onChange(toggleMute(mixer, name))}
                  aria-pressed={channel.muted}
                  title={`Mute ${name}`}
                >
                  M
                </button>
                <button
                  className={`ms solo${channel.soloed ? ' on' : ''}`}
                  onClick={() => onChange(toggleSolo(mixer, name))}
                  aria-pressed={channel.soloed}
                  title={`Solo ${name}`}
                >
                  S
                </button>
              </div>
            </div>
          )
        })}
        <div className="strip master" style={{ ['--stem' as string]: '#ffffff' }}>
          <span className="strip-name">Master</span>
          <Fader
            value={masterVolume}
            onChange={onMasterVolume}
            label="Master volume"
            valueText={`${faderDb(masterVolume)} dB`}
            defaultValue={DEFAULT_MASTER}
            color="#ffffff"
          >
            <Meter meterRef={meterRef(names.length)} />
          </Fader>
          <span className="strip-db">{faderDb(masterVolume)}</span>
          <div className="strip-buttons" />
        </div>
      </div>
    </section>
  )
}
