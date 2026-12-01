// Ties the stretch player, the metronome and the practice tools to one Timeline.
// The UI talks only to this class.
//
// Every change (play, seek, speed, pitch, loop, trainer step) becomes a Timeline segment
// that is sent to the stretch worklet and given to the metronome, so audio, clicks and the
// playhead can never disagree.

import { computeCountIn, SongBeatGrid, type BeatAnalysis } from './beats'
import { Metronome, type TimedClick } from './Metronome'
import type { StretchPlayer } from './StretchPlayer'
import { Timeline, type Segment } from './timeline'
import { clampSpeed, speedAfterLoops, trainerStatus, type TrainerConfig, type TrainerStatus } from './trainer'

// Extra margin on top of the stretcher's latency when scheduling a change "now".
const SCHEDULE_MARGIN_SEC = 0.03
// Trainer steps are scheduled this long before the loop wraps, so they start exactly at A.
const STEP_LOOKAHEAD_SEC = 0.25
const TICK_MS = 40
// If the stretch engine sends no progress for this long while playing, it has stopped.
const STALL_MS = 1500
// Shortest loop we allow (shorter loops are almost always a mis-click).
export const MIN_LOOP_SEC = 0.25

export interface LoopRegion {
  start: number
  end: number
}

export class PracticeController {
  readonly player: StretchPlayer
  readonly metronome: Metronome
  readonly timeline = new Timeline()
  analysis: BeatAnalysis | null = null
  countInBars = 0
  // Set when the audio engine stops working, so the UI can say so instead of going silent.
  engineError: string | null = null

  // Percent (25..150) and semitones (-12..12).
  private speedPercent = 100
  private pitch = 0
  private loop: LoopRegion | null = null
  private loopOn = false
  private trainer: TrainerConfig | null = null
  // Loops finished since the trainer started, not counting the current segment.
  private loopsBefore = 0
  // Only segments starting at or after this context time count towards the trainer.
  private countFrom = 0
  // A trainer step queued for the next loop wrap: when it starts, and the loops banked for it.
  private stepAt = 0
  private stepBanked = 0
  private lastLoops = -1
  private playing = false
  private playStartCtx = 0
  private timer: number | undefined
  private listeners = new Set<() => void>()
  private version = 0

  constructor(player: StretchPlayer) {
    this.player = player
    this.metronome = new Metronome(player.ctx)
    this.timeline.park(0)
  }

  // --- state for the UI (useSyncExternalStore) -------------------------------------

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getVersion = (): number => this.version

  private emit(): void {
    this.version += 1
    for (const listener of this.listeners) {
      listener()
    }
  }

  get duration(): number {
    return this.player.duration
  }

  get isPlaying(): boolean {
    return this.playing
  }

  get isCountingIn(): boolean {
    return this.playing && this.player.ctx.currentTime < this.playStartCtx
  }

  get currentTime(): number {
    const position = this.timeline.positionAt(this.player.ctx.currentTime)
    return Math.min(position, this.duration)
  }

  // Song position coming out of the speakers right now. currentTime is what the engine is
  // rendering, which is ahead of the speakers by the output latency. Visuals use this one.
  get heardTime(): number {
    const ctx = this.player.ctx
    const delay = (ctx.outputLatency || 0) + (ctx.baseLatency || 0)
    const position = this.timeline.positionAt(ctx.currentTime - delay)
    return Math.min(Math.max(position, 0), this.duration)
  }

  get speed(): number {
    return this.speedPercent
  }

  get semitones(): number {
    return this.pitch
  }

  get loopRegion(): LoopRegion | null {
    return this.loop
  }

  get loopEnabled(): boolean {
    return this.loopOn && this.loop !== null
  }

  get trainerConfig(): TrainerConfig | null {
    return this.trainer
  }

  get trainerStatus(): TrainerStatus | null {
    if (!this.trainer) {
      return null
    }
    return trainerStatus(this.trainer, this.loopsDone())
  }

  setAnalysis(analysis: BeatAnalysis | null): void {
    this.analysis = analysis
    this.metronome.setGrid(analysis ? new SongBeatGrid(analysis.beats, analysis.downbeats) : null)
  }

  // --- transport ---------------------------------------------------------------------

