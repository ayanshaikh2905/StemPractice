// Plays all stems through ONE time-stretch node, so they stay in perfect sync at any speed.
//
//   stems (6 x stereo) ──► SignalsmithStretch (12 channels, processed together)
//                              ──► splitter ──► per-stem merger ──► GainNode ──► master
//                                                                      └► analyser (meters, visuals)
//
// Stretching happens before the mixer, so moving a fader is instant (no stretch latency)
// and every stem is time-stretched with exactly the same timing.

import SignalsmithStretch, { type StretchNode } from 'signalsmith-stretch'
import { addToMix, computePeaks, type Peaks } from './peaks'
import { levelFromRms, rms } from './visuals'
import { stemsToChannels, stretchNodeOptions } from './stretchSetup'
import type { Segment } from './timeline'

export interface StemInput {
  name: string
  url: string
}

export type LoadProgress = (fraction: number, label: string) => void

const SAMPLE_RATE = 44100
// While playing, the worklet reports its position this often; silence means it has stopped.
const PROGRESS_INTERVAL_SEC = 0.25
// Gain ramp time constant: fast enough to feel instant, slow enough to avoid clicks.
const GAIN_SMOOTHING_SEC = 0.015
// About 23 ms of audio per level reading: short enough to show every drum hit.
const METER_WINDOW = 1024

export class StretchPlayer {
  readonly ctx: AudioContext
  readonly node: StretchNode
  readonly duration: number
  readonly stemNames: string[]
  readonly peaks: Peaks
  // How far ahead changes must be scheduled for the stretcher to hit them exactly.
  readonly latency: number

  private master: GainNode
  private gains: Map<string, GainNode>
  // One per stem (after its fader), then one for the master.
  private meters: AnalyserNode[] = []
  private meterBuffer = new Float32Array(METER_WINDOW)
  private lastProgressAt = performance.now()

  private constructor(ctx: AudioContext, node: StretchNode, names: string[], duration: number, peaks: Peaks, latency: number) {
    this.ctx = ctx
    this.node = node
    this.stemNames = names
    this.duration = duration
    this.peaks = peaks
    this.latency = latency
    this.master = ctx.createGain()
    this.master.connect(ctx.destination)
    this.gains = new Map()

    const splitter = ctx.createChannelSplitter(names.length * 2)
    node.connect(splitter)
    names.forEach((name, index) => {
      const merger = ctx.createChannelMerger(2)
      splitter.connect(merger, index * 2, 0)
      splitter.connect(merger, index * 2 + 1, 1)
      const gain = ctx.createGain()
      merger.connect(gain)
      gain.connect(this.master)
      this.gains.set(name, gain)
      this.meters.push(this.tap(gain))
    })
    this.meters.push(this.tap(this.master))

    // Only the worklet's audio callback sends these regularly, so they double as a heartbeat.
    void node.setUpdateInterval(PROGRESS_INTERVAL_SEC, () => {
      this.lastProgressAt = performance.now()
    })
  }

  static async load(stems: StemInput[], onProgress: LoadProgress, signal?: AbortSignal): Promise<StretchPlayer> {
    // 44.1 kHz matches the stems, so decoding doesn't resample and beat times stay exact.
    const ctx = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' })
    try {
      const arrays = await downloadAll(stems, (fraction) => onProgress(fraction * 0.6, 'Downloading stems'), signal)

      onProgress(0.6, 'Decoding audio')
      // Decode one at a time: decoding all at once briefly needs much more memory.
      const decoded: AudioBuffer[] = []
      for (let i = 0; i < arrays.length; i++) {
        decoded.push(await ctx.decodeAudioData(arrays[i]))
        arrays[i] = new ArrayBuffer(0)
        onProgress(0.6 + (0.2 * (i + 1)) / arrays.length, 'Decoding audio')
      }
      const length = Math.max(...decoded.map((b) => b.length))
      const duration = length / SAMPLE_RATE

      onProgress(0.8, 'Drawing waveform')
      const mix = new Float32Array(length)
      for (const buffer of decoded) {
        addToMix(mix, channelsOf(buffer))
      }
      const peaks = computePeaks(mix, SAMPLE_RATE)

      onProgress(0.85, 'Starting the time-stretch engine')
      // See stretchSetup.ts: exactly these options, and all audio in a single addBuffers().
      const node = await SignalsmithStretch(ctx, stretchNodeOptions(stems.length))
      const latency = await node.latency()
      const channels = stemsToChannels(decoded.map(channelsOf), length)
      decoded.length = 0
      // Transfer (not copy) the audio into the worklet; the page keeps no second copy.
      await node.addBuffers(channels, channels.map((c) => c.buffer as ArrayBuffer))
      onProgress(1, 'Ready')

      return new StretchPlayer(ctx, node, stems.map((s) => s.name), duration, peaks, latency)
    } catch (error) {
      await ctx.close()
      throw error
    }
  }

