import express from 'express'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { dbPath, tableCounts } from './db.ts'
import { arcaRouter } from './arca/routes.ts'
import { aiRouter } from './ai/routes.ts'

const here = dirname(fileURLToPath(import.meta.url))
const dist = join(here, '..', 'dist')
const app = express()
const PORT = Number(process.env.PORT ?? 3000)

app.use(express.json({ limit: '10mb' }))

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'agromanager', time: new Date().toISOString() })
})

// Información del backend. En esta preview la app trabaja con datos de
// demostración guardados en el navegador; la base SQLite ya está inicializada
// con el esquema para la futura versión de producción.
app.get('/api/meta', (_req, res) => {
  res.json({ mode: 'preview', storage: 'browser-localStorage', database: { engine: 'sqlite', path: dbPath, tables: tableCounts() } })
})

// Facturación electrónica ARCA. Mientras la app no tenga inicio de sesión, sólo se
// aceptan pedidos desde esta misma computadora (o con ARCA_ALLOW_REMOTE=1).
app.use('/api/arca', (req, res, next) => {
  const ip = req.socket.remoteAddress ?? ''
  const local = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1'
  if (local || process.env.ARCA_ALLOW_REMOTE === '1') return next()
  res.status(403).json({ error: 'La facturación sólo está habilitada desde el equipo donde corre el servidor.' })
}, arcaRouter)

// Asistente con IA (opcional): misma regla, sólo desde este equipo salvo AI_ALLOW_REMOTE=1,
// para que nadie más en la red consuma la clave de la API.
app.use('/api/ai', (req, res, next) => {
  const ip = req.socket.remoteAddress ?? ''
  const local = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1'
  if (local || process.env.AI_ALLOW_REMOTE === '1') return next()
  res.status(403).json({ error: 'El asistente sólo está habilitado desde el equipo donde corre el servidor.' })
}, aiRouter)

if (existsSync(dist)) {
  app.use(express.static(dist))
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(dist, 'index.html')))
}

app.listen(PORT, () => {
  console.log(`AgroManager escuchando en http://localhost:${PORT}`)
})