  async play(withCountIn = true): Promise<void> {
    if (this.playing) {
      return
    }
    const ctx = this.player.ctx
    this.engineError = null
    if (ctx.state !== 'running') {
      await ctx.resume()
    }
    let position = this.timeline.positionAt(ctx.currentTime)
    if (position >= this.duration - 0.05) {
      position = 0
    }
    if (this.loopEnabled && this.loop && (position < this.loop.start || position >= this.loop.end)) {
      position = this.loop.start
    }

    const rate = this.speedPercent / 100
    const countIn = computeCountIn(this.analysis, position, withCountIn ? this.countInBars : 0)
    const start = ctx.currentTime + this.player.latency + SCHEDULE_MARGIN_SEC + countIn.preRoll / rate
    const seg = this.makeSegment(start, position)
    this.player.schedule(seg, this.pitch)
    this.timeline.push(seg, ctx.currentTime)

    const clicks: TimedClick[] = countIn.beats.map((beat) => ({
      ctx: start + (beat.time - position) / rate,
      accent: beat.accent,
    }))
    this.metronome.follow(this.timeline, start, clicks)
    this.playStartCtx = start
    this.playing = true
    this.startTicking()
    this.emit()
  }

  pause(): void {
    if (!this.playing) {
      return
    }
    const now = this.player.ctx.currentTime
    const position = Math.min(this.timeline.positionAt(now), this.duration)
    this.countLoopsUntil(now)
    if (now < this.stepAt) {
      this.loopsBefore -= this.stepBanked
      this.stepAt = 0
    }
    this.player.schedule({ ...this.makeSegment(now, position), active: false }, this.pitch)
    this.timeline.park(position)
    this.metronome.stop()
    this.playing = false
    this.stopTicking()
    this.emit()
  }

  async toggle(): Promise<void> {
    if (this.playing) {
      this.pause()
      return
    }
    await this.play()
  }

  // Seeking while playing continues straight away (no count-in mid-song).
  seek(seconds: number): void {
    const position = Math.min(Math.max(seconds, 0), this.duration)
    if (!this.playing) {
      this.timeline.park(position)
      this.emit()
      return
    }
    this.applyNow(position)
  }

  // --- speed and pitch ----------------------------------------------------------------

  // A manual speed change takes over from the speed trainer.
  setSpeed(percent: number): void {
    const next = clampSpeed(percent)
    if (next === this.speedPercent) {
      return
    }
    this.trainer = null
    this.speedPercent = next
    if (this.playing) {
      this.applyNow()
    }
    this.emit()
  }

  setSemitones(semitones: number): void {
    const next = Math.max(-12, Math.min(12, Math.round(semitones)))
    if (next === this.pitch) {
      return
    }
    this.pitch = next
    if (this.playing) {
      this.applyNow()
    }
    this.emit()
  }

  // --- A-B loop -----------------------------------------------------------------------

  setLoop(region: LoopRegion | null, enable = true): void {
    if (region) {
      const start = Math.max(0, Math.min(region.start, region.end))
      const end = Math.min(this.duration, Math.max(region.start, region.end))
      this.loop = end - start >= MIN_LOOP_SEC ? { start, end } : null
    } else {
      this.loop = null
    }
    this.loopOn = this.loop !== null && enable
    this.afterLoopChange()
  }

  setLoopEnabled(enabled: boolean): void {
    this.loopOn = enabled && this.loop !== null
    this.afterLoopChange()
  }

  toggleLoop(): void {
    this.setLoopEnabled(!this.loopOn)
  }

  private afterLoopChange(): void {
    if (!this.loopEnabled) {
      this.trainer = null
    }
    if (this.playing) {
      const now = this.player.ctx.currentTime
      let position = this.timeline.positionAt(now + this.player.latency + SCHEDULE_MARGIN_SEC)
      // Turning the loop on while past B would never loop; jump to A instead.
      if (this.loopEnabled && this.loop && position >= this.loop.end) {
        position = this.loop.start
      }
      this.applyNow(position)
    }
    this.emit()
  }

  // --- speed trainer ------------------------------------------------------------------

  startTrainer(config: TrainerConfig): void {
    if (!this.loopEnabled) {
      return
    }
    this.trainer = null
    this.speedPercent = clampSpeed(config.start)
    this.countFrom = 0
    if (this.playing) {
      // Restart the loop at A at the start speed; counting begins with that pass.
      this.countFrom = this.applyNow(this.loop!.start)
    }
    this.trainer = { ...config }
    this.loopsBefore = 0
    this.lastLoops = -1
    this.emit()
  }

  stopTrainer(): void {
    this.trainer = null
    this.emit()
  }

  // --- internals ----------------------------------------------------------------------

