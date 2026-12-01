import type { CSSProperties } from 'react'
import { artHue, initials } from '../utils/format'

interface Props {
  id: string
  title: string
  size?: 'small' | 'large'
}

// Stand-in artwork: the song's initials on a tint derived from its id, so every song keeps
// the same look and the library is easy to scan.
export function ArtTile({ id, title, size = 'small' }: Props) {
  const hue = artHue(id)
  return (
    <span className={`art-tile ${size}`} style={{ '--hue': hue } as CSSProperties} aria-hidden="true">
      {initials(title)}
    </span>
  )
}
