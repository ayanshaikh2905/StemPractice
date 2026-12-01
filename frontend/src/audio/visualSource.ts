// The song on screen, for the animated background. A plain module value rather than React
// state: the background reads it every animation frame and must not cause re-renders.

import type { BeatAnalysis } from './beats'
import type { PracticeController } from './PracticeController'

export interface VisualSource {
  controller: PracticeController
  analysis: BeatAnalysis | null
}

let current: VisualSource | null = null

export function setVisualSource(source: VisualSource | null): void {
  current = source
}

export function getVisualSource(): VisualSource | null {
  return current
}

// Only clears if this controller is still the one shown (a newer song may have replaced it).
export function clearVisualSource(controller: PracticeController): void {
  if (current?.controller === controller) {
    current = null
  }
}
