import { useCallback, useEffect, useState } from 'react'
import { ApiError, deleteSong, listSongs } from './api/client'
import type { SongSummary, UploadResult } from './api/types'
import { AmbientBackground } from './components/AmbientBackground'
import { LibraryIcon, LogoMark, MetronomeIcon } from './components/icons'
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

const MOTION_KEY = 'stempractice.motion'

// The animated background can be switched off (it is also still under reduced-motion).
function useMotionSetting(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      return window.localStorage.getItem(MOTION_KEY) !== 'off'
    } catch {
      return true
    }
  })
  const update = (next: boolean) => {
    setOn(next)
    try {
      window.localStorage.setItem(MOTION_KEY, next ? 'on' : 'off')
    } catch {
      // Storage blocked: the choice lasts until the page is reloaded.
    }
  }
  return [on, update]
}

export function App() {
  const [songs, setSongs] = useState<SongSummary[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(readHash())
  const [listError, setListError] = useState<string | null>(null)
  const [metronomeView, setMetronomeView] = useState(isMetronomeRoute())
  const [motion, setMotion] = useMotionSetting()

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

  const libraryActive = !metronomeView

  return (
    <>
      <AmbientBackground enabled={motion} />
      <div className="app">
        <aside className="sidebar">
          <a className="brand" href="#" onClick={() => select(null)}>
            <LogoMark />
            <span>StemPractice</span>
          </a>
          <UploadPanel onUploaded={onUploaded} />

          <nav className="nav" aria-label="Main">
            <a className={`nav-link${libraryActive && !selectedId ? ' active' : ''}`} href="#" onClick={() => select(null)}>
              <LibraryIcon size={16} />
              Library
              <span className="nav-count">{songs.length}</span>
            </a>
            <a className={`nav-link${metronomeView ? ' active' : ''}`} href="#/metronome">
              <MetronomeIcon size={16} />
              Metronome
            </a>
          </nav>

          <div className="sidebar-section">
            <h2 className="section-title">Songs</h2>
            {listError ? (
              <p className="form-error">{listError}</p>
            ) : (
              <SongList songs={songs} selectedId={selectedId} onSelect={select} onDelete={onDelete} />
            )}
          </div>

          <footer className="sidebar-footer">
            <label className="switch small">
              <input type="checkbox" checked={motion} onChange={(event) => setMotion(event.target.checked)} />
              <span className="switch-track" aria-hidden="true" />
              <span className="switch-label">Animated background</span>
            </label>
          </footer>
        </aside>

        <main className="main">
          {metronomeView ? (
            <MetronomeOnly key={window.location.hash} />
          ) : selectedId ? (
            <SongView key={selectedId} songId={selectedId} onStatusChange={refresh} />
          ) : (
            <section className="welcome">
              <p className="eyebrow">Practice studio</p>
              <h1 className="welcome-title">
                Learn any part.
                <br />
                <span className="dim">Of any song.</span>
              </h1>
              <p className="welcome-copy">
                Add a track and it is split into vocals, drums, bass, guitar, piano and everything else. Mute your
                instrument to play along, solo it to learn the part, and slow it down without changing the pitch.
              </p>
              <UploadPanel onUploaded={onUploaded} variant="hero" />
              <ul className="features">
                <li>
                  <strong>Six stems</strong>
                  <span>Separated on your GPU, cached for next time.</span>
                </li>
                <li>
                  <strong>Any speed</strong>
                  <span>25 to 150 percent, pitch untouched.</span>
                </li>
                <li>
                  <strong>On the beat</strong>
                  <span>Metronome, count-in and loops locked to the song.</span>
                </li>
              </ul>
            </section>
          )}
        </main>
      </div>
    </>
  )
}
