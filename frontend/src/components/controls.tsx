// Shared controls. Native range inputs can't be styled consistently as vertical console
// faders, so the Fader is drawn by hand but keeps full slider keyboard and screen reader support.

import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'

interface FaderProps {
  value: number
  onChange: (value: number) => void
  label: string
  // Double-click returns here.
  defaultValue: number
  color?: string
  dimmed?: boolean
  valueText?: string
  children?: ReactNode
}

const clamp = (value: number) => Math.min(100, Math.max(0, Math.round(value)))

export function Fader({ value, onChange, label, defaultValue, color, dimmed, valueText, children }: FaderProps) {
  const trackRef = useRef<HTMLDivElement>(null)

  const valueAt = (clientY: number) => {
    const rect = trackRef.current!.getBoundingClientRect()
    return clamp((1 - (clientY - rect.top) / rect.height) * 100)
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.currentTarget.focus()
    onChange(valueAt(event.clientY))
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      onChange(valueAt(event.clientY))
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const big = event.shiftKey ? 10 : 2
    const moves: Record<string, number> = {
      ArrowUp: value + big,
      ArrowRight: value + big,
      ArrowDown: value - big,
      ArrowLeft: value - big,
      PageUp: value + 10,
      PageDown: value - 10,
      Home: 0,
      End: 100,
    }
    if (event.key in moves) {
      event.preventDefault()
      // Stop the player's own arrow-key speed shortcut from also firing.
      event.stopPropagation()
      onChange(clamp(moves[event.key]))
    }
  }

  return (
    <div className={`fader${dimmed ? ' dimmed' : ''}`} style={{ '--stem': color, '--v': value / 100 } as CSSProperties}>
      {children}
      <div
        ref={trackRef}
        className="fader-track"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-orientation="vertical"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
        aria-valuetext={valueText}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onKeyDown={onKeyDown}
        onDoubleClick={() => onChange(defaultValue)}
        title="Drag, or use the arrow keys. Double-click to reset."
      >
        <div className="fader-fill" />
        <div className="fader-cap" />
      </div>
    </div>
  )
}

interface SliderProps {
  id?: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (value: number) => void
  label?: string
  // Fill from the middle (for -/+ controls such as pitch and offset).
  centered?: boolean
}

// Native range input (keyboard and accessibility for free) with a filled track.
export function Slider({ id, value, min, max, step = 1, onChange, label, centered }: SliderProps) {
  const at = ((value - min) / (max - min)) * 100
  const from = centered ? Math.min(50, at) : 0
  const to = centered ? Math.max(50, at) : at
  return (
    <input
      id={id}
      className="slider"
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={label}
      onChange={(event) => onChange(Number(event.target.value))}
      style={{ '--from': `${from}%`, '--to': `${to}%` } as CSSProperties}
    />
  )
}

interface SegmentedProps<T extends string | number> {
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
  label: string
  disabled?: boolean
}

export function Segmented<T extends string | number>({ value, options, onChange, label, disabled }: SegmentedProps<T>) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          className={option.value === value ? 'on' : ''}
          onClick={() => onChange(option.value)}
          disabled={disabled}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>
}
