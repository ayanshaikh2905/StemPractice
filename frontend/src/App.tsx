import { useCallback, useEffect, useState } from 'react'
import { ApiError, deleteSong, listSongs } from './api/client'
import type { SongSummary, UploadResult } from './api/types'
import { MetronomeOnly } from './components/MetronomeOnly'
import { SongList } from './components/SongList'
import { SongView } from './components/SongView'
import { UploadPanel } from './components/UploadPanel'

// The view lives in the URL hash (#/songs/<id>, #/metronome) so reloads and back/forward work.
function readHash(): string | null {
  const match = window.location.hash.match(/^#\/songs\/([\w-]+)/)
  return match ? match[1] : null
}

function isMetronomeRoute(): boolean {
  return window.location.hash.startsWith('#/metronome')
}

export function App() {
  const [songs, setSongs] = useState<SongSummary[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(readHash())
  const [listError, setListError] = useState<string | null>(null)
  const [metronomeView, setMetronomeView] = useState(isMetronomeRoute())

  const refresh = useCallback(async () => {
    try {
      setSongs(await listSongs())
      setListError(null)
    } catch (err) {
      setListError(err instanceof ApiError ? err.message : 'Could not reach the backend.')
    }
  }, [])

  useEffect(() => {
    void refresh()
    const onHash = () => {
      setSelectedId(readHash())
      setMetronomeView(isMetronomeRoute())
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [refresh])

  const select = (id: string | null) => {
    window.location.hash = id ? `#/songs/${id}` : ''
    setSelectedId(id)
  }

  const onUploaded = (result: UploadResult) => {
    void refresh()
    select(result.song.id)
  }

  const onDelete = async (id: string) => {
    try {
      await deleteSong(id)
      if (id === selectedId) {
        select(null)
      }
      void refresh()
    } catch (err) {
      window.alert(err instanceof ApiError ? err.message : 'Delete failed.')
    }
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <h1 className="logo">
          Stem<span>Practice</span>
        </h1>
        <UploadPanel onUploaded={onUploaded} />
        <a className={`nav-link${metronomeView ? ' active' : ''}`} href="#/metronome">
          Metronome only
        </a>
        <h2 className="section-title">Library</h2>
        {listError ? (
          <p className="error">{listError}</p>
        ) : (
          <SongList songs={songs} selectedId={selectedId} onSelect={select} onDelete={onDelete} />
        )}
      </aside>
      <main className="main">
        {metronomeView ? (
          <MetronomeOnly key={window.location.hash} />
        ) : selectedId ? (
          <SongView key={selectedId} songId={selectedId} onStatusChange={refresh} />
        ) : (
          <div className="welcome">
            <h2>Play along with any song</h2>
            <p className="muted">
              Upload a track and StemPractice splits it into vocals, drums, bass, guitar, piano and everything else.
              Mute your instrument to play along, or solo it to learn the part.
            </p>
          </div>
        )}
      </main>
    </div>
  )
}
