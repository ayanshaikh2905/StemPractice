// Pure mixer logic, kept apart from Web Audio so it can be unit tested.

export interface ChannelState {
  // Slider position 0..100.
  volume: number
  muted: boolean
  soloed: boolean
}

export type MixerState = Record<string, ChannelState>

export const DEFAULT_CHANNEL: ChannelState = { volume: 80, muted: false, soloed: false }

export function initialMixer(names: string[]): MixerState {
  const state: MixerState = {}
  for (const name of names) {
    state[name] = { ...DEFAULT_CHANNEL }
  }
  return state
}

// Squared curve so the slider feels even to the ear (linear gain bunches up at the top).
export function sliderToGain(volume: number): number {
  const clamped = Math.min(Math.max(volume, 0), 100)
  const unit = clamped / 100
  return unit * unit
}

export function isAudible(name: string, mixer: MixerState): boolean {
  const channel = mixer[name]
  if (!channel || channel.muted) {
    return false
  }
  const anySolo = Object.values(mixer).some((c) => c.soloed)
  if (anySolo) {
    return channel.soloed
  }
  return true
}

export function effectiveGains(mixer: MixerState): Record<string, number> {
  const gains: Record<string, number> = {}
  for (const [name, channel] of Object.entries(mixer)) {
    gains[name] = isAudible(name, mixer) ? sliderToGain(channel.volume) : 0
  }
  return gains
}

export function toggleMute(mixer: MixerState, name: string): MixerState {
  const channel = mixer[name]
  return { ...mixer, [name]: { ...channel, muted: !channel.muted } }
}

export function toggleSolo(mixer: MixerState, name: string): MixerState {
  const channel = mixer[name]
  // Soloing a muted channel should make it heard, so clear its mute.
  const soloed = !channel.soloed
  const muted = soloed ? false : channel.muted
  return { ...mixer, [name]: { ...channel, soloed, muted } }
}

export function setVolume(mixer: MixerState, name: string, volume: number): MixerState {
  return { ...mixer, [name]: { ...mixer[name], volume } }
}
