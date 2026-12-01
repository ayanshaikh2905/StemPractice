import { describe, expect, it } from 'vitest'
import { clampSpeed, speedAfterLoops, trainerStatus, validateTrainer, type TrainerConfig } from './trainer'

// The example from the spec: start 60%, +5% every 3 loops, stop at 100%.
const spec: TrainerConfig = { start: 60, step: 5, everyLoops: 3, target: 100 }

describe('speed trainer', () => {
  it('steps up every N loops', () => {
    expect(speedAfterLoops(spec, 0)).toBe(60)
    expect(speedAfterLoops(spec, 2)).toBe(60)
    expect(speedAfterLoops(spec, 3)).toBe(65)
    expect(speedAfterLoops(spec, 6)).toBe(70)
  })

  it('stops at the target', () => {
    expect(speedAfterLoops(spec, 24)).toBe(100)
    expect(speedAfterLoops(spec, 99)).toBe(100)
    expect(trainerStatus(spec, 24).finished).toBe(true)
  })

  it('does not overshoot a target that is not a whole number of steps', () => {
    const odd = { ...spec, target: 72 }
    expect(speedAfterLoops(odd, 9)).toBe(72)
  })

  it('reports progress inside a step', () => {
    expect(trainerStatus(spec, 4)).toEqual({ speed: 65, loopInStep: 1, everyLoops: 3, nextSpeed: 70, finished: false })
  })

  it('validates settings', () => {
    expect(validateTrainer(spec)).toBeNull()
    expect(validateTrainer({ ...spec, target: 50 })).toMatch(/faster/)
    expect(validateTrainer({ ...spec, everyLoops: 0 })).toMatch(/at least 1/)
    expect(validateTrainer({ ...spec, start: 10 })).toMatch(/between/)
  })

  it('clamps speed to 25..150%', () => {
    expect(clampSpeed(10)).toBe(25)
    expect(clampSpeed(200)).toBe(150)
    expect(clampSpeed(72.4)).toBe(72)
  })
})
