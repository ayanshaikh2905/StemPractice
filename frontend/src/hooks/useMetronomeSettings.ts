import { useEffect, useState } from 'react'
import type { ClickSound } from '../audio/Metronome'

export interface MetronomeSettings {
  enabled: boolean
  // Slider 0..100
  volume: number
  sound: ClickSound
  // The right nudge depends on this computer's audio latency, so it is remembered per browser.
  offsetMs: number
  countInBars: number
}

const KEY = 'stempractice.metronome'

const DEFAULTS: MetronomeSettings = {
  enabled: false,
  volume: 70,
  sound: 'woodblock',
  offsetMs: 0,
  countInBars: 1,
}

function load(): MetronomeSettings {
  try {
    const raw = window.localStorage.getItem(KEY)
    if (!raw) {
      return DEFAULTS
    }
    return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<MetronomeSettings>) }
  } catch {
    return DEFAULTS
  }
}

export function useMetronomeSettings(): [MetronomeSettings, (patch: Partial<MetronomeSettings>) => void] {
  const [settings, setSettings] = useState<MetronomeSettings>(load)

  useEffect(() => {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(settings))
    } catch {
      // Private mode or blocked storage: settings just won't persist.
    }
  }, [settings])

  const update = (patch: Partial<MetronomeSettings>) => setSettings((prev) => ({ ...prev, ...patch }))
  return [settings, update]
}
