import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/camera-media': {
        target: 'https://cam-dd.synology.me',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/camera-media/, ''),
      },
    },
  },
})
