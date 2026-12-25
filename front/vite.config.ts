import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // La API (back/index.ts) va por el mismo origen: sin CORS y con la cookie de sesión
    proxy: {
      '/admin': 'http://localhost:3000',
      '/api': 'http://localhost:3000',
    },
  },
})
