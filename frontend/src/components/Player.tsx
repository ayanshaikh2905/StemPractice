import { useEffect, useState } from 'react'
import { getAnalysis } from '../api/client'
import type { Analysis, Song } from '../api/types'
import type { SnapMode } from '../audio/beats'
import { effectiveGains, initialMixer, sliderToGain, type MixerState } from '../audio/mixer'
import { clearVisualSource, setVisualSource } from '../audio/visualSource'
import { useControllerVersion } from '../hooks/useController'
import { useMetronomeSettings } from '../hooks/useMetronomeSettings'
import { useStemPlayer } from '../hooks/useStemPlayer'
import { formatPercent } from '../utils/format'
import { AnalysisStatus } from './AnalysisStatus'
import { Kbd } from './controls'
import { AlertIcon } from './icons'
import { MetronomePanel } from './MetronomePanel'
import { DEFAULT_MASTER, Mixer } from './Mixer'
import { SpeedPanel } from './SpeedPanel'
import { TrainerPanel } from './TrainerPanel'
import { Transport } from './Transport'

// Text fields own the keyboard; sliders keep their arrow keys but not Space or L.
function keyTarget(target: EventTarget | null): 'text' | 'slider' | 'other' {
  const el = target as HTMLElement | null
  if (!el) {
    return 'other'
  }
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable) {
    return 'text'
  }
  if (el.tagName === 'INPUT') {
    return (el as HTMLInputElement).type === 'range' ? 'slider' : 'text'
  }
  return 'other'
}

export function Player({ song }: { song: Song }) {
  const { controller, progress, label, error } = useStemPlayer(song)
  useControllerVersion(controller)
  const names = song.stems.map((stem) => stem.name)
  const [mixer, setMixer] = useState<MixerState>(() => initialMixer(names))
  const [master, setMaster] = useState(DEFAULT_MASTER)
  const [metro, updateMetro] = useMetronomeSettings()
  const [snap, setSnap] = useState<SnapMode>('beat')
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  // 'missing' = this song has no beat analysis yet (offer to run it).
  const [analysisState, setAnalysisState] = useState<'loading' | 'ready' | 'missing'>('loading')

  const loadAnalysis = async () => {
    try {
      const result = await getAnalysis(song.id)
      setAnalysis(result)
      setAnalysisState(result ? 'ready' : 'missing')
    } catch {
      setAnalysisState('missing')
    }
  }

  useEffect(() => {
    setMixer(initialMixer(names))
    setAnalysis(null)
    setAnalysisState('loading')
    void loadAnalysis()
  }, [song.id])

  useEffect(() => {
    controller?.setAnalysis(analysis)
  }, [controller, analysis])

  // Hand the song to the animated background.
  useEffect(() => {
    if (!controller) {
      return
    }
    setVisualSource({ controller, analysis })
    return () => clearVisualSource(controller)
  }, [controller, analysis])

  useEffect(() => {
    controller?.player.setGains(effectiveGains(mixer))
  }, [controller, mixer])

  useEffect(() => {
    controller?.player.setMasterVolume(sliderToGain(master))
  }, [controller, master])

  useEffect(() => {
    if (!controller) {
      return
    }
    const metronome = controller.metronome
    metronome.setEnabled(metro.enabled)
    metronome.setVolume(sliderToGain(metro.volume))
    metronome.sound = metro.sound
    metronome.offsetSec = metro.offsetMs / 1000
    controller.countInBars = metro.countInBars
  }, [controller, metro])

  // Space = play/pause, L = loop on/off, Up/Down = speed (Shift for 1% steps).
  useEffect(() => {
    if (!controller) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const target = keyTarget(event.target)
      if (target === 'text' || event.ctrlKey || event.metaKey || event.altKey) {
        return
      }
      if (event.code === 'Space') {
        // Stops a focused button from also being "clicked" by the space bar.
        event.preventDefault()
        if (!event.repeat) {
          void controller.toggle()
        }
        return
      }
      if (event.code === 'KeyL' && !event.repeat) {
        controller.toggleLoop()
        return
      }
      if (target === 'slider') {
        return
      }
      const step = event.shiftKey ? 1 : 5
      if (event.code === 'ArrowUp') {
        event.preventDefault()
        controller.setSpeed(controller.speed + step)
      } else if (event.code === 'ArrowDown') {
        event.preventDefault()
        controller.setSpeed(controller.speed - step)
      }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space' && keyTarget(event.target) !== 'text') {
        event.preventDefault()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [controller])

  if (error) {
    return (
      <p className="banner error">
        <AlertIcon size={16} />
        {error}
      </p>
    )
  }

  if (!controller) {
    return (
      <div className="panel loading">
        <div className="loading-row">
          <span>{label}</span>
          <span className="muted">{formatPercent(progress)}</span>
        </div>
        <div className="bar">
          <div className="bar-fill" style={{ width: formatPercent(progress) }} />
        </div>
      </div>
    )
  }

  const summary = analysis ? `${Math.round(analysis.bpm)} BPM · ${analysis.time_signature}/4` : null
  const bpmForTool = analysis ? Math.round(analysis.bpm) : 120
  const beatsForTool = analysis ? analysis.time_signature : 4

  return (
    <div className="player">
      {controller.engineError && (
        <p className="banner error">
          <AlertIcon size={16} />
          {controller.engineError}
        </p>
      )}
      <Transport controller={controller} analysis={analysis} snap={snap} onSnapChange={setSnap} />
      {analysisState === 'missing' && <AnalysisStatus songId={song.id} onAnalyzed={() => void loadAnalysis()} />}
      <div className="workspace">
        <Mixer
          controller={controller}
          names={names}
          mixer={mixer}
          onChange={setMixer}
          onReset={() => setMixer(initialMixer(names))}
          masterVolume={master}
          onMasterVolume={setMaster}
        />
        <SpeedPanel controller={controller} bpm={analysis?.bpm ?? null} />
        <MetronomePanel
          settings={metro}
          onChange={updateMetro}
          onPreview={() => controller.metronome.preview()}
          summary={summary}
          metronomeOnlyHref={`#/metronome?bpm=${bpmForTool}&beats=${beatsForTool}`}
        />
        <TrainerPanel controller={controller} />
      </div>
      <p className="shortcuts">
        <span>
          <Kbd>Space</Kbd> Play / pause
        </span>
        <span>
          <Kbd>L</Kbd> Loop on / off
        </span>
        <span>
          <Kbd>↑</Kbd> <Kbd>↓</Kbd> Speed
        </span>
      </p>
    </div>
  )
}
