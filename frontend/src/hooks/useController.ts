import { useSyncExternalStore } from 'react'
import type { PracticeController } from '../audio/PracticeController'

const noSubscribe = () => () => {}
const zero = () => 0

// Re-render when the controller's settings change (speed, loop, trainer steps, ...).
export function useControllerVersion(controller: PracticeController | null): number {
  return useSyncExternalStore(controller ? controller.subscribe : noSubscribe, controller ? controller.getVersion : zero)
}
