import { describe, expect, it } from 'vitest'
import {
  barPositionAt,
  computeCountIn,
  FixedTempoGrid,
  localInterval,
  lowerBound,
  SongBeatGrid,
  snapTime,
  type BeatAnalysis,
} from './beats'

// 120 BPM, 4/4, first beat at 1.0 s.
function steadyAnalysis(count = 32): BeatAnalysis {
  const beats = Array.from({ length: count }, (_, i) => 1 + i * 0.5)
  const downbeats = beats.filter((_, i) => i % 4 === 0)
  return { bpm: 120, time_signature: 4, beats, downbeats, tracker: 'test' }
}

describe('lowerBound', () => {
  it('finds the first element >= x', () => {
    expect(lowerBound([1, 2, 3], 2)).toBe(1)
    expect(lowerBound([1, 2, 3], 2.5)).toBe(2)
    expect(lowerBound([1, 2, 3], 0)).toBe(0)
    expect(lowerBound([1, 2, 3], 9)).toBe(3)
  })
})

describe('SongBeatGrid', () => {
  it('returns beats in a window with downbeat accents', () => {
    const a = steadyAnalysis()
    const grid = new SongBeatGrid(a.beats, a.downbeats)
    const window = grid.between(1, 3)
    expect(window.map((b) => b.time)).toEqual([1, 1.5, 2, 2.5])
    expect(window.map((b) => b.accent)).toEqual([true, false, false, false])
    expect(grid.between(3, 3.5)[0].accent).toBe(true)
  })

  it('follows drifting beats exactly', () => {
    const beats = [0, 0.5, 1.02, 1.55, 2.1]
    const grid = new SongBeatGrid(beats, [0, 2.1])
    expect(grid.between(0, 10).map((b) => b.time)).toEqual(beats)
  })
})

describe('FixedTempoGrid', () => {
  it('generates an endless grid with bar accents', () => {
    const grid = new FixedTempoGrid(60, 3)
    const beats = grid.between(0, 6)
    expect(beats.map((b) => b.time)).toEqual([0, 1, 2, 3, 4, 5])
    expect(beats.map((b) => b.accent)).toEqual([true, false, false, true, false, false])
  })

  it('does not repeat a beat sitting exactly on the window edge', () => {
    const grid = new FixedTempoGrid(120, 4)
    const first = grid.between(0, 1)
    const second = grid.between(1, 2)
    expect(first.map((b) => b.time)).toEqual([0, 0.5])
    expect(second.map((b) => b.time)).toEqual([1, 1.5])
  })
})

describe('localInterval', () => {
  it('uses nearby beats so tempo changes are followed', () => {
    const beats = [0, 0.5, 1.0, 1.5, 2.0, 2.4, 2.8, 3.2, 3.6]
    expect(localInterval(beats, 0.6)).toBeCloseTo(0.5)
    expect(localInterval(beats, 3.0)).toBeCloseTo(0.4)
  })
})

describe('computeCountIn', () => {
  it('counts in one bar ending on the next beat', () => {
    const countIn = computeCountIn(steadyAnalysis(), 3.0, 1)
    expect(countIn.beats.map((b) => b.time)).toEqual([1, 1.5, 2, 2.5])
    expect(countIn.beats.map((b) => b.accent)).toEqual([true, false, false, false])
    // The first click is 2 s before the playhead, so the song waits 2 s.
    expect(countIn.preRoll).toBeCloseTo(2)
  })

  it('two bars accent the start of each bar', () => {
    const countIn = computeCountIn(steadyAnalysis(), 5.0, 2)
    expect(countIn.beats).toHaveLength(8)
    expect(countIn.beats.filter((b) => b.accent)).toHaveLength(2)
  })

  it('works from the very start of a song (before the first beat)', () => {
    const countIn = computeCountIn(steadyAnalysis(), 0, 1)
    expect(countIn.beats[3].time).toBeCloseTo(0.5)
    expect(countIn.preRoll).toBeCloseTo(1.0)
  })

  it('falls back to 120 BPM 4/4 without analysis', () => {
    const countIn = computeCountIn(null, 10, 1)
    expect(countIn.beats).toHaveLength(4)
    expect(countIn.preRoll).toBeCloseTo(2)
  })

  it('is empty when off', () => {
    expect(computeCountIn(steadyAnalysis(), 3, 0)).toEqual({ beats: [], preRoll: 0 })
  })
})

describe('barPositionAt', () => {
  it('reports bar and beat', () => {
    const a = steadyAnalysis()
    expect(barPositionAt(a, 1.0)).toEqual({ bar: 1, beat: 1, beatsPerBar: 4 })
    expect(barPositionAt(a, 2.7)).toEqual({ bar: 1, beat: 4, beatsPerBar: 4 })
    expect(barPositionAt(a, 3.1)).toEqual({ bar: 2, beat: 1, beatsPerBar: 4 })
  })

  it('is null before the first beat', () => {
    expect(barPositionAt(steadyAnalysis(), 0.5)).toBeNull()
    expect(barPositionAt(null, 5)).toBeNull()
  })
})

describe('snapTime', () => {
  const a = steadyAnalysis()

  it('snaps to the nearest beat', () => {
    expect(snapTime(1.2, a, 'beat')).toBe(1)
    expect(snapTime(1.3, a, 'beat')).toBe(1.5)
  })

  it('snaps to the nearest bar start', () => {
    expect(snapTime(2.4, a, 'bar')).toBe(3)
    expect(snapTime(1.9, a, 'bar')).toBe(1)
  })

  it('leaves the time alone when off or without analysis', () => {
    expect(snapTime(1.234, a, 'off')).toBe(1.234)
    expect(snapTime(1.234, null, 'beat')).toBe(1.234)
  })
})
