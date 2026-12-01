import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// In dev, Vite serves the UI on :5173 and forwards /api to FastAPI on :8000.
const apiTarget = process.env.VITE_API_TARGET ?? 'http://localhost:8000'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': apiTarget,
    },
  },
  test: {
    environment: 'node',
  },
})
