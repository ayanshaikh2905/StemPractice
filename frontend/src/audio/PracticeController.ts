// Ties the stem player and the metronome together so they always share one timeline.
// The UI talks only to this class; Phase 3 adds speed, loops and the speed trainer here.

import { computeCountIn, SongBeatGrid, type BeatAnalysis } from './beats'
import { Metronome } from './Metronome'
import type { StemPlayer } from './StemPlayer'

export class PracticeController {
  readonly player: StemPlayer
  readonly metronome: Metronome
  analysis: BeatAnalysis | null = null
  countInBars = 0
  onEnded: (() => void) | null = null

  constructor(player: StemPlayer) {
    this.player = player
    this.metronome = new Metronome(player.ctx)
    player.onEnded = () => {
      this.metronome.stop()
      this.onEnded?.()
    }
  }

  setAnalysis(analysis: BeatAnalysis | null): void {
    this.analysis = analysis
    const grid = analysis ? new SongBeatGrid(analysis.beats, analysis.downbeats) : null
    this.metronome.setGrid(grid)
  }

  get isPlaying(): boolean {
    return this.player.isPlaying
  }

  get currentTime(): number {
    return this.player.currentTime
  }

  get duration(): number {
    return this.player.duration
  }

  async play(withCountIn = true): Promise<void> {
    if (this.player.isPlaying) {
      return
    }
    const position = this.player.currentTime >= this.player.duration ? 0 : this.player.currentTime
    const bars = withCountIn ? this.countInBars : 0
    const countIn = computeCountIn(this.analysis, position, bars)
    const anchor = await this.player.play(countIn.preRoll)
    this.metronome.start(anchor.ctxTime, anchor.songTime, 1, countIn.beats)
  }

  pause(): void {
    this.player.pause()
    this.metronome.stop()
  }

  async toggle(): Promise<void> {
    if (this.player.isPlaying) {
      this.pause()
      return
    }
    await this.play()
  }

  // Seeking while playing continues straight away (no count-in mid-song).
  async seek(seconds: number): Promise<void> {
    const wasPlaying = this.player.isPlaying
    this.metronome.stop()
    this.player.setPosition(seconds)
    if (wasPlaying) {
      await this.play(false)
    }
  }

  async dispose(): Promise<void> {
    this.metronome.dispose()
    await this.player.dispose()
  }
}
