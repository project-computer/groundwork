import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { lingui } from '@lingui/vite-plugin'
import path from 'node:path'

export default defineConfig({
  plugins: [react(), lingui({ macroTransform: true }), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
      '@groundwork/hotel-api-client': path.resolve(import.meta.dirname, '../../packages/hotel-api-client/src'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 1421,
    strictPort: true,
    // The Rust API runs separately on :8788; in dev the Vite server forwards API calls.
    proxy: {
      '/v1': 'http://127.0.0.1:8788',
      '/health': 'http://127.0.0.1:8788',
    },
    // Shared fonts and tokens live in the repo root; the dev server must serve them.
    fs: {
      allow: [path.resolve(import.meta.dirname, '..')],
    },
  },
  clearScreen: false,
})
