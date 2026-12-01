// Maths for the beat-reactive background and the mixer meters. No canvas or Web Audio here,
// so it can be unit tested.

import { lowerBound, type BeatAnalysis } from './beats'

export interface BeatPulse {
  // 1 exactly on a beat, fading towards 0 before the next one.
  strength: number
  // Bar starts are drawn harder than the other beats.
  downbeat: boolean
}

const NO_PULSE: BeatPulse = { strength: 0, downbeat: false }
// How quickly a beat's flash fades, in real (wall clock) seconds.
const PULSE_DECAY_SEC = 0.2
// Same slack the beat readout uses when matching beats to downbeats.
const DOWNBEAT_TOLERANCE_SEC = 0.035

// `rate` is the playback speed (0.5 = half speed): at half speed a beat is heard for twice
// as long, so its flash must fade over real time, not song time.
export function beatPulse(analysis: BeatAnalysis | null, songTime: number, rate: number): BeatPulse {
  if (!analysis || analysis.beats.length === 0) {
    return NO_PULSE
  }
  const index = lowerBound(analysis.beats, songTime + 1e-6) - 1
  if (index < 0) {
    return NO_PULSE
  }
  const beat = analysis.beats[index]
  const realAge = (songTime - beat) / Math.max(rate, 0.01)
  const strength = Math.exp(-realAge / PULSE_DECAY_SEC)
  const near = lowerBound(analysis.downbeats, beat - DOWNBEAT_TOLERANCE_SEC)
  const downbeat = near < analysis.downbeats.length && Math.abs(analysis.downbeats[near] - beat) <= DOWNBEAT_TOLERANCE_SEC
  return { strength, downbeat }
}

// Smooths a jumpy value like a VU meter: rises quickly (attack), falls slowly (release).
// Frame-rate independent, so it looks the same at 60 Hz and 144 Hz.
export class Follower {
  value = 0
  private attackSec: number
  private releaseSec: number

  constructor(attackSec: number, releaseSec: number) {
    this.attackSec = attackSec
    this.releaseSec = releaseSec
  }

  update(target: number, dtSec: number): number {
    const tau = target > this.value ? this.attackSec : this.releaseSec
    const k = 1 - Math.exp(-dtSec / Math.max(tau, 1e-4))
    this.value += (target - this.value) * k
    return this.value
  }
}

export function rms(samples: Float32Array): number {
  if (samples.length === 0) {
    return 0
  }
  let sum = 0
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i] * samples[i]
  }
  return Math.sqrt(sum / samples.length)
}

// 0..1 on a decibel scale, so quiet passages still move the meters and waves.
export function levelFromRms(value: number, floorDb = -48): number {
  if (value <= 0) {
    return 0
  }
  const db = 20 * Math.log10(value)
  return Math.min(1, Math.max(0, (db - floorDb) / -floorDb))
}

// Fader position 0..100 as a dB label. The mixer uses a squared gain curve.
export function faderDb(volume: number): string {
  const gain = (Math.min(Math.max(volume, 0), 100) / 100) ** 2
  if (gain <= 0) {
    return '−∞'
  }
  const db = 20 * Math.log10(gain)
  const rounded = Math.abs(db) < 0.05 ? 0 : db
  return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${Math.abs(rounded).toFixed(1)}`
}

// Vertical offset of one background wave at x (0..1 across the screen). A few drifting sines,
// tapered to zero at both edges so every wave meets the others there.
export function waveY(x: number, time: number, seed: number, amplitude: number): number {
  const taper = Math.pow(Math.sin(Math.PI * x), 1.6)
  const a = Math.sin(x * Math.PI * 2 * (1.6 + seed * 0.37) + time * (0.9 + seed * 0.13) + seed * 1.9)
  const b = 0.45 * Math.sin(x * Math.PI * 2 * (3.3 + seed * 0.21) - time * (1.4 + seed * 0.09) + seed * 0.7)
  const c = 0.6 * Math.sin(x * Math.PI * 2 * 0.7 + time * 0.45 + seed * 2.3)
  return ((a + b + c) / 2.05) * amplitude * taper
}
