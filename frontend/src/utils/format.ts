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

// 1:02.4 — loop points need more precision than the clock display.
export function formatPrecise(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) {
    return '--:--.-'
  }
  const tenths = Math.max(0, Math.round(seconds * 10))
  const minutes = Math.floor(tenths / 600)
  const rest = (tenths % 600) / 10
  return `${minutes}:${rest.toFixed(1).padStart(4, '0')}`
}

// Close in lightness and saturation so no stem shouts over the others, but far enough
// apart in hue to tell six overlapping waves apart.
const STEM_COLORS: Record<string, string> = {
  vocals: '#ff8fab',
  drums: '#ffb36b',
  bass: '#a99bff',
  guitar: '#7fe0a8',
  piano: '#78c6ff',
  other: '#c3cad6',
  rest: '#c3cad6',
}

export function stemColor(name: string): string {
  return STEM_COLORS[name] ?? '#f2d27a'
}

export function stemLabel(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1)
}

// A stable hue per song for its artwork tile, so the library is easy to scan without covers.
export function artHue(id: string): number {
  let hash = 0
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  }
  return hash % 360
}

export function initials(title: string): string {
  const words = title.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) {
    return '♪'
  }
  const letters = words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[1][0]
  return letters.toUpperCase()
}