  private makeSegment(ctx: number, input: number): Segment {
    const loop = this.loopEnabled && this.loop ? this.loop : null
    return {
      ctx,
      input,
      rate: this.speedPercent / 100,
      active: true,
      loopStart: loop ? loop.start : 0,
      loopEnd: loop ? loop.end : 0,
    }
  }

  // Apply the current settings one stretcher-latency from now. Returns when they start.
  private applyNow(position?: number): number {
    const now = this.player.ctx.currentTime
    const at = Math.max(now + this.player.latency + SCHEDULE_MARGIN_SEC, this.playStartCtx)
    // This change replaces a queued trainer step (the stretcher drops it too), so un-bank it.
    if (now < this.stepAt) {
      this.loopsBefore -= this.stepBanked
      this.stepAt = 0
    }
    const input = position ?? this.timeline.positionAt(at)
    this.countLoopsUntil(at)
    const seg = this.makeSegment(at, input)
    this.player.schedule(seg, this.pitch)
    this.timeline.push(seg, now)
    this.metronome.retime(at)
    return at
  }

  private loopsDone(): number {
    const now = this.player.ctx.currentTime
    // A queued step already banked the wrap that hasn't happened yet.
    if (now < this.stepAt) {
      return this.loopsBefore - 1
    }
    return this.loopsBefore + this.countedWraps(now)
  }

  // Wraps of the segment playing at `time`, if that segment counts for the trainer.
  private countedWraps(time: number): number {
    const seg = this.timeline.segmentAt(time)
    if (!seg || seg.ctx < this.countFrom) {
      return 0
    }
    return this.timeline.wrapsInSegment(time)
  }

  // Bank the loops finished in the current segment before it is replaced at `time`.
  private countLoopsUntil(time: number): void {
    if (this.trainer) {
      this.loopsBefore += this.countedWraps(time)
    }
  }

  private startTicking(): void {
    this.stopTicking()
    this.timer = window.setInterval(this.tick, TICK_MS)
  }

  private stopTicking(): void {
    window.clearInterval(this.timer)
    this.timer = undefined
  }

  private tick = (): void => {
    if (!this.playing) {
      return
    }
    const now = this.player.ctx.currentTime

    // Watchdog: a crashed AudioWorklet just outputs silence, with no error event in Chrome.
    if (now > this.playStartCtx + 0.5 && this.player.progressAgeMs() > STALL_MS) {
      this.engineError =
        'The audio engine stopped responding, so playback was paused. Reload the page to try again. ' +
        'If it keeps happening, open the browser console (F12) and share any errors.'
      this.pause()
      return
    }

    // End of the song (no loop): stop and go back to the start.
    if (!this.loopEnabled && now > this.playStartCtx && this.timeline.positionAt(now) >= this.duration) {
      this.pause()
      this.timeline.park(0)
      this.emit()
      return
    }

    if (this.trainer && this.loopEnabled && this.loop) {
      this.trainerTick(now)
    }

    // Let the UI show loop counts as they happen.
    const loops = this.loopsDone()
    if (loops !== this.lastLoops) {
      this.lastLoops = loops
      this.emit()
    }
  }

  private trainerTick(now: number): void {
    const trainer = this.trainer!
    const loop = this.loop!
    if (now < this.stepAt) {
      return
    }
    const wrapAt = this.timeline.nextWrapAfter(now)
    if (wrapAt === null) {
      return
    }
    const loopsAtWrap = this.loopsDone() + 1
    const nextSpeed = speedAfterLoops(trainer, loopsAtWrap)
    if (nextSpeed === this.speedPercent) {
      return
    }
    const timeLeft = wrapAt - now
    const minLead = this.player.latency + SCHEDULE_MARGIN_SEC
    if (timeLeft > STEP_LOOKAHEAD_SEC + minLead || timeLeft < minLead) {
      return
    }
    // Schedule the faster speed to begin exactly at the wrap, so the next pass starts at A
    // already at the new speed. Bank the loops of this segment including that wrap.
    this.stepBanked = this.countedWraps(wrapAt + 1e-6)
    this.loopsBefore += this.stepBanked
    this.stepAt = wrapAt
    this.speedPercent = nextSpeed
    const seg = this.makeSegment(wrapAt, loop.start)
    this.player.schedule(seg, this.pitch)
    this.timeline.push(seg, now)
    this.metronome.retime(wrapAt)
    this.emit()
  }

  async dispose(): Promise<void> {
    this.stopTicking()
    this.listeners.clear()
    this.metronome.dispose()
    await this.player.dispose()
  }
}
