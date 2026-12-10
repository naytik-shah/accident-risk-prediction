import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  // API_PORT (client/.env) must match PORT in server/.env. Defaults to 5000;
  // on macOS set both to 5001, because AirPlay Receiver holds port 5000.
  const apiPort = loadEnv(mode, import.meta.dirname, '').API_PORT || 5000
  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      proxy: { '/api': `http://localhost:${apiPort}` },
    },
  }
})
