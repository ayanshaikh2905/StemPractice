// Which song position is heard at which AudioContext time.
//
// This mirrors the stretch worklet's own time map exactly (same arithmetic, same loop
// wrap rule), so the playhead, the metronome and the speed trainer all agree with what
// the speakers play. Verified against the real worklet in stretch.test.ts.

export interface Segment {
  // Context time this segment starts being heard.
  ctx: number
  // Song position heard at `ctx`.
  input: number
  rate: number
  active: boolean
  // Loop region; disabled when loopEnd <= loopStart.
  loopStart: number
  loopEnd: number
}

// A stretch of song time played without a jump, used to schedule metronome clicks.
export interface Piece {
  ctxStart: number
  ctxEnd: number
  songStart: number
  rate: number
}

export function loopLength(seg: Segment): number {
  return seg.loopEnd - seg.loopStart
}

// The worklet subtracts the loop length whenever the position reaches loopEnd.
export function wrapPosition(unwrapped: number, seg: Segment): number {
  const length = loopLength(seg)
  if (length <= 0 || unwrapped < seg.loopEnd) {
    return unwrapped
  }
  return seg.loopStart + ((unwrapped - seg.loopEnd) % length)
}

export class Timeline {
  private segments: Segment[] = []
  // Position while nothing is scheduled (stopped).
  private idle = 0

  get isEmpty(): boolean {
    return this.segments.length === 0
  }

  // Stop: forget the schedule and park at `position`.
  park(position: number): void {
    this.segments = []
    this.idle = position
  }

  // Add a change at seg.ctx. Like the worklet, any change not yet started is discarded.
  push(seg: Segment, now: number): void {
    this.segments = this.segments.filter((s) => s.ctx < now && s.ctx < seg.ctx)
    this.segments.push(seg)
    // Old segments are only needed until the next one has started.
    while (this.segments.length > 1 && this.segments[1].ctx <= now) {
      this.segments.shift()
    }
  }

  segmentAt(time: number): Segment | null {
    let found: Segment | null = null
    for (const seg of this.segments) {
      if (seg.ctx <= time) {
        found = seg
      }
    }
    return found
  }

  // The latest segment, whether or not it has started (its settings are "current").
  get latest(): Segment | null {
    return this.segments.length ? this.segments[this.segments.length - 1] : null
  }

  positionAt(time: number): number {
    const seg = this.segmentAt(time)
    if (!seg) {
      // Before the first segment starts (count-in), hold at its start position.
      const first = this.segments[0]
      return first ? first.input : this.idle
    }
    if (!seg.active) {
      return seg.input
    }
    return wrapPosition(seg.input + (time - seg.ctx) * seg.rate, seg)
  }

  // Context time of the next loop wrap after `time`, or null if not looping.
  nextWrapAfter(time: number): number | null {
    const seg = this.segmentAt(time)
    if (!seg || !seg.active || loopLength(seg) <= 0) {
      return null
    }
    const length = loopLength(seg)
    const unwrapped = seg.input + (time - seg.ctx) * seg.rate
    const wrapsDone = unwrapped < seg.loopEnd ? 0 : Math.floor((unwrapped - seg.loopEnd) / length) + 1
    const nextUnwrapped = seg.loopEnd + wrapsDone * length
    return seg.ctx + (nextUnwrapped - seg.input) / seg.rate
  }

  // Number of loop wraps between the start of the segment playing at `time` and `time`.
  wrapsInSegment(time: number): number {
    const seg = this.segmentAt(time)
    if (!seg || !seg.active || loopLength(seg) <= 0) {
      return 0
    }
    const unwrapped = seg.input + (time - seg.ctx) * seg.rate
    if (unwrapped < seg.loopEnd) {
      return 0
    }
    return Math.floor((unwrapped - seg.loopEnd) / loopLength(seg)) + 1
  }

  // Continuous runs of song time heard between context times `from` and `to`.
  pieces(from: number, to: number): Piece[] {
    const result: Piece[] = []
    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i]
      const segEnd = i + 1 < this.segments.length ? this.segments[i + 1].ctx : Infinity
      const start = Math.max(from, seg.ctx)
      const end = Math.min(to, segEnd)
      if (!seg.active || end <= start) {
        continue
      }
      const ctxOf = (unwrapped: number) => seg.ctx + (unwrapped - seg.input) / seg.rate
      const u0 = seg.input + (start - seg.ctx) * seg.rate
      const u1 = seg.input + (end - seg.ctx) * seg.rate
      const length = loopLength(seg)
      if (length <= 0) {
        result.push({ ctxStart: start, ctxEnd: end, songStart: u0, rate: seg.rate })
        continue
      }
      // Walk the exact wrap points (loopEnd + k * length) in unwrapped song time, so a
      // piece after a wrap starts at loopStart exactly, with no rounding to "just before B".
      let k = u0 < seg.loopEnd ? 0 : Math.floor((u0 - seg.loopEnd) / length) + 1
      let pieceStart = u0
      let songStart = wrapPosition(u0, seg)
      while (true) {
        const wrapAt = seg.loopEnd + k * length
        if (wrapAt >= u1) {
          result.push({ ctxStart: ctxOf(pieceStart), ctxEnd: end, songStart, rate: seg.rate })
          break
        }
        result.push({ ctxStart: ctxOf(pieceStart), ctxEnd: ctxOf(wrapAt), songStart, rate: seg.rate })
        pieceStart = wrapAt
        songStart = seg.loopStart
        k += 1
      }
    }
    return result
  }
}
