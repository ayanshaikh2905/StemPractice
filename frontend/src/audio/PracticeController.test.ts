// PracticeController with a simulated audio clock: checks the segments it sends to the
// stretcher for the speed trainer, seeking and the end of the song.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PracticeController } from './PracticeController'
import type { StretchPlayer } from './StretchPlayer'
import type { Segment } from './timeline'

const LATENCY = 0.12

function fakeParam() {
  return { setTargetAtTime() {}, setValueAtTime() {}, exponentialRampToValueAtTime() {} }
}

function fakeContext() {
  return {
    currentTime: 0,
    state: 'running',
    destination: {},
    async resume() {},
    createGain: () => ({ gain: fakeParam(), connect() {}, disconnect() {} }),
    createOscillator: () => ({
      type: 'sine',
      frequency: fakeParam(),
      connect() {},
      disconnect() {},
      start() {},
      stop() {},
      onended: null,
    }),
  }
}

function setup(duration = 60) {
  const ctx = fakeContext()
  const sent: Segment[] = []
  // Flip to simulate the worklet going silent (crashed).
  const stalled = { value: false }
  const player = {
    ctx,
    duration,
    latency: LATENCY,
    schedule: (seg: Segment) => sent.push({ ...seg }),
    progressAgeMs: () => (stalled.value ? 5000 : 0),
    setGains() {},
    setMasterVolume() {},
    dispose: async () => {},
  } as unknown as StretchPlayer
  const controller = new PracticeController(player)
  // Advance the audio clock and JS timers together, in 10 ms steps.
  const advance = (seconds: number) => {
    const steps = Math.round(seconds / 0.01)
    for (let i = 0; i < steps; i++) {
      ctx.currentTime += 0.01
      vi.advanceTimersByTime(10)
    }
  }
  return { ctx, sent, controller, advance, stalled }
}

beforeEach(() => {
  vi.useFakeTimers()
  const scope = globalThis as Record<string, unknown>
  scope.document = { hidden: false }
  // The app uses window.setTimeout / setInterval; in Node they live on globalThis.
  scope.window = globalThis
})

afterEach(() => {
  vi.useRealTimers()
})

describe('PracticeController', () => {
  it('plays from the playhead one latency ahead', async () => {
    const { controller, sent } = setup()
    controller.seek(12)
    await controller.play()
    expect(sent).toHaveLength(1)
    expect(sent[0].input).toBe(12)
    expect(sent[0].rate).toBe(1)
    expect(sent[0].ctx).toBeGreaterThanOrEqual(LATENCY)
  })

  it('count-in delays the song by whole beats at the current speed', async () => {
    const { controller, sent } = setup()
    controller.setSpeed(50)
    controller.countInBars = 1
    await controller.play()
    // No analysis: 120 BPM, 4 beats = 2 s of song time = 4 s at half speed.
    expect(sent[0].ctx).toBeCloseTo(LATENCY + 0.03 + 4, 5)
  })

  it('speed trainer: 60% +5% every 3 loops, each step starting exactly at A', async () => {
    const { controller, sent, advance } = setup()
    controller.setLoop({ start: 10, end: 12 })
    controller.startTrainer({ start: 60, step: 5, everyLoops: 3, target: 70 })
    await controller.play()

    // 3 loops at 60% (2 s of song = 3.33 s each), 3 at 65%, then 70% forever.
    advance(3 * (2 / 0.6) + 3 * (2 / 0.65) + 2 * (2 / 0.7) + 0.5)

    const steps = sent.slice(1)
    expect(steps.map((s) => s.rate)).toEqual([0.65, 0.7])
    for (const step of steps) {
      expect(step.input).toBe(10)
      expect(step.loopStart).toBe(10)
      expect(step.loopEnd).toBe(12)
    }
    // The first step lands exactly on the third wrap: start + 2 s (10->12) at 60% x 3.
    const start = sent[0].ctx
    expect(steps[0].ctx).toBeCloseTo(start + 3 * (2 / 0.6), 6)
    expect(steps[1].ctx).toBeCloseTo(steps[0].ctx + 3 * (2 / 0.65), 6)
    expect(controller.trainerStatus?.finished).toBe(true)
    expect(controller.speed).toBe(70)
  })

  it('trainer counts loops across a pause', async () => {
    const { controller, sent, advance } = setup()
    controller.setLoop({ start: 0, end: 1 })
    controller.startTrainer({ start: 50, step: 10, everyLoops: 4, target: 90 })
    await controller.play()
    // 2.5 loops at 50% (2 s per loop), then pause and resume.
    advance(0.15 + 5)
    controller.pause()
    expect(controller.trainerStatus?.loopInStep).toBe(2)
    await controller.play()
    advance(0.15 + 2 * 2 + 0.3)
    // Loops 3 and 4 complete after resuming: the 4th triggers the step to 60%.
    expect(sent.at(-1)?.rate).toBe(0.6)
  })

  it('a manual speed change stops the trainer', async () => {
    const { controller } = setup()
    controller.setLoop({ start: 0, end: 4 })
    controller.startTrainer({ start: 60, step: 5, everyLoops: 2, target: 100 })
    controller.setSpeed(80)
    expect(controller.trainerConfig).toBeNull()
    expect(controller.speed).toBe(80)
  })

  it('seeking while playing restarts from the new spot after one latency', async () => {
    const { controller, sent, advance, ctx } = setup()
    await controller.play()
    advance(1)
    controller.seek(30)
    const seg = sent.at(-1)!
    expect(seg.input).toBe(30)
    expect(seg.ctx).toBeCloseTo(ctx.currentTime + LATENCY + 0.03, 6)
  })

  it('stops at the end of the song and goes back to the start', async () => {
    const { controller, advance } = setup(3)
    await controller.play()
    advance(3.5)
    expect(controller.isPlaying).toBe(false)
    expect(controller.currentTime).toBe(0)
  })

  it('pauses with a clear message when the audio engine stops responding', async () => {
    const { controller, advance, stalled } = setup()
    await controller.play()
    advance(1)
    expect(controller.isPlaying).toBe(true)
    expect(controller.engineError).toBeNull()
    stalled.value = true
    advance(0.2)
    expect(controller.isPlaying).toBe(false)
    expect(controller.engineError).toMatch(/stopped responding/)
  })

  it('turning the loop on past B jumps back to A', async () => {
    const { controller, sent, advance } = setup()
    controller.seek(20)
    await controller.play()
    advance(0.5)
    controller.setLoop({ start: 4, end: 8 })
    expect(sent.at(-1)?.input).toBe(4)
    expect(controller.loopEnabled).toBe(true)
  })
})
