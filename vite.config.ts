/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

/** Escribe /precache.json con todos los archivos del build, para que el service worker guarde la app completa. */
function precacheList(): Plugin {
  return {
    name: 'agromanager-precache',
    apply: 'build',
    generateBundle(_opts, bundle) {
      // Rutas relativas a la carpeta de la app (sirve tanto en la raíz como en una subcarpeta del link).
      const files = Object.keys(bundle).filter((f) => !f.endsWith('.map') && f !== 'precache.json')
      this.emitFile({ type: 'asset', fileName: 'precache.json', source: JSON.stringify(files) })
    },
  }
}

// VITE_BASE: carpeta donde se publica la app (por ejemplo /AgroManager/ en GitHub Pages). Por defecto, la raíz.
export default defineConfig({
  base: process.env.VITE_BASE || '/',
  plugins: [react(), tailwindcss(), precacheList()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    host: true,
    port: 5173,
    proxy: { '/api': 'http://localhost:3000' },
  },
  // Tests (npm test): cálculos puros, sin navegador.
  test: { include: ['src/**/*.test.ts', 'server/**/*.test.ts'], environment: 'node' },
  build: {
    chunkSizeWarningLimit: 1200,
  },
})
