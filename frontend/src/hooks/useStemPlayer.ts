import { useEffect, useState } from 'react'
import type { Song } from '../api/types'
import { PracticeController } from '../audio/PracticeController'
import { StretchPlayer } from '../audio/StretchPlayer'

interface PlayerState {
  controller: PracticeController | null
  progress: number
  label: string
  error: string | null
}

export function useStemPlayer(song: Song): PlayerState {
  const [state, setState] = useState<PlayerState>({ controller: null, progress: 0, label: 'Preparing', error: null })

  useEffect(() => {
    const abort = new AbortController()
    let created: PracticeController | null = null
    setState({ controller: null, progress: 0, label: 'Preparing', error: null })

    const stems = song.stems.map((stem) => ({ name: stem.name, url: stem.url }))
    const onProgress = (progress: number, label: string) => {
      if (!abort.signal.aborted) {
        setState((prev) => ({ ...prev, progress, label }))
      }
    }

    StretchPlayer.load(stems, onProgress, abort.signal)
      .then((player) => {
        if (abort.signal.aborted) {
          void player.dispose()
          return
        }
        created = new PracticeController(player)
        setState({ controller: created, progress: 1, label: 'Ready', error: null })
      })
      .catch((error: unknown) => {
        if (abort.signal.aborted) {
          return
        }
        const message = error instanceof Error ? error.message : String(error)
        setState((prev) => ({ ...prev, error: `Could not load the stems: ${message}` }))
      })

    return () => {
      abort.abort()
      if (created) {
        void created.dispose()
      }
    }
  }, [song.id, song.stems.map((s) => s.url).join('|')])

  return state
}
