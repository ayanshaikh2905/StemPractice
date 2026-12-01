// Waveform overview: min/max of the mono mix per bucket, computed once after decoding.

export const PEAKS_PER_SECOND = 100

export interface Peaks {
  // Interleaved [min0, max0, min1, max1, ...]
  data: Float32Array
  perSecond: number
}

// Accumulate one stem into a mono mix buffer (so we never hold more than one extra copy).
export function addToMix(mix: Float32Array, channels: Float32Array[]): void {
  const scale = 1 / channels.length
  for (const channel of channels) {
    const length = Math.min(mix.length, channel.length)
    for (let i = 0; i < length; i++) {
      mix[i] += channel[i] * scale
    }
  }
}

export function computePeaks(mix: Float32Array, sampleRate: number, perSecond = PEAKS_PER_SECOND): Peaks {
  const bucket = Math.max(1, Math.round(sampleRate / perSecond))
  const count = Math.ceil(mix.length / bucket)
  const data = new Float32Array(count * 2)
  for (let b = 0; b < count; b++) {
    let min = 0
    let max = 0
    const end = Math.min(mix.length, (b + 1) * bucket)
    for (let i = b * bucket; i < end; i++) {
      const v = mix[i]
      if (v < min) {
        min = v
      }
      if (v > max) {
        max = v
      }
    }
    data[b * 2] = min
    data[b * 2 + 1] = max
  }
  return { data, perSecond: sampleRate / bucket }
}

// Min/max over a time range, for drawing one pixel column.
export function peakRange(peaks: Peaks, from: number, to: number): [number, number] {
  const count = peaks.data.length / 2
  const start = Math.max(0, Math.floor(from * peaks.perSecond))
  const end = Math.min(count, Math.max(start + 1, Math.ceil(to * peaks.perSecond)))
  let min = 0
  let max = 0
  for (let b = start; b < end; b++) {
    min = Math.min(min, peaks.data[b * 2])
    max = Math.max(max, peaks.data[b * 2 + 1])
  }
  return [min, max]
}

// Average loudness over a time range (the mean of each bucket's peak). Unlike peakRange this
// still shows verses, choruses and breaks on loudly mastered songs that peak near 0 dB throughout.
export function peakMean(peaks: Peaks, from: number, to: number): number {
  const count = peaks.data.length / 2
  const start = Math.max(0, Math.floor(from * peaks.perSecond))
  const end = Math.min(count, Math.max(start + 1, Math.ceil(to * peaks.perSecond)))
  if (end <= start) {
    return 0
  }
  let sum = 0
  for (let b = start; b < end; b++) {
    sum += Math.max(-peaks.data[b * 2], peaks.data[b * 2 + 1])
  }
  return sum / (end - start)
}