  // Send one timeline segment to the stretcher. `semitones` = pitch shift.
  schedule(seg: Segment, semitones: number): void {
    void this.node.schedule({
      output: seg.ctx,
      active: seg.active,
      input: seg.input,
      rate: seg.rate,
      semitones,
      loopStart: seg.loopStart,
      loopEnd: seg.loopEnd,
    })
  }

  // Post-fader loudness (0..1, dB scale) of each stem in stemNames order, then the master.
  // `out` needs stemNames.length + 1 slots.
  readLevels(out: Float32Array): void {
    for (let i = 0; i < this.meters.length; i++) {
      this.meters[i].getFloatTimeDomainData(this.meterBuffer)
      out[i] = levelFromRms(rms(this.meterBuffer))
    }
  }

  // Analysers need no output connection; the browser keeps them running on its own.
  private tap(source: AudioNode): AnalyserNode {
    const analyser = this.ctx.createAnalyser()
    analyser.fftSize = METER_WINDOW
    source.connect(analyser)
    return analyser
  }

  // Milliseconds since the worklet last reported playing audio.
  progressAgeMs(): number {
    return performance.now() - this.lastProgressAt
  }

  setGains(gains: Record<string, number>): void {
    const now = this.ctx.currentTime
    for (const [name, value] of Object.entries(gains)) {
      this.gains.get(name)?.gain.setTargetAtTime(value, now, GAIN_SMOOTHING_SEC)
    }
  }

  setMasterVolume(value: number): void {
    this.master.gain.setTargetAtTime(value, this.ctx.currentTime, GAIN_SMOOTHING_SEC)
  }

  async dispose(): Promise<void> {
    this.node.disconnect()
    await this.ctx.close()
  }
}

function channelsOf(buffer: AudioBuffer): Float32Array[] {
  return Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c))
}

async function downloadAll(stems: StemInput[], onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<ArrayBuffer[]> {
  const loaded = new Array<number>(stems.length).fill(0)
  const totals = new Array<number>(stems.length).fill(0)
  const report = () => {
    const total = totals.reduce((a, b) => a + b, 0)
    const done = loaded.reduce((a, b) => a + b, 0)
    onProgress(total > 0 ? done / total : 0)
  }
  return Promise.all(
    stems.map((stem, index) =>
      fetchWithProgress(
        stem.url,
        (done, total) => {
          loaded[index] = done
          totals[index] = total
          report()
        },
        signal,
      ),
    ),
  )
}

async function fetchWithProgress(
  url: string,
  onProgress: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const response = await fetch(url, { signal })
  if (!response.ok || !response.body) {
    throw new Error(`Could not download ${url} (${response.status})`)
  }
  const total = Number(response.headers.get('Content-Length')) || 0
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let done = 0
  while (true) {
    const result = await reader.read()
    if (result.done) {
      break
    }
    chunks.push(result.value)
    done += result.value.byteLength
    onProgress(done, Math.max(total, done))
  }
  const bytes = new Uint8Array(done)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes.buffer
}
