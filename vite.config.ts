import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  publicDir: false,
  server: { fs: { deny: ['.env*', '**/.git/**', '**/shipping/api/**', '**/shipping/tests/**'] } }
})
