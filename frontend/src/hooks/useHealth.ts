import { useEffect, useState } from 'react'
import { getHealth } from '../api/client'
import type { Health } from '../api/types'

// Fetched once per page load; used to show or hide features that need setup (Spotify keys).
let cached: Promise<Health | null> | null = null

export function useHealth(): Health | null {
  const [health, setHealth] = useState<Health | null>(null)
  useEffect(() => {
    if (!cached) {
      cached = getHealth().catch(() => null)
    }
    let alive = true
    void cached.then((value) => {
      if (alive) {
        setHealth(value)
      }
    })
    return () => {
      alive = false
    }
  }, [])
  return health
}
