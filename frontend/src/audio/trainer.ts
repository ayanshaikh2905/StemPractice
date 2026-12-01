// Speed trainer: start slow, speed up by `step` every `everyLoops` loops, stop at `target`.

export interface TrainerConfig {
  // Percent, e.g. 60
  start: number
  step: number
  everyLoops: number
  target: number
}

export const DEFAULT_TRAINER: TrainerConfig = { start: 60, step: 5, everyLoops: 3, target: 100 }

export const MIN_SPEED = 25
export const MAX_SPEED = 150

export function clampSpeed(percent: number): number {
  return Math.min(MAX_SPEED, Math.max(MIN_SPEED, Math.round(percent)))
}

export function validateTrainer(config: TrainerConfig): string | null {
  if (config.everyLoops < 1) {
    return 'Loops per step must be at least 1.'
  }
  if (config.step <= 0) {
    return 'The step must be more than 0%.'
  }
  if (config.start < MIN_SPEED || config.target > MAX_SPEED) {
    return `Speeds must be between ${MIN_SPEED}% and ${MAX_SPEED}%.`
  }
  if (config.target <= config.start) {
    return 'The target speed must be faster than the start speed.'
  }
  return null
}

// Speed (percent) after `loops` completed loops.
export function speedAfterLoops(config: TrainerConfig, loops: number): number {
  const steps = Math.floor(loops / config.everyLoops)
  return Math.min(config.target, config.start + steps * config.step)
}

export interface TrainerStatus {
  speed: number
  // Loops done at the current speed, and how many are needed before the next step.
  loopInStep: number
  everyLoops: number
  nextSpeed: number | null
  finished: boolean
}

export function trainerStatus(config: TrainerConfig, loops: number): TrainerStatus {
  const speed = speedAfterLoops(config, loops)
  const finished = speed >= config.target
  return {
    speed,
    loopInStep: loops % config.everyLoops,
    everyLoops: config.everyLoops,
    nextSpeed: finished ? null : Math.min(config.target, speed + config.step),
    finished,
  }
}
