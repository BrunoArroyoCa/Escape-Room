import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  server: {
    // 5173 es el panel de empresa (front/); Better Auth acepta los dos orígenes
    port: 5174,
    strictPort: true,
    // La API (back/index.ts) va por el mismo origen: sin CORS y con la cookie de sesión
    proxy: {
      '/play': 'http://localhost:3000',
      '/api': 'http://localhost:3000',
    },
  },
})
