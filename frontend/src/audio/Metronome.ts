// Lookahead metronome ("A Tale of Two Clocks"): a coarse JS timer wakes up often, and every
// click is scheduled on the AudioContext clock, which is sample-accurate. Timer jitter only
// changes *when we schedule*, never *when the click sounds*.

import type { Beat, BeatGrid } from './beats'

export type ClickSound = 'click' | 'woodblock' | 'beep'

export const CLICK_SOUNDS: { value: ClickSound; label: string }[] = [
  { value: 'click', label: 'Click' },
  { value: 'woodblock', label: 'Woodblock' },
  { value: 'beep', label: 'Beep' },
]

const WAKE_MS = 25
const LOOKAHEAD_SEC = 0.15
// Background tabs throttle timers to ~1 s, so look further ahead when hidden.
const HIDDEN_LOOKAHEAD_SEC = 1.6

interface Voice {
  type: OscillatorType
  freq: number
  accentFreq: number
  decay: number
  // Pitch drop gives the woodblock its knock.
  pitchDrop: number
}

const VOICES: Record<ClickSound, Voice> = {
  click: { type: 'square', freq: 1600, accentFreq: 2400, decay: 0.025, pitchDrop: 1 },
  woodblock: { type: 'sine', freq: 950, accentFreq: 1400, decay: 0.06, pitchDrop: 0.85 },
  beep: { type: 'sine', freq: 880, accentFreq: 1320, decay: 0.09, pitchDrop: 1 },
}

export class Metronome {
  readonly ctx: AudioContext
  enabled = true
  sound: ClickSound = 'woodblock'
  // Shifts every click (positive = later). Fixes output latency by ear.
  offsetSec = 0

  private output: GainNode
  private grid: BeatGrid | null = null
  private timer: number | undefined
  private running = false
  private scheduled: { osc: OscillatorNode; end: number }[] = []
  // Timeline mapping: song time `anchorSong` plays at context time `anchorCtx`.
  private anchorCtx = 0
  private anchorSong = 0
  private rate = 1
  // Song time from which the next tick looks for beats.
  private nextFrom = 0

  constructor(ctx: AudioContext) {
    this.ctx = ctx
    this.output = ctx.createGain()
    this.output.connect(ctx.destination)
  }

  setGrid(grid: BeatGrid | null): void {
    this.grid = grid
  }

  setVolume(value: number): void {
    this.output.gain.setTargetAtTime(value, this.ctx.currentTime, 0.015)
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled
    if (!enabled) {
      this.cancelScheduled()
    }
  }

  get isRunning(): boolean {
    return this.running
  }

  // Start clicking along with a timeline. `countIn` clicks play even when the metronome is off.
  start(anchorCtx: number, anchorSong: number, rate = 1, countIn: Beat[] = []): void {
    this.stop()
    this.anchorCtx = anchorCtx
    this.anchorSong = anchorSong
    this.rate = rate
    this.nextFrom = anchorSong
    for (const beat of countIn) {
      this.scheduleClick(this.ctxTimeOf(beat.time), beat.accent)
    }
    this.running = true
    this.tick()
  }

  stop(): void {
    this.running = false
    window.clearTimeout(this.timer)
    this.timer = undefined
    this.cancelScheduled()
  }

  dispose(): void {
    this.stop()
    this.output.disconnect()
  }

  // Play one click now (used for a preview when changing the sound).
  preview(accent = true): void {
    this.scheduleClick(this.ctx.currentTime + 0.02, accent)
  }

  private ctxTimeOf(songTime: number): number {
    return this.anchorCtx + (songTime - this.anchorSong) / this.rate + this.offsetSec
  }

  private tick = (): void => {
    if (!this.running) {
      return
    }
    const lookahead = document.hidden ? HIDDEN_LOOKAHEAD_SEC : LOOKAHEAD_SEC
    const horizonCtx = this.ctx.currentTime + lookahead
    const horizonSong = this.anchorSong + (horizonCtx - this.offsetSec - this.anchorCtx) * this.rate

    if (horizonSong > this.nextFrom) {
      if (this.enabled && this.grid) {
        for (const beat of this.grid.between(this.nextFrom, horizonSong)) {
          const at = this.ctxTimeOf(beat.time)
          // Skip clicks already in the past (e.g. after a negative offset change).
          if (at >= this.ctx.currentTime) {
            this.scheduleClick(at, beat.accent)
          }
        }
      }
      this.nextFrom = horizonSong
    }
    this.pruneFinished()
    this.timer = window.setTimeout(this.tick, WAKE_MS)
  }

  private scheduleClick(at: number, accent: boolean): void {
    const voice = VOICES[this.sound]
    const osc = this.ctx.createOscillator()
    const env = this.ctx.createGain()
    const freq = accent ? voice.accentFreq : voice.freq
    const peak = accent ? 1.0 : 0.55

    osc.type = voice.type
    osc.frequency.setValueAtTime(freq, at)
    osc.frequency.exponentialRampToValueAtTime(freq * voice.pitchDrop, at + voice.decay)
    // Fast attack and exponential decay make a short percussive tick without clicks of its own.
    env.gain.setValueAtTime(0.0001, at)
    env.gain.exponentialRampToValueAtTime(peak, at + 0.002)
    env.gain.exponentialRampToValueAtTime(0.0001, at + voice.decay)

    osc.connect(env)
    env.connect(this.output)
    osc.start(at)
    osc.stop(at + voice.decay + 0.01)
    osc.onended = () => env.disconnect()
    this.scheduled.push({ osc, end: at + voice.decay + 0.01 })
  }

  private pruneFinished(): void {
    const now = this.ctx.currentTime
    this.scheduled = this.scheduled.filter((click) => click.end > now)
  }

  private cancelScheduled(): void {
    for (const click of this.scheduled) {
      try {
        click.osc.stop()
      } catch {
        // Already stopped.
      }
    }
    this.scheduled = []
  }
}
