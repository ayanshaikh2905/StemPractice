// Lookahead metronome ("A Tale of Two Clocks"): a coarse JS timer wakes up often, and every
// click is scheduled on the AudioContext clock, which is sample-accurate. Timer jitter only
// changes *when we schedule*, never *when the click sounds*.
//
// Clicks come from a BeatGrid (song positions) mapped to context time through a Timeline,
// the same model the player uses, so speed changes and A-B loops are followed for free.

import type { BeatGrid } from './beats'
import type { Timeline } from './timeline'

export type ClickSound = 'click' | 'woodblock' | 'beep'

export const CLICK_SOUNDS: { value: ClickSound; label: string }[] = [
  { value: 'click', label: 'Click' },
  { value: 'woodblock', label: 'Woodblock' },
  { value: 'beep', label: 'Beep' },
]

// A click already placed on the context clock (used for the count-in).
export interface TimedClick {
  ctx: number
  accent: boolean
}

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

interface ScheduledClick {
  osc: OscillatorNode
  // Timeline time of the beat (before the offset nudge), used to cancel after a change.
  beatCtx: number
  end: number
}

export class Metronome {
  readonly ctx: AudioContext
  enabled = true
  sound: ClickSound = 'woodblock'
  // Shifts every click (positive = later). Fixes output latency by ear.
  offsetSec = 0

  private output: GainNode
  private grid: BeatGrid | null = null
  private timeline: Timeline | null = null
  private timer: number | undefined
  private running = false
  private scheduled: ScheduledClick[] = []
  // Context time up to which beats have been scheduled.
  private scheduledUntil = 0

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
      this.cancelFrom(-Infinity)
    }
  }

  get isRunning(): boolean {
    return this.running
  }

  // Click along with `timeline` from context time `from`. Count-in clicks play even when
  // the metronome itself is switched off.
  follow(timeline: Timeline, from: number, countIn: TimedClick[] = []): void {
    this.stop()
    this.timeline = timeline
    this.scheduledUntil = from
    for (const click of countIn) {
      this.scheduleClick(click.ctx, click.ctx + this.offsetSec, click.accent)
    }
    this.running = true
    this.tick()
  }

  // The timeline changed from context time `from` (speed change, seek, loop step):
  // drop clicks already placed after it and schedule again with the new mapping.
  retime(from: number): void {
    if (!this.running) {
      return
    }
    this.cancelFrom(from)
    this.scheduledUntil = Math.min(this.scheduledUntil, from)
  }

  stop(): void {
    this.running = false
    window.clearTimeout(this.timer)
    this.timer = undefined
    this.cancelFrom(-Infinity)
  }

  dispose(): void {
    this.stop()
    this.output.disconnect()
  }

  // One click now (preview when choosing a sound).
  preview(accent = true): void {
    const at = this.ctx.currentTime + 0.02
    this.scheduleClick(at, at, accent)
  }

  private tick = (): void => {
    if (!this.running || !this.timeline) {
      return
    }
    const lookahead = document.hidden ? HIDDEN_LOOKAHEAD_SEC : LOOKAHEAD_SEC
    // Clicks sound at beat time + offset, so look that much less far on the timeline.
    const horizon = this.ctx.currentTime + lookahead - this.offsetSec
    if (horizon > this.scheduledUntil) {
      if (this.enabled && this.grid) {
        for (const piece of this.timeline.pieces(this.scheduledUntil, horizon)) {
          const songEnd = piece.songStart + (piece.ctxEnd - piece.ctxStart) * piece.rate
          for (const beat of this.grid.between(piece.songStart, songEnd)) {
            const beatCtx = piece.ctxStart + (beat.time - piece.songStart) / piece.rate
            const at = beatCtx + this.offsetSec
            // Skip clicks already in the past (e.g. right after a negative offset change).
            if (at >= this.ctx.currentTime) {
              this.scheduleClick(beatCtx, at, beat.accent)
            }
          }
        }
      }
      this.scheduledUntil = horizon
    }
    const now = this.ctx.currentTime
    this.scheduled = this.scheduled.filter((click) => click.end > now)
    this.timer = window.setTimeout(this.tick, WAKE_MS)
  }

  private scheduleClick(beatCtx: number, at: number, accent: boolean): void {
    const voice = VOICES[this.sound]
    const osc = this.ctx.createOscillator()
    const env = this.ctx.createGain()
    const freq = accent ? voice.accentFreq : voice.freq
    const peak = accent ? 1.0 : 0.55

    osc.type = voice.type
    osc.frequency.setValueAtTime(freq, at)
    osc.frequency.exponentialRampToValueAtTime(freq * voice.pitchDrop, at + voice.decay)
    // Fast attack and exponential decay: a short percussive tick with no click of its own.
    env.gain.setValueAtTime(0.0001, at)
    env.gain.exponentialRampToValueAtTime(peak, at + 0.002)
    env.gain.exponentialRampToValueAtTime(0.0001, at + voice.decay)

    osc.connect(env)
    env.connect(this.output)
    osc.start(at)
    osc.stop(at + voice.decay + 0.01)
    osc.onended = () => env.disconnect()
    this.scheduled.push({ osc, beatCtx, end: at + voice.decay + 0.01 })
  }

  private cancelFrom(beatCtx: number): void {
    const keep: ScheduledClick[] = []
    for (const click of this.scheduled) {
      if (click.beatCtx >= beatCtx) {
        try {
          click.osc.stop()
        } catch {
          // Already stopped.
        }
      } else {
        keep.push(click)
      }
    }
    this.scheduled = keep
  }
}
