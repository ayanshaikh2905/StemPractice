import { useEffect, useState } from 'react'
import type { Song } from '../api/types'
import { StemPlayer } from '../audio/StemPlayer'

interface PlayerState {
  player: StemPlayer | null
  progress: number
  label: string
  error: string | null
}

export function useStemPlayer(song: Song): PlayerState {
  const [state, setState] = useState<PlayerState>({ player: null, progress: 0, label: 'Preparing', error: null })

  useEffect(() => {
    const controller = new AbortController()
    let created: StemPlayer | null = null
    setState({ player: null, progress: 0, label: 'Preparing', error: null })

    const stems = song.stems.map((stem) => ({ name: stem.name, url: stem.url }))
    const onProgress = (progress: number, label: string) => {
      if (!controller.signal.aborted) {
        setState((prev) => ({ ...prev, progress, label }))
      }
    }

    StemPlayer.load(stems, onProgress, controller.signal)
      .then((player) => {
        if (controller.signal.aborted) {
          void player.dispose()
          return
        }
        created = player
        setState({ player, progress: 1, label: 'Ready', error: null })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return
        }
        const message = error instanceof Error ? error.message : String(error)
        setState((prev) => ({ ...prev, error: `Could not load the stems: ${message}` }))
      })

    return () => {
      controller.abort()
      if (created) {
        void created.dispose()
      }
    }
  }, [song.id, song.stems.map((s) => s.url).join('|')])

  return state
}
