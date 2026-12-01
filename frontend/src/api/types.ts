export type SongStatus = 'pending' | 'processing' | 'ready' | 'failed'
export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed'
export type JobStep = 'queued' | 'converting' | 'separating' | 'analyzing' | 'done'

export interface Job {
  id: string
  song_id: string
  kind: string
  status: JobStatus
  step: JobStep
  progress: number
  message: string | null
  error_code: string | null
  error_message: string | null
  created_at: string
  updated_at: string
}

export interface Stem {
  name: string
  separator: string
  media_type: string
  url: string
}

// Spotify metadata shown with the uploaded audio (no Spotify audio is ever used).
export interface SpotifyTrack {
  spotify_id: string
  title: string
  artists: string
  album: string | null
  image_url: string | null
  duration_ms: number
  release_year: number | null
  url: string
}

export interface SongSummary {
  id: string
  // From the file's tags or name; prefer `spotify` for display when present.
  title: string
  artist: string | null
  duration_sec: number | null
  status: SongStatus
  created_at: string
  spotify: SpotifyTrack | null
}

export interface Health {
  status: string
  ffmpeg: boolean
  job_backend: string
  spotify_configured: boolean
}

export interface AnalysisSummary {
  bpm: number
  time_signature: number
  tracker: string
}

export interface Analysis extends AnalysisSummary {
  song_id: string
  beats: number[]
  downbeats: number[]
  created_at: string
}

export interface Song extends SongSummary {
  original_filename: string
  stems: Stem[]
  latest_job: Job | null
  analysis: AnalysisSummary | null
}

export interface UploadResult {
  song: Song
  job: Job | null
  cached: boolean
  warnings: string[]
}
