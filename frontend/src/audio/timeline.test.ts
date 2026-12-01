import { describe, expect, it } from 'vitest'
import { Timeline, wrapPosition, type Segment } from './timeline'

function seg(partial: Partial<Segment>): Segment {
  return { ctx: 0, input: 0, rate: 1, active: true, loopStart: 0, loopEnd: 0, ...partial }
}

describe('wrapPosition', () => {
  const looped = seg({ loopStart: 10, loopEnd: 14 })

  it('leaves positions before the loop end alone', () => {
    expect(wrapPosition(5, looped)).toBe(5)
    expect(wrapPosition(13.9, looped)).toBe(13.9)
  })

  it('wraps back into the loop like the worklet does', () => {
    expect(wrapPosition(14, looped)).toBe(10)
    expect(wrapPosition(15, looped)).toBe(11)
    expect(wrapPosition(19, looped)).toBe(11)
  })
})

describe('Timeline', () => {
  it('maps context time to song position at half speed', () => {
    const t = new Timeline()
    t.push(seg({ ctx: 1, input: 20, rate: 0.5 }), 0)
    expect(t.positionAt(1)).toBe(20)
    expect(t.positionAt(3)).toBe(21)
    // Before playback starts (count-in) the position holds.
    expect(t.positionAt(0.5)).toBe(20)
  })

  it('a new change replaces changes that have not started yet', () => {
    const t = new Timeline()
    t.push(seg({ ctx: 0, input: 0 }), 0)
    t.push(seg({ ctx: 5, input: 100 }), 1)
    t.push(seg({ ctx: 2, input: 50 }), 1.5)
    expect(t.positionAt(4)).toBe(52)
    expect(t.positionAt(6)).toBe(54)
  })

  it('finds the next loop wrap', () => {
    const t = new Timeline()
    t.push(seg({ ctx: 0, input: 8, rate: 0.5, loopStart: 10, loopEnd: 12 }), 0)
    // 8 -> 12 takes 8 s at half speed, then every 4 s.
    expect(t.nextWrapAfter(0)).toBeCloseTo(8)
    expect(t.nextWrapAfter(8.1)).toBeCloseTo(12)
    expect(t.wrapsInSegment(13)).toBe(2)
    expect(t.wrapsInSegment(7.9)).toBe(0)
  })

  it('splits pieces exactly at loop wraps', () => {
    const t = new Timeline()
    t.push(seg({ ctx: 0, input: 11, rate: 1, loopStart: 10, loopEnd: 12 }), 0)
    const pieces = t.pieces(0, 4.5)
    expect(pieces.map((p) => [p.ctxStart, p.ctxEnd, p.songStart])).toEqual([
      [0, 1, 11],
      [1, 3, 10],
      [3, 4.5, 10],
    ])
  })

  it('pieces follow a speed change', () => {
    const t = new Timeline()
    t.push(seg({ ctx: 0, input: 0, rate: 1 }), 0)
    t.push(seg({ ctx: 2, input: 2, rate: 0.5 }), 1)
    const pieces = t.pieces(1, 4)
    expect(pieces).toHaveLength(2)
    expect(pieces[1]).toEqual({ ctxStart: 2, ctxEnd: 4, songStart: 2, rate: 0.5 })
  })

  it('park stops and holds a position', () => {
    const t = new Timeline()
    t.push(seg({ ctx: 0, input: 0 }), 0)
    t.park(42)
    expect(t.isEmpty).toBe(true)
    expect(t.positionAt(100)).toBe(42)
  })
})
