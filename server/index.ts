import express from 'express'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { dbPath, tableCounts } from './db.ts'

const here = dirname(fileURLToPath(import.meta.url))
const dist = join(here, '..', 'dist')
const app = express()
const PORT = Number(process.env.PORT ?? 3000)

app.use(express.json({ limit: '2mb' }))

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'agromanager', time: new Date().toISOString() })
})

// Información del backend. En esta preview la app trabaja con datos de
// demostración guardados en el navegador; la base SQLite ya está inicializada
// con el esquema para la futura versión de producción.
app.get('/api/meta', (_req, res) => {
  res.json({ mode: 'preview', storage: 'browser-localStorage', database: { engine: 'sqlite', path: dbPath, tables: tableCounts() } })
})

if (existsSync(dist)) {
  app.use(express.static(dist))
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(dist, 'index.html')))
}

app.listen(PORT, () => {
  console.log(`AgroManager escuchando en http://localhost:${PORT}`)
})
