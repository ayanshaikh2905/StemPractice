// Full-screen backdrop: one translucent wave per stem, drawn behind the glass panels.
//
//   - Each wave's height follows its stem's real loudness (after the mixer), so muting the
//     drums flattens the drum wave and soloing the bass leaves only the bass moving.
//   - Every detected beat sends a pulse through all waves; bar starts pulse harder.
//   - Paused or on the library, the waves drift slowly at rest.
//
// It reads the playing song from visualSource every frame, so React never re-renders for it.

import { useEffect, useRef } from 'react'
import { beatPulse, Follower, waveY } from '../audio/visuals'
import { getVisualSource } from '../audio/visualSource'
import { stemColor } from '../utils/format'

const IDLE_STEMS = ['vocals', 'drums', 'bass', 'guitar', 'piano', 'other']
// Rendering above 1.5x device pixels costs a lot and the soft waves don't need it.
const MAX_PIXEL_RATIO = 1.5
// Horizontal distance between wave points, in CSS pixels.
const POINT_SPACING = 10
// Longer frames (tab switch, debugger) are clamped so the waves don't jump.
const MAX_FRAME_SEC = 0.1

interface Props {
  enabled: boolean
}

function hexToRgb(hex: string): [number, number, number] {
  const value = parseInt(hex.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

export function AmbientBackground({ enabled }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) {
      return
    }
    const g = canvas.getContext('2d')
    if (!g) {
      return
    }
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let width = 0
    let height = 0

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO)
      width = window.innerWidth
      height = window.innerHeight
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
      g.setTransform(ratio, 0, 0, ratio, 0, 0)
    }
    resize()
    window.addEventListener('resize', resize)

    // Smoothed per-stem loudness, overall energy, the beat flash and how "awake" the scene is.
    const stemFollowers = IDLE_STEMS.map(() => new Follower(0.05, 0.4))
    const energy = new Follower(0.15, 0.8)
    const flash = new Follower(0.008, 0.12)
    const awake = new Follower(0.5, 1.4)
    let levels = new Float32Array(IDLE_STEMS.length + 1)
    let phase = 0
    let last = performance.now()
    let frame = 0

    const draw = (now: number) => {
      const dt = Math.min((now - last) / 1000, MAX_FRAME_SEC)
      last = now

      const source = getVisualSource()
      const controller = source?.controller
      const playing = !!controller && controller.isPlaying && !controller.isCountingIn
      const names = controller ? controller.player.stemNames : IDLE_STEMS
      while (stemFollowers.length < names.length) {
        stemFollowers.push(new Follower(0.05, 0.4))
      }
      if (levels.length !== names.length + 1) {
        levels = new Float32Array(names.length + 1)
      }
      if (playing) {
        controller.player.readLevels(levels)
      } else {
        levels.fill(0)
      }

      let pulse = 0
      if (playing && source) {
        const beat = beatPulse(source.analysis, controller.heardTime, controller.speed / 100)
        pulse = beat.strength * (beat.downbeat ? 1 : 0.6)
      }
      const wake = awake.update(playing ? 1 : 0, dt)
      const loud = energy.update(levels[names.length] ?? 0, dt)
      const hit = flash.update(pulse, dt)
      // Louder music makes the waves flow faster; at rest they barely drift.
      phase += dt * (0.12 + 0.55 * loud * wake + 0.25 * hit)

      g.clearRect(0, 0, width, height)
      g.globalCompositeOperation = 'lighter'

      // Soft light behind the waves that swells on each beat.
      const glowY = height * 0.52
      const glowRadius = Math.max(width, height) * (0.45 + 0.08 * hit)
      const glow = g.createRadialGradient(width / 2, glowY, 0, width / 2, glowY, glowRadius)
      glow.addColorStop(0, `rgba(160, 175, 255, ${0.05 + 0.07 * hit * wake + 0.04 * loud * wake})`)
      glow.addColorStop(1, 'rgba(160, 175, 255, 0)')
      g.fillStyle = glow
      g.fillRect(0, 0, width, height)

      const count = names.length
      const centre = height * 0.52
      // The bundle of waves fans out as the music gets louder.
      const spread = Math.min(height * 0.022, 16) * (1 + 1.4 * loud * wake)
      const points = Math.max(16, Math.ceil(width / POINT_SPACING))

      for (let i = 0; i < count; i++) {
        const level = stemFollowers[i].update(levels[i] ?? 0, dt)
        const [r, gr, b] = hexToRgb(stemColor(names[i]))
        const seed = i + 1
        const baseY = centre + (i - (count - 1) / 2) * spread
        const rest = height * 0.018
        const amplitude = rest + height * wake * (0.26 * level * level + 0.09 * hit * (0.4 + level))
        const alpha = 0.35 + 0.5 * wake * (0.3 + 0.7 * level)

        const edge = g.createLinearGradient(0, 0, width, 0)
        edge.addColorStop(0, `rgba(${r}, ${gr}, ${b}, 0)`)
        edge.addColorStop(0.5, `rgba(${r}, ${gr}, ${b}, ${alpha})`)
        edge.addColorStop(1, `rgba(${r}, ${gr}, ${b}, 0)`)

        // Ribbon: the wave and a slower echo of it, filled faintly between them.
        g.beginPath()
        for (let p = 0; p <= points; p++) {
          const x = p / points
          const y = baseY + waveY(x, phase, seed, amplitude)
          if (p === 0) {
            g.moveTo(x * width, y)
          } else {
            g.lineTo(x * width, y)
          }
        }
        for (let p = points; p >= 0; p--) {
          const x = p / points
          g.lineTo(x * width, baseY + waveY(x, phase * 0.8 + 0.9, seed + 0.35, amplitude * 0.35))
        }
        g.closePath()
        g.globalAlpha = 0.22
        g.fillStyle = edge
        g.fill()

        // The bright edge, with a wide faint stroke under it as a cheap glow.
        g.beginPath()
        for (let p = 0; p <= points; p++) {
          const x = p / points
          const y = baseY + waveY(x, phase, seed, amplitude)
          if (p === 0) {
            g.moveTo(x * width, y)
          } else {
            g.lineTo(x * width, y)
          }
        }
        g.strokeStyle = edge
        g.globalAlpha = 0.14
        g.lineWidth = 14
        g.stroke()
        g.globalAlpha = 0.9
        g.lineWidth = 1.4
        g.stroke()
      }
      g.globalAlpha = 1
      g.globalCompositeOperation = 'source-over'

      if (!reduceMotion.matches) {
        frame = requestAnimationFrame(draw)
      }
    }

    if (enabled) {
      frame = requestAnimationFrame(draw)
    } else {
      g.clearRect(0, 0, canvas.width, canvas.height)
    }
    // With reduced motion only the first frame is drawn; redraw when the window changes.
    const redrawOnce = () => {
      if (enabled && reduceMotion.matches) {
        frame = requestAnimationFrame(draw)
      }
    }
    window.addEventListener('resize', redrawOnce)

    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', resize)
      window.removeEventListener('resize', redrawOnce)
    }
  }, [enabled])

  return (
    <div className="ambient" aria-hidden="true">
      <canvas ref={canvasRef} className="ambient-waves" />
      <div className="ambient-grain" />
    </div>
  )
}
