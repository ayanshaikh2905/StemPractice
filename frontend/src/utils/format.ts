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

interface Displayable {
  title: string
  artist: string | null
  spotify: { title: string; artists: string } | null
}

// Spotify's title/artist win over the file's own tags when a track is linked.
export function displayTitle(song: Displayable): string {
  return song.spotify?.title ?? song.title
}

export function displayArtist(song: Displayable): string | null {
  return song.spotify?.artists ?? song.artist
}
