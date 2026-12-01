import { describe, expect, it } from 'vitest'
import type { BeatAnalysis } from './beats'
import { peakMean, peakRange } from './peaks'
import { beatPulse, faderDb, Follower, levelFromRms, rms, waveY } from './visuals'

const analysis: BeatAnalysis = {
  tracker: 'test',
  bpm: 120,
  time_signature: 4,
  beats: [1, 1.5, 2, 2.5, 3],
  downbeats: [1, 3],
}

describe('beatPulse', () => {
  it('is silent before the first beat and without analysis', () => {
    expect(beatPulse(analysis, 0.5, 1).strength).toBe(0)
    expect(beatPulse(null, 2, 1).strength).toBe(0)
  })

  it('is full strength on a beat and fades before the next', () => {
    expect(beatPulse(analysis, 1.5, 1).strength).toBeCloseTo(1, 5)
    const later = beatPulse(analysis, 1.7, 1).strength
    expect(later).toBeGreaterThan(0)
    expect(later).toBeLessThan(0.5)
  })

  it('fades over real time: at half speed 0.05 s of song is 0.1 s of listening', () => {
    const full = beatPulse(analysis, 1.6, 1).strength
    const half = beatPulse(analysis, 1.55, 0.5).strength
    expect(half).toBeCloseTo(full, 5)
  })

  it('marks bar starts as downbeats', () => {
    expect(beatPulse(analysis, 3.01, 1).downbeat).toBe(true)
    expect(beatPulse(analysis, 2.01, 1).downbeat).toBe(false)
  })
})

describe('Follower', () => {
  it('rises faster than it falls', () => {
    const meter = new Follower(0.01, 0.5)
    meter.update(1, 0.05)
    expect(meter.value).toBeGreaterThan(0.99)
    meter.update(0, 0.05)
    expect(meter.value).toBeGreaterThan(0.85)
  })

  it('gives the same result at any frame rate', () => {
    const slow = new Follower(0.1, 0.1)
    const fast = new Follower(0.1, 0.1)
    slow.update(1, 1 / 30)
    fast.update(1, 1 / 60)
    fast.update(1, 1 / 60)
    expect(fast.value).toBeCloseTo(slow.value, 10)
  })
})

describe('levels', () => {
  it('measures RMS and maps it onto a dB scale', () => {
    expect(rms(new Float32Array([0.5, -0.5, 0.5, -0.5]))).toBeCloseTo(0.5, 6)
    expect(levelFromRms(0)).toBe(0)
    expect(levelFromRms(1)).toBe(1)
    // -24 dB is half way up a 48 dB meter.
    expect(levelFromRms(10 ** (-24 / 20))).toBeCloseTo(0.5, 6)
  })

  it('labels fader positions in dB', () => {
    expect(faderDb(100)).toBe('0.0')
    expect(faderDb(0)).toBe('−∞')
    expect(faderDb(50)).toBe('−12.0')
  })
})

describe('waveY', () => {
  it('meets the centre line at both edges', () => {
    expect(waveY(0, 3.2, 1, 100)).toBeCloseTo(0, 6)
    expect(waveY(1, 3.2, 1, 100)).toBeCloseTo(0, 6)
  })

  it('stays within its amplitude', () => {
    for (let x = 0; x <= 1; x += 0.01) {
      expect(Math.abs(waveY(x, 7.7, 2, 50))).toBeLessThanOrEqual(50)
    }
  })
})

describe('peakMean', () => {
  it('averages bucket peaks, so a short spike does not fill a whole bar', () => {
    // Ten buckets at 0.1 and one at 1.0 (100 buckets per second).
    const data = new Float32Array(22)
    for (let b = 0; b < 11; b++) {
      data[b * 2] = -0.1
      data[b * 2 + 1] = b === 5 ? 1 : 0.1
    }
    const peaks = { data, perSecond: 100 }
    expect(peakMean(peaks, 0, 0.11)).toBeCloseTo((10 * 0.1 + 1) / 11, 6)
    expect(peakRange(peaks, 0, 0.11)[1]).toBe(1)
  })
})
