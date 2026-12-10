import express from 'express'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { db, dbPath } from './db.ts'
import { createSyncStore, syncCors, syncRouter, SyncError } from './sync.ts'
import { canEdit } from '../src/data/permissions.ts'
import { arcaRouter } from './arca/routes.ts'

const here = dirname(fileURLToPath(import.meta.url))
const dist = join(here, '..', 'dist')
const app = express()
const PORT = Number(process.env.PORT ?? 3000)

// Sincronización entre dispositivos (va antes del límite general: los datos completos pueden pesar varios MB).
const sync = createSyncStore(db)
app.use('/api/sync', syncCors(), syncRouter(sync))

app.use(express.json({ limit: '2mb' }))

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'agromanager', time: new Date().toISOString() })
})

// Estado del servidor (lo muestra Configuración general).
app.get('/api/meta', (_req, res) => {
  res.json({ ok: true, mode: 'preview', storage: 'browser-indexeddb', database: dbPath, sync: sync.status().enabled })
})

// Facturación electrónica ARCA.
// - Con la sincronización activada, pide la sesión de un usuario que pueda cargar facturas (administrador o administrativo).
// - Sin sincronización, sólo desde esta misma computadora (o con ARCA_ALLOW_REMOTE=1). Un pedido que llega por un
//   proxy (HTTPS con Caddy o nginx) trae X-Forwarded-For y no cuenta como local.
app.use('/api/arca', (req, res, next) => {
  const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '')
  if (sync.status().enabled) {
    if (!token) { res.status(401).json({ error: 'Iniciá sesión con tu usuario (Configuración → Usuarios) para facturar.' }); return }
    try {
      const u = sync.auth(token || undefined)
      if (canEdit(u.role, 'invoices')) return next()
      res.status(403).json({ error: `Tu usuario (${u.role}) no puede facturar.` })
    } catch (e) {
      res.status(e instanceof SyncError ? e.status : 401).json({ error: e instanceof Error ? e.message : 'Iniciá sesión para facturar.' })
    }
    return
  }
  const ip = req.socket.remoteAddress ?? ''
  const local = (ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1') && !req.headers['x-forwarded-for']
  if (local || process.env.ARCA_ALLOW_REMOTE === '1') return next()
  res.status(403).json({ error: 'La facturación sólo está habilitada desde el equipo donde corre el servidor (o activá la sincronización e iniciá sesión).' })
}, arcaRouter)

if (existsSync(dist)) {
  app.use(express.static(dist))
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(dist, 'index.html')))
}

app.listen(PORT, () => {
  console.log(`AgroManager escuchando en http://localhost:${PORT}`)
})
