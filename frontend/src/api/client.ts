import type { Analysis, Health, Job, Song, SongSummary, SpotifyTrack, UploadResult } from './types'

export class ApiError extends Error {
  code: string
  status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

async function parseError(response: Response): Promise<ApiError> {
  try {
    const body = await response.json()
    if (body?.error?.message) {
      return new ApiError(body.error.code, body.error.message, response.status)
    }
    if (body?.detail) {
      return new ApiError('bad_request', JSON.stringify(body.detail), response.status)
    }
  } catch {
    // Not JSON: fall through to a generic message.
  }
  return new ApiError('http_error', `Request failed (${response.status})`, response.status)
}

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url)
  if (!response.ok) {
    throw await parseError(response)
  }
  return response.json() as Promise<T>
}

export function listSongs(): Promise<SongSummary[]> {
  return getJson('/api/songs')
}

export function getSong(id: string): Promise<Song> {
  return getJson(`/api/songs/${id}`)
}

export function getJob(id: string): Promise<Job> {
  return getJson(`/api/jobs/${id}`)
}

// Null when the song has not been analyzed yet.
export async function getAnalysis(songId: string): Promise<Analysis | null> {
  const response = await fetch(`/api/songs/${songId}/analysis`)
  if (response.status === 404) {
    return null
  }
  if (!response.ok) {
    throw await parseError(response)
  }
  return response.json() as Promise<Analysis>
}

export async function analyzeSong(songId: string): Promise<Job> {
  const response = await fetch(`/api/songs/${songId}/analysis`, { method: 'POST' })
  if (!response.ok) {
    throw await parseError(response)
  }
  return response.json() as Promise<Job>
}

export function getHealth(): Promise<Health> {
  return getJson('/api/health')
}

export function previewSpotify(url: string): Promise<SpotifyTrack> {
  return getJson(`/api/spotify/track?url=${encodeURIComponent(url)}`)
}

export async function linkSpotify(songId: string, url: string): Promise<Song> {
  const response = await fetch(`/api/songs/${songId}/spotify`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  })
  if (!response.ok) {
    throw await parseError(response)
  }
  return response.json() as Promise<Song>
}

export async function unlinkSpotify(songId: string): Promise<void> {
  const response = await fetch(`/api/songs/${songId}/spotify`, { method: 'DELETE' })
  if (!response.ok) {
    throw await parseError(response)
  }
}

export async function deleteSong(id: string): Promise<void> {
  const response = await fetch(`/api/songs/${id}`, { method: 'DELETE' })
  if (!response.ok) {
    throw await parseError(response)
  }
}

// XHR instead of fetch because fetch can't report upload progress.
export function uploadSong(
  file: File,
  spotifyUrl: string | null,
  onProgress: (fraction: number) => void,
): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const form = new FormData()
    form.append('file', file)
    if (spotifyUrl) {
      form.append('spotify_url', spotifyUrl)
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(event.loaded / event.total)
      }
    }
    xhr.onerror = () => reject(new ApiError('network', 'Could not reach the server. Is the backend running?', 0))
    xhr.onload = () => {
      let body: unknown = null
      try {
        body = JSON.parse(xhr.responseText)
      } catch {
        body = null
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(body as UploadResult)
        return
      }
      const error = (body as { error?: { code: string; message: string } } | null)?.error
      if (error) {
        reject(new ApiError(error.code, error.message, xhr.status))
        return
      }
      reject(new ApiError('http_error', `Upload failed (${xhr.status})`, xhr.status))
    }

    xhr.open('POST', '/api/songs')
    xhr.send(form)
  })
}
