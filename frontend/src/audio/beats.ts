// Beat-grid maths. Pure functions, no Web Audio, so it is easy to test.

export interface BeatAnalysis {
  bpm: number
  time_signature: number
  beats: number[]
  downbeats: number[]
  tracker: string
}

// A click to play. `time` is on the song timeline in seconds (not the AudioContext clock).
export interface Beat {
  time: number
  accent: boolean
}

export interface BeatGrid {
  // Beats with from <= time < to, in order.
  between(from: number, to: number): Beat[]
}

// Downbeats are snapped to beats by the tracker, but allow a little slack.
const DOWNBEAT_TOLERANCE_SEC = 0.035
const FALLBACK_INTERVAL_SEC = 0.5

// Index of the first element >= x (binary search; arrays are sorted).
export function lowerBound(values: number[], x: number): number {
  let lo = 0
  let hi = values.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (values[mid] < x) {
      lo = mid + 1
    } else {
      hi = mid
    }
  }
  return lo
}

// Follows the detected beat times, so it stays locked even when the tempo drifts.
export class SongBeatGrid implements BeatGrid {
  private times: number[]
  private accents: boolean[]

  constructor(beats: number[], downbeats: number[]) {
    this.times = beats
    this.accents = beats.map((time) => {
      const index = lowerBound(downbeats, time - DOWNBEAT_TOLERANCE_SEC)
      return index < downbeats.length && Math.abs(downbeats[index] - time) <= DOWNBEAT_TOLERANCE_SEC
    })
  }

  between(from: number, to: number): Beat[] {
    const result: Beat[] = []
    for (let i = lowerBound(this.times, from); i < this.times.length && this.times[i] < to; i++) {
      result.push({ time: this.times[i], accent: this.accents[i] })
    }
    return result
  }
}

// Endless grid at a fixed tempo, for "metronome only" practice.
export class FixedTempoGrid implements BeatGrid {
  private interval: number
  private beatsPerBar: number

  constructor(bpm: number, beatsPerBar: number) {
    this.interval = 60 / bpm
    this.beatsPerBar = Math.max(1, Math.round(beatsPerBar))
  }

  between(from: number, to: number): Beat[] {
    const result: Beat[] = []
    const first = Math.max(0, Math.ceil(from / this.interval - 1e-9))
    for (let k = first; k * this.interval < to; k++) {
      result.push({ time: k * this.interval, accent: k % this.beatsPerBar === 0 })
    }
    return result
  }
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

// Beat length near `at`, from the few beats around it (handles tempo drift).
export function localInterval(beats: number[], at: number): number {
  if (beats.length < 2) {
    return FALLBACK_INTERVAL_SEC
  }
  const center = Math.min(Math.max(lowerBound(beats, at), 1), beats.length - 1)
  const start = Math.max(1, center - 2)
  const end = Math.min(beats.length - 1, center + 2)
  const gaps: number[] = []
  for (let i = start; i <= end; i++) {
    gaps.push(beats[i] - beats[i - 1])
  }
  return median(gaps)
}

export interface CountIn {
  // Clicks on the song timeline; some or all lie before `position`.
  beats: Beat[]
  // How long to wait before the song starts so the count-in fits in front of it.
  preRoll: number
}

// Count-in that lands exactly on the next real beat after `position`.
export function computeCountIn(analysis: BeatAnalysis | null, position: number, bars: number): CountIn {
  if (bars <= 0) {
    return { beats: [], preRoll: 0 }
  }
  const beatsPerBar = analysis?.time_signature || 4
  const beats = analysis?.beats ?? []
  const nextIndex = lowerBound(beats, position)
  const target = nextIndex < beats.length ? beats[nextIndex] : position
  const interval = beats.length >= 2 ? localInterval(beats, position) : FALLBACK_INTERVAL_SEC
  const count = bars * beatsPerBar

  const clicks: Beat[] = []
  for (let k = count; k >= 1; k--) {
    // k counts down to the target beat; the first click of each count-in bar is accented.
    clicks.push({ time: target - k * interval, accent: k % beatsPerBar === 0 })
  }
  const earliest = clicks[0].time
  return { beats: clicks, preRoll: Math.max(0, position - earliest) }
}

export interface BarPosition {
  bar: number
  beat: number
  beatsPerBar: number
}

// "Bar 12, beat 3" for the playhead. Null before the first beat or without analysis.
export function barPositionAt(analysis: BeatAnalysis | null, time: number): BarPosition | null {
  if (!analysis || analysis.beats.length === 0) {
    return null
  }
  const beatIndex = lowerBound(analysis.beats, time + 1e-6) - 1
  if (beatIndex < 0) {
    return null
  }
  const beatsPerBar = analysis.time_signature || 4
  const downIndex = lowerBound(analysis.downbeats, analysis.beats[beatIndex] + DOWNBEAT_TOLERANCE_SEC) - 1
  if (downIndex < 0) {
    // Pickup beats before the first downbeat.
    return { bar: 0, beat: beatIndex + 1, beatsPerBar }
  }
  const barStartIndex = lowerBound(analysis.beats, analysis.downbeats[downIndex] - DOWNBEAT_TOLERANCE_SEC)
  return { bar: downIndex + 1, beat: beatIndex - barStartIndex + 1, beatsPerBar }
}

export type SnapMode = 'off' | 'beat' | 'bar'

// Snap a time to the nearest beat or bar start (for loop points); unchanged without analysis.
export function snapTime(time: number, analysis: BeatAnalysis | null, mode: SnapMode): number {
  if (mode === 'off' || !analysis) {
    return time
  }
  const grid = mode === 'bar' ? analysis.downbeats : analysis.beats
  if (grid.length === 0) {
    return time
  }
  const index = lowerBound(grid, time)
  const after = index < grid.length ? grid[index] : Infinity
  const before = index > 0 ? grid[index - 1] : -Infinity
  return time - before <= after - time ? before : after
}
