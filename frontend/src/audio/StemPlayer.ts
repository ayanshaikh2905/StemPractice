// Plays several stems in perfect sync.
//
// Every stem gets its own AudioBufferSourceNode, and all of them are started with the same
// `when` time on the AudioContext clock. That makes them sample-locked: no drift, ever.
// Phase 3 replaces the buffer sources with a time-stretching worklet behind the same API.

export interface StemInput {
  name: string
  url: string
}

interface Channel {
  buffer: AudioBuffer
  gain: GainNode
  source: AudioBufferSourceNode | null
}

// Small delay so every source is scheduled before its start time arrives.
const START_DELAY_SEC = 0.05
// Gain ramp time constant: fast enough to feel instant, slow enough to avoid clicks.
const GAIN_SMOOTHING_SEC = 0.015

export interface TimelineAnchor {
  // Context time at which `songTime` is heard.
  ctxTime: number
  songTime: number
}

export type LoadProgress =(fraction: number, label: string) => void

export class StemPlayer {
  readonly ctx: AudioContext
  readonly duration: number
  readonly stemNames: string[]
  onEnded: (() => void) | null = null

  private master: GainNode
  private channels: Map<string, Channel>
  private playing = false
  // Song position when playback last started, and the context time it started at.
  private startOffset = 0
  private startCtxTime = 0
  // Bumped on every stop so stale `ended` events from old sources are ignored.
  private playToken = 0

  private constructor(ctx: AudioContext, buffers: Map<string, AudioBuffer>) {
    this.ctx = ctx
    this.master = ctx.createGain()
    this.master.connect(ctx.destination)
    this.channels = new Map()
    let longest = 0
    for (const [name, buffer] of buffers) {
      const gain = ctx.createGain()
      gain.connect(this.master)
      this.channels.set(name, { buffer, gain, source: null })
      longest = Math.max(longest, buffer.duration)
    }
    this.duration = longest
    this.stemNames = [...buffers.keys()]
  }

  static async load(stems: StemInput[], onProgress: LoadProgress, signal?: AbortSignal): Promise<StemPlayer> {
    // 44.1 kHz matches the stems, so decoding doesn't resample and beat times stay exact.
    const ctx = new AudioContext({ sampleRate: 44100, latencyHint: 'interactive' })
    try {
      const loaded = new Array<number>(stems.length).fill(0)
      const totals = new Array<number>(stems.length).fill(0)
      const report = () => {
        const total = totals.reduce((a, b) => a + b, 0)
        const done = loaded.reduce((a, b) => a + b, 0)
        const fraction = total > 0 ? done / total : 0
        // Downloading is ~80% of the wait; decoding the rest.
        onProgress(fraction * 0.8, 'Downloading stems')
      }

      const arrays = await Promise.all(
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

      onProgress(0.8, 'Decoding audio')
      const buffers = new Map<string, AudioBuffer>()
      let decoded = 0
      await Promise.all(
        stems.map(async (stem, index) => {
          const buffer = await ctx.decodeAudioData(arrays[index])
          buffers.set(stem.name, buffer)
          decoded += 1
          onProgress(0.8 + (0.2 * decoded) / stems.length, 'Decoding audio')
        }),
      )

      // Keep the server's stem order (Map preserves insertion order, decode order varies).
      const ordered = new Map<string, AudioBuffer>()
      for (const stem of stems) {
        ordered.set(stem.name, buffers.get(stem.name)!)
      }
      return new StemPlayer(ctx, ordered)
    } catch (error) {
      await ctx.close()
      throw error
    }
  }

  get isPlaying(): boolean {
    return this.playing
  }

  // True during the count-in, before the song itself is heard.
  get isPreRolling(): boolean {
    return this.playing && this.ctx.currentTime < this.startCtxTime
  }

  get currentTime(): number {
    if (!this.playing) {
      return this.startOffset
    }
    const elapsed = Math.max(0, this.ctx.currentTime - this.startCtxTime)
    return Math.min(this.startOffset + elapsed, this.duration)
  }

  // Starts playback after `preRollSec` (room for a count-in). Returns when, on the context
  // clock, the song position `songTime` will be heard, so a metronome can lock to it.
  async play(preRollSec = 0): Promise<TimelineAnchor> {
    if (this.playing) {
      return { ctxTime: this.startCtxTime, songTime: this.startOffset }
    }
    // Browsers keep a new AudioContext suspended until a user gesture.
    if (this.ctx.state !== 'running') {
      await this.ctx.resume()
    }
    if (this.startOffset >= this.duration) {
      this.startOffset = 0
    }

    const when = this.ctx.currentTime + START_DELAY_SEC + preRollSec
    const token = ++this.playToken
    let first = true
    for (const channel of this.channels.values()) {
      const source = this.ctx.createBufferSource()
      source.buffer = channel.buffer
      source.connect(channel.gain)
      source.start(when, this.startOffset)
      if (first) {
        source.onended = () => this.handleEnded(token)
        first = false
      }
      channel.source = source
    }
    this.startCtxTime = when
    this.playing = true
    return { ctxTime: when, songTime: this.startOffset }
  }

  pause(): void {
    if (!this.playing) {
      return
    }
    this.startOffset = this.currentTime
    this.stopSources()
    this.playing = false
  }

  // Moves the playhead while stopped. The PracticeController restarts playback if needed.
  setPosition(seconds: number): void {
    this.stopSources()
    this.playing = false
    this.startOffset = Math.min(Math.max(seconds, 0), this.duration)
  }

  setGains(gains: Record<string, number>): void {
    const now = this.ctx.currentTime
    for (const [name, value] of Object.entries(gains)) {
      const channel = this.channels.get(name)
      if (channel) {
        channel.gain.gain.setTargetAtTime(value, now, GAIN_SMOOTHING_SEC)
      }
    }
  }

  setMasterVolume(value: number): void {
    this.master.gain.setTargetAtTime(value, this.ctx.currentTime, GAIN_SMOOTHING_SEC)
  }

  async dispose(): Promise<void> {
    this.stopSources()
    this.playing = false
    this.onEnded = null
    await this.ctx.close()
  }

  private stopSources(): void {
    this.playToken += 1
    for (const channel of this.channels.values()) {
      if (channel.source) {
        channel.source.onended = null
        channel.source.stop()
        channel.source.disconnect()
        channel.source = null
      }
    }
  }

  private handleEnded(token: number): void {
    if (token !== this.playToken || !this.playing) {
      return
    }
    this.playing = false
    this.startOffset = 0
    for (const channel of this.channels.values()) {
      channel.source = null
    }
    this.onEnded?.()
  }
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
