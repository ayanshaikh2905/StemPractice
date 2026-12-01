import { useEffect, useRef, useState } from 'react'
import { snapTime, type BeatAnalysis, type SnapMode } from '../audio/beats'
import { peakRange } from '../audio/peaks'
import { MIN_LOOP_SEC, type PracticeController } from '../audio/PracticeController'

interface Props {
  controller: PracticeController
  analysis: BeatAnalysis | null
  snap: SnapMode
}

const HEIGHT = 112
// Grabbing a loop edge within this many CSS pixels resizes the loop instead of starting a new one.
const EDGE_GRAB_PX = 7
// Movement before a click turns into a drag-select.
const DRAG_THRESHOLD_PX = 4

type Drag =
  | { kind: 'pending'; startX: number; startTime: number }
  | { kind: 'select'; startTime: number; endTime: number }
  | { kind: 'resize'; edge: 'start' | 'end'; other: number; time: number }

function cssVar(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value || fallback
}

// Click to seek, drag to select an A-B loop, drag a loop edge to adjust it.
// Bar lines and beat ticks come from the beat analysis.
export function Waveform({ controller, analysis, snap }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const baseRef = useRef<HTMLCanvasElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const dragRef = useRef<Drag | null>(null)
  const hoverRef = useRef<number | null>(null)
  const [width, setWidth] = useState(0)
  const duration = controller.duration

  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) {
      return
    }
    const observer = new ResizeObserver((entries) => setWidth(Math.floor(entries[0].contentRect.width)))
    observer.observe(wrap)
    return () => observer.disconnect()
  }, [])

  // Static layer: waveform, bar lines, beat ticks. Redrawn only on resize / new analysis.
  useEffect(() => {
    const canvas = baseRef.current
    if (!canvas || width === 0) {
      return
    }
    const dpr = window.devicePixelRatio || 1
    canvas.width = width * dpr
    canvas.height = HEIGHT * dpr
    const g = canvas.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, width, HEIGHT)

    const secPerPx = duration / width
    const mid = HEIGHT / 2
    const waveColor = cssVar('--wave', '#3b4252')
    const barColor = cssVar('--wave-bar', 'rgba(255,255,255,0.14)')
    const beatColor = cssVar('--wave-beat', 'rgba(255,255,255,0.22)')
    const textColor = cssVar('--text-muted', '#8b92a3')

    // Peak amplitude for vertical scale, so quiet songs still fill the view.
    let loudest = 0.05
    for (let i = 1; i < controller.player.peaks.data.length; i += 2) {
      loudest = Math.max(loudest, controller.player.peaks.data[i])
    }
    g.fillStyle = waveColor
    for (let x = 0; x < width; x++) {
      const [min, max] = peakRange(controller.player.peaks, x * secPerPx, (x + 1) * secPerPx)
      const top = mid - (max / loudest) * (mid - 4)
      const bottom = mid - (min / loudest) * (mid - 4)
      g.fillRect(x, top, 1, Math.max(1, bottom - top))
    }

    if (analysis) {
      const pxPerBeat = (60 / Math.max(analysis.bpm, 1)) / secPerPx
      if (pxPerBeat >= 5) {
        g.fillStyle = beatColor
        for (const beat of analysis.beats) {
          g.fillRect(Math.round(beat / secPerPx), HEIGHT - 6, 1, 6)
        }
      }
      // Label every Nth bar so numbers never overlap.
      const pxPerBar = pxPerBeat * analysis.time_signature
      const labelEvery = Math.max(1, Math.ceil(36 / Math.max(pxPerBar, 1)))
      g.font = '10px system-ui, sans-serif'
      analysis.downbeats.forEach((time, index) => {
        const x = Math.round(time / secPerPx)
        g.fillStyle = barColor
        g.fillRect(x, 0, 1, HEIGHT)
        if (index % labelEvery === 0) {
          g.fillStyle = textColor
          g.fillText(String(index + 1), x + 3, 11)
        }
      })
    }
  }, [width, analysis, controller, duration])

  // Moving layer: loop region, selection, hover and playhead, every animation frame.
  useEffect(() => {
    const canvas = overlayRef.current
    if (!canvas || width === 0) {
      return
    }
    const dpr = window.devicePixelRatio || 1
    canvas.width = width * dpr
    canvas.height = HEIGHT * dpr
    const g = canvas.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    const accent = cssVar('--accent', '#4ade80')
    const warning = cssVar('--warning', '#facc15')
    const text = cssVar('--text', '#e7e9ee')
    const xOf = (t: number) => (t / duration) * width

    let frame = 0
    const draw = () => {
      g.clearRect(0, 0, width, HEIGHT)
      const drag = dragRef.current
      let region = controller.loopRegion
      if (drag?.kind === 'select') {
        region = { start: Math.min(drag.startTime, drag.endTime), end: Math.max(drag.startTime, drag.endTime) }
      } else if (drag?.kind === 'resize') {
        region = { start: Math.min(drag.other, drag.time), end: Math.max(drag.other, drag.time) }
      }
      if (region) {
        const active = controller.loopEnabled || drag !== null
        const x0 = xOf(region.start)
        const x1 = xOf(region.end)
        g.globalAlpha = active ? 0.18 : 0.07
        g.fillStyle = warning
        g.fillRect(x0, 0, x1 - x0, HEIGHT)
        g.globalAlpha = active ? 0.9 : 0.35
        g.fillRect(x0 - 1, 0, 2, HEIGHT)
        g.fillRect(x1 - 1, 0, 2, HEIGHT)
        g.globalAlpha = 1
        g.font = 'bold 10px system-ui, sans-serif'
        g.fillStyle = warning
        g.fillText('A', x0 + 4, HEIGHT - 8)
        g.fillText('B', x1 - 11, HEIGHT - 8)
      }
      if (hoverRef.current !== null && !drag) {
        g.globalAlpha = 0.35
        g.fillStyle = text
        g.fillRect(Math.round(hoverRef.current) - 0.5, 0, 1, HEIGHT)
        g.globalAlpha = 1
      }
      const x = xOf(controller.currentTime)
      g.fillStyle = accent
      g.fillRect(Math.round(x) - 1, 0, 2, HEIGHT)
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [width, controller, duration])

  const timeAt = (clientX: number): number => {
    const rect = overlayRef.current!.getBoundingClientRect()
    const fraction = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1)
    return fraction * duration
  }

  const edgeUnder = (clientX: number): 'start' | 'end' | null => {
    const region = controller.loopRegion
    if (!region) {
      return null
    }
    const rect = overlayRef.current!.getBoundingClientRect()
    const x = clientX - rect.left
    const xStart = (region.start / duration) * rect.width
    const xEnd = (region.end / duration) * rect.width
    if (Math.abs(x - xStart) <= EDGE_GRAB_PX) {
      return 'start'
    }
    if (Math.abs(x - xEnd) <= EDGE_GRAB_PX) {
      return 'end'
    }
    return null
  }

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) {
      return
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    const time = timeAt(event.clientX)
    const edge = edgeUnder(event.clientX)
    const region = controller.loopRegion
    if (edge && region) {
      const other = edge === 'start' ? region.end : region.start
      dragRef.current = { kind: 'resize', edge, other, time }
      return
    }
    dragRef.current = { kind: 'pending', startX: event.clientX, startTime: time }
  }

  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    hoverRef.current = event.clientX - rect.left
    const drag = dragRef.current
    event.currentTarget.style.cursor = edgeUnder(event.clientX) || drag?.kind === 'resize' ? 'ew-resize' : 'pointer'
    if (!drag) {
      return
    }
    const time = snapTime(timeAt(event.clientX), analysis, snap)
    if (drag.kind === 'pending' && Math.abs(event.clientX - drag.startX) > DRAG_THRESHOLD_PX) {
      dragRef.current = { kind: 'select', startTime: snapTime(drag.startTime, analysis, snap), endTime: time }
    } else if (drag.kind === 'select') {
      drag.endTime = time
    } else if (drag.kind === 'resize') {
      drag.time = time
    }
  }

  const onPointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current
    dragRef.current = null
    if (!drag) {
      return
    }
    if (drag.kind === 'pending') {
      controller.seek(timeAt(event.clientX))
      return
    }
    const a = drag.kind === 'select' ? drag.startTime : drag.other
    const b = drag.kind === 'select' ? drag.endTime : drag.time
    if (Math.abs(b - a) >= MIN_LOOP_SEC) {
      controller.setLoop({ start: Math.min(a, b), end: Math.max(a, b) })
    }
  }

  return (
    <div className="waveform" ref={wrapRef} style={{ height: HEIGHT }}>
      <canvas ref={baseRef} style={{ width, height: HEIGHT }} />
      <canvas
        ref={overlayRef}
        className="waveform-overlay"
        style={{ width, height: HEIGHT }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => {
          hoverRef.current = null
        }}
        role="slider"
        aria-label="Song position. Click to seek, drag to select a loop."
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(controller.currentTime)}
      />
    </div>
  )
}
