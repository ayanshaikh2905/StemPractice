export function formatTime(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) {
    return '--:--'
  }
  const whole = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(whole / 60)
  const secs = whole % 60
  return `${minutes}:${secs.toString().padStart(2, '0')}`
}

export function formatPercent(fraction: number): string {
  return `${Math.round(fraction * 100)}%`
}

const STEM_COLORS: Record<string, string> = {
  vocals: '#f472b6',
  drums: '#fb923c',
  bass: '#a78bfa',
  guitar: '#4ade80',
  piano: '#60a5fa',
  other: '#94a3b8',
  rest: '#94a3b8',
}

export function stemColor(name: string): string {
  return STEM_COLORS[name] ?? '#facc15'
}

export function stemLabel(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1)
}
