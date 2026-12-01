// Runs the real signalsmith-stretch worklet (WASM) in Node and checks that our Timeline
// predicts exactly when each part of the song is heard: at half speed, across a loop
// wrap and across a speed change. If these pass, the metronome (which schedules clicks
// from Timeline.pieces) lands on the music.

import { describe, expect, it } from 'vitest'
import { SongBeatGrid } from './beats'
import { createHarness } from './testing/workletHarness'
import { Timeline, type Segment } from './timeline'

const SR = 44100
const CLICK_EVERY = 0.5
const TOLERANCE_MS = 6

// All channels: quiet noise plus a sharp click every 0.5 s of song time.
function clickTrack(seconds: number, channels: number): Float32Array[] {
  const length = Math.round(seconds * SR)
  const data = Array.from({ length: channels }, () => new Float32Array(length))
  let seed = 1
  const random = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  for (let i = 0; i < length; i++) {
    const noise = (random() * 2 - 1) * 0.03
    for (const channel of data) {
      channel[i] = noise
    }
  }
  for (let t = CLICK_EVERY; t < seconds; t += CLICK_EVERY) {
    const start = Math.round(t * SR)
    for (let k = 0; k < 64; k++) {
      for (const channel of data) {
        channel[start + k] += 0.9 * Math.exp(-k / 10)
      }
    }
  }
  return data
}

function findClicks(signal: Float32Array, threshold = 0.3): number[] {
  const found: number[] = []
  let last = -Infinity
  for (let i = 0; i < signal.length; i++) {
    if (Math.abs(signal[i]) > threshold && i - last > SR * 0.2) {
      found.push(i / SR)
      last = i
    }
  }
  return found
}

function predictedClicks(timeline: Timeline, from: number, to: number): number[] {
  const clicks = Array.from({ length: 200 }, (_, i) => (i + 1) * CLICK_EVERY)
  const grid = new SongBeatGrid(clicks, [])
  const times: number[] = []
  for (const piece of timeline.pieces(from, to)) {
    const songEnd = piece.songStart + (piece.ctxEnd - piece.ctxStart) * piece.rate
    for (const beat of grid.between(piece.songStart, songEnd)) {
      times.push(piece.ctxStart + (beat.time - piece.songStart) / piece.rate)
    }
  }
  return times
}

function compare(found: number[], predicted: number[]) {
  const errorsMs = predicted.map((p) => Math.min(...found.map((f) => Math.abs(f - p))) * 1000)
  const unexpected = found.filter((f) => Math.min(...predicted.map((p) => Math.abs(f - p))) * 1000 > TOLERANCE_MS)
  return { worstMs: Math.max(...errorsMs), unexpected }
}

async function schedule(node: Awaited<ReturnType<typeof createHarness>>, timeline: Timeline, seg: Segment) {
  await node.call('schedule', {
    output: seg.ctx,
    active: seg.active,
    input: seg.input,
    rate: seg.rate,
    semitones: 0,
    loopStart: seg.loopStart,
    loopEnd: seg.loopEnd,
  })
  timeline.push(seg, node.currentTime)
}

describe('stretch worklet + Timeline', () => {
  it('keeps 12 channels (6 stereo stems) sample-locked', async () => {
    const node = await createHarness(12, SR)
    const input = clickTrack(6, 12)
    await node.call('addBuffers', input)
    await node.call('schedule', { output: 0.2, active: true, input: 1, rate: 0.5 })
    const out = node.render(3)
    let maxDiff = 0
    for (let c = 2; c < 12; c += 2) {
      for (let i = 0; i < out[0].length; i++) {
        maxDiff = Math.max(maxDiff, Math.abs(out[0][i] - out[c][i]))
      }
    }
    // Identical input on every stem must give identical output: no drift between stems.
    expect(maxDiff).toBeLessThan(1e-5)
  })

  it('half speed: clicks land where the timeline says', async () => {
    const node = await createHarness(2, SR)
    await node.call('addBuffers', clickTrack(20, 2))
    const timeline = new Timeline()
    await schedule(node, timeline, { ctx: 0.3, input: 2, rate: 0.5, active: true, loopStart: 0, loopEnd: 0 })

    const out = node.render(8)
    const { worstMs, unexpected } = compare(findClicks(out[0]), predictedClicks(timeline, 0.3, 7.8))
    expect(worstMs).toBeLessThan(TOLERANCE_MS)
    expect(unexpected).toEqual([])
  })

  it('A-B loop: clicks repeat from A after every wrap', async () => {
    const node = await createHarness(2, SR)
    await node.call('addBuffers', clickTrack(20, 2))
    const timeline = new Timeline()
    // Start before the loop, play into it, wrap several times at 75% speed.
    await schedule(node, timeline, { ctx: 0.3, input: 3.1, rate: 0.75, active: true, loopStart: 4, loopEnd: 6 })

    const out = node.render(10)
    const predicted = predictedClicks(timeline, 0.3, 9.8)
    // The worklet fades in with ~latency of audio from just before the start point
    // (a click at 3.0 s is heard at 0.167 s, exactly where the timeline maps it), so
    // only compare from the start onwards.
    const found = findClicks(out[0]).filter((t) => t >= 0.3)
    const { worstMs, unexpected } = compare(found, predicted)
    expect(timeline.wrapsInSegment(9.8)).toBeGreaterThanOrEqual(3)
    expect(worstMs).toBeLessThan(TOLERANCE_MS)
    expect(unexpected).toEqual([])
  })

  it('speed change mid-song: the timeline follows the new rate', async () => {
    const node = await createHarness(2, SR)
    await node.call('addBuffers', clickTrack(20, 2))
    const timeline = new Timeline()
    await schedule(node, timeline, { ctx: 0.3, input: 1, rate: 1, active: true, loopStart: 0, loopEnd: 0 })
    node.render(2)
    // Change to 60% speed, scheduled one latency ahead as the controller does.
    const latency = (await node.call('latency')) as number
    const at = node.currentTime + latency + 0.03
    await schedule(node, timeline, { ctx: at, input: timeline.positionAt(at), rate: 0.6, active: true, loopStart: 0, loopEnd: 0 })
    // render() works in whole 128-sample quanta, so the second chunk starts here:
    const chunkStart = Math.ceil((2 * SR) / 128) * (128 / SR)
    const out = node.render(5)
    const found = findClicks(out[0]).map((t) => t + chunkStart)
    const predicted = predictedClicks(timeline, at + 0.05, chunkStart + 4.8)
    const { worstMs } = compare(found, predicted)
    expect(worstMs).toBeLessThan(TOLERANCE_MS)
  })
})
