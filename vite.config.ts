/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

/**
 * Escribe /precache.json con todos los archivos del build, para que el service worker guarde la app completa,
 * y /sw.js con una versión propia de este build (si no cambia el archivo, el navegador no se entera de las novedades).
 */
function precacheList(): Plugin {
  return {
    name: 'agromanager-precache',
    apply: 'build',
    generateBundle(_opts, bundle) {
      // Rutas relativas a la carpeta de la app (sirve tanto en la raíz como en una subcarpeta del link).
      const files = Object.keys(bundle).filter((f) => !f.endsWith('.map') && f !== 'precache.json')
      this.emitFile({ type: 'asset', fileName: 'precache.json', source: JSON.stringify(files) })
      const build = createHash('sha256').update(files.sort().join('|')).digest('hex').slice(0, 10)
      const sw = readFileSync(fileURLToPath(new URL('./sw/sw.js', import.meta.url)), 'utf8').replace("'agromanager-__BUILD__'", `'agromanager-${build}'`)
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: sw })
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
