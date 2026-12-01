import { isAudible, setVolume, toggleMute, toggleSolo, type MixerState } from '../audio/mixer'
import { stemColor, stemLabel } from '../utils/format'

interface Props {
  names: string[]
  mixer: MixerState
  onChange: (next: MixerState) => void
  onReset: () => void
  masterVolume: number
  onMasterVolume: (value: number) => void
}

export function Mixer({ names, mixer, onChange, onReset, masterVolume, onMasterVolume }: Props) {
  return (
    <section className="panel mixer">
      <header className="mixer-header">
        <h3>Mixer</h3>
        <button className="ghost small" onClick={onReset}>
          Reset
        </button>
      </header>
      <ul className="channels">
        {names.map((name) => {
          const channel = mixer[name]
          if (!channel) {
            return null
          }
          const audible = isAudible(name, mixer)
          return (
            <li key={name} className={`channel${audible ? '' : ' silent'}`} style={{ ['--stem' as string]: stemColor(name) }}>
              <span className="channel-name">
                <span className="dot" />
                {stemLabel(name)}
              </span>
              <button
                className={`toggle mute${channel.muted ? ' on' : ''}`}
                onClick={() => onChange(toggleMute(mixer, name))}
                aria-pressed={channel.muted}
                title={`Mute ${name}`}
              >
                M
              </button>
              <button
                className={`toggle solo${channel.soloed ? ' on' : ''}`}
                onClick={() => onChange(toggleSolo(mixer, name))}
                aria-pressed={channel.soloed}
                title={`Solo ${name}`}
              >
                S
              </button>
              <input
                type="range"
                min={0}
                max={100}
                value={channel.volume}
                onChange={(event) => onChange(setVolume(mixer, name, Number(event.target.value)))}
                aria-label={`${name} volume`}
              />
              <span className="value">{channel.volume}</span>
            </li>
          )
        })}
        <li className="channel master">
          <span className="channel-name">Master</span>
          <span />
          <span />
          <input
            type="range"
            min={0}
            max={100}
            value={masterVolume}
            onChange={(event) => onMasterVolume(Number(event.target.value))}
            aria-label="Master volume"
          />
          <span className="value">{masterVolume}</span>
        </li>
      </ul>
    </section>
  )
}
