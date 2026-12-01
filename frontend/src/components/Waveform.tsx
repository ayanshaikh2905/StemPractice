import { useEffect, useRef, useState } from 'react'
import { snapTime, type BeatAnalysis, type SnapMode } from '../audio/beats'
import { peakMean } from '../audio/peaks'
import { MIN_LOOP_SEC, type PracticeController } from '../audio/PracticeController'

interface Props {
  controller: PracticeController
  analysis: BeatAnalysis | null
  snap: SnapMode
}

const HEIGHT = 128
// Waveform drawn as bars: BAR_PX wide with a 1 px gap.
const BAR_PX = 2
const BAR_STEP = 3
// Room at the top for bar numbers.
const RULER_PX = 16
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
  // The same waveform fully lit; the overlay copies the played part of it every frame.
  const litRef = useRef<HTMLCanvasElement | null>(null)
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
    const mid = RULER_PX + (HEIGHT - RULER_PX) / 2
    const half = (HEIGHT - RULER_PX) / 2 - 6
    const dimColor = cssVar('--wave', 'rgba(255,255,255,0.22)')
    const litColor = cssVar('--wave-lit', '#ffffff')
    const barColor = cssVar('--wave-bar', 'rgba(255,255,255,0.08)')
    const beatColor = cssVar('--wave-beat', 'rgba(255,255,255,0.18)')
    const textColor = cssVar('--text-3', '#6b7180')

    const lit = litRef.current ?? document.createElement('canvas')
    litRef.current = lit
    lit.width = canvas.width
    lit.height = canvas.height
    const l = lit.getContext('2d')!
    l.setTransform(dpr, 0, 0, dpr, 0, 0)

    // Mean loudness per bar, scaled to the loudest bar so quiet songs still fill the view.
    const peaks = controller.player.peaks
    const values: number[] = []
    let loudest = 1e-4
    for (let x = 0; x < width; x += BAR_STEP) {
      const value = peakMean(peaks, x * secPerPx, (x + BAR_STEP) * secPerPx)
      values.push(value)
      loudest = Math.max(loudest, value)
    }
    g.fillStyle = dimColor
    l.fillStyle = litColor
    values.forEach((value, i) => {
      // A gentle curve makes the difference between quiet and loud sections easier to see.
      const amount = Math.pow(value / loudest, 1.4)
      const h = Math.max(1, amount * half)
      const x = i * BAR_STEP
      g.fillRect(x, mid - h, BAR_PX, h * 2)
      l.fillRect(x, mid - h, BAR_PX, h * 2)
    })

    if (analysis) {
      const pxPerBeat = (60 / Math.max(analysis.bpm, 1)) / secPerPx
      if (pxPerBeat >= 6) {
        g.fillStyle = beatColor
        for (const beat of analysis.beats) {
          g.fillRect(Math.round(beat / secPerPx), RULER_PX - 4, 1, 4)
        }
      }
      // Label every Nth bar so numbers never overlap.
      const pxPerBar = pxPerBeat * analysis.time_signature
      const labelEvery = Math.max(1, Math.ceil(40 / Math.max(pxPerBar, 1)))
      g.font = '500 10px "Inter Variable", system-ui, sans-serif'
      analysis.downbeats.forEach((time, index) => {
        const x = Math.round(time / secPerPx)
        if (index % labelEvery === 0) {
          g.fillStyle = barColor
          g.fillRect(x, RULER_PX, 1, HEIGHT - RULER_PX)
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
    const loopColor = cssVar('--loop', '#5eead4')
    const head = cssVar('--playhead', '#ffffff')
    const text = cssVar('--text', '#eceef2')
    const xOf = (t: number) => (t / duration) * width

    let frame = 0
    const draw = () => {
      g.clearRect(0, 0, width, HEIGHT)
      const playX = Math.round(xOf(controller.currentTime))
      const lit = litRef.current
      if (lit && playX > 0) {
        g.drawImage(lit, 0, 0, playX * dpr, HEIGHT * dpr, 0, 0, playX, HEIGHT)
      }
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
        g.globalAlpha = active ? 0.14 : 0.05
        g.fillStyle = loopColor
        g.fillRect(x0, 0, x1 - x0, HEIGHT)
        g.globalAlpha = active ? 0.95 : 0.35
        g.fillRect(x0 - 1, 0, 2, HEIGHT)
        g.fillRect(x1 - 1, 0, 2, HEIGHT)
        // Flags at the top of each edge, labelled A and B.
        g.fillRect(x0, 0, 14, 14)
        g.fillRect(x1 - 14, 0, 14, 14)
        g.globalAlpha = 1
        g.font = '700 9px "Inter Variable", system-ui, sans-serif'
        g.fillStyle = '#0b0d12'
        g.fillText('A', x0 + 4, 10.5)
        g.fillText('B', x1 - 10, 10.5)
      }
      if (hoverRef.current !== null && !drag) {
        g.globalAlpha = 0.35
        g.fillStyle = text
        g.fillRect(Math.round(hoverRef.current) - 0.5, 0, 1, HEIGHT)
        g.globalAlpha = 1
      }
      g.fillStyle = head
      g.fillRect(playX - 1, 0, 2, HEIGHT)
      g.beginPath()
      g.moveTo(playX - 5, 0)
      g.lineTo(playX + 5, 0)
      g.lineTo(playX, 6)
      g.closePath()
      g.fill()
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
