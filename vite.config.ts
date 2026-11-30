import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const webPort = Number(process.env.GLAB_WEB_PORT ?? 5174)
const apiPort = Number(process.env.GLAB_API_PORT ?? 5175)

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: webPort,
    strictPort: true,
    watch: { ignored: ['**/server/data/**', '**/.test-data/**'] },
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: false,
      },
    },
  },
})
