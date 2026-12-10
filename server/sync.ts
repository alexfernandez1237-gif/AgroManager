/**
 * Sincronización entre dispositivos.
 *
 * El servidor guarda cada registro (venta, movimiento, lote…) con un número de revisión. Cada dispositivo
 * manda lo que cambió desde su última sincronización y recibe lo que cambiaron los demás. Gana el último
 * cambio que llega. Cada cambio se controla contra el rol del usuario (src/data/permissions.ts), así que
 * un usuario de solo lectura no puede modificar nada aunque arme el pedido a mano.
 *
 * Las contraseñas se guardan con scrypt y sal; las sesiones, como hash del token.
 */
import express, { Router, type NextFunction, type Request, type Response } from 'express'
import type { DatabaseSync } from 'node:sqlite'
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { canEdit, ROLES, SYNC_COLLECTIONS } from '../src/data/permissions.ts'

export class SyncError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

export interface SyncUser { id: string; name: string; email: string; role: string; active: boolean }
export interface InChange { coll: string; id: string; data: unknown }
export interface OutRecord { coll: string; id: string; data: unknown; rev: number; by?: string; at?: string }

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sync_records (coll TEXT NOT NULL, id TEXT NOT NULL, data TEXT, rev INTEGER NOT NULL, by TEXT, at TEXT, PRIMARY KEY (coll, id));
CREATE INDEX IF NOT EXISTS sync_records_rev ON sync_records (rev);
CREATE TABLE IF NOT EXISTS sync_credentials (user_id TEXT PRIMARY KEY, salt TEXT NOT NULL, hash TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sync_sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, device TEXT, created_at TEXT NOT NULL, last_seen TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sync_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`
const COLLS = new Set([...SYNC_COLLECTIONS, 'settings'])
const SESSION_DAYS = 120
const MIN_PASSWORD = 8

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
function hashPassword(password: string, salt = randomBytes(16).toString('hex')) {
  return { salt, hash: scryptSync(password, salt, 64).toString('hex') }
}
function checkPassword(password: string, salt: string, hash: string) {
  const a = scryptSync(password, salt, 64)
  const b = Buffer.from(hash, 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}
function validPassword(p: unknown): string {
  if (typeof p !== 'string' || p.length < MIN_PASSWORD) throw new SyncError(400, `La contraseña tiene que tener al menos ${MIN_PASSWORD} caracteres.`)
  if (p.length > 200) throw new SyncError(400, 'La contraseña es demasiado larga.')
  return p
}
const asUser = (r: unknown): SyncUser | undefined => {
  if (!r || typeof r !== 'object') return undefined
  const u = r as Record<string, unknown>
  return typeof u.id === 'string' ? { id: u.id, name: String(u.name ?? ''), email: String(u.email ?? ''), role: String(u.role ?? ''), active: u.active !== false } : undefined
}

/** Lógica de la sincronización sobre una base SQLite (el servidor usa la de data/, los tests una en memoria). */
export function createSyncStore(db: DatabaseSync, now: () => Date = () => new Date()) {
  db.exec(SCHEMA)
  const getMeta = (k: string) => (db.prepare('SELECT value FROM sync_meta WHERE key = ?').get(k) as { value: string } | undefined)?.value
  const setMeta = (k: string, v: string | number) => db.prepare('INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, String(v))
  const rev = () => Number(getMeta('rev') ?? 0)
  const schema = () => Number(getMeta('schema') ?? 0)
  const hasCredentials = () => ((db.prepare('SELECT COUNT(*) AS n FROM sync_credentials').get() as { n: number }).n > 0)
  const record = (coll: string, id: string) => {
    const r = db.prepare('SELECT data FROM sync_records WHERE coll = ? AND id = ?').get(coll, id) as { data: string | null } | undefined
    return r?.data ? JSON.parse(r.data) as unknown : null
  }
  const users = () => (db.prepare("SELECT data FROM sync_records WHERE coll = 'users' AND data IS NOT NULL").all() as { data: string }[]).map((r) => asUser(JSON.parse(r.data))).filter((u): u is SyncUser => !!u)
  const userById = (id: string) => asUser(record('users', id))
  const credentialed = () => new Set((db.prepare('SELECT user_id FROM sync_credentials').all() as { user_id: string }[]).map((r) => r.user_id))

  function newSession(userId: string, device: unknown) {
    const token = randomBytes(32).toString('base64url')
    const at = now().toISOString()
    db.prepare('INSERT INTO sync_sessions (token_hash, user_id, device, created_at, last_seen) VALUES (?, ?, ?, ?, ?)').run(sha(token), userId, String(device ?? '').slice(0, 120), at, at)
    return token
  }
  function write(changes: InChange[], by: string, r: number) {
    const at = now().toISOString()
    const st = db.prepare('INSERT INTO sync_records (coll, id, data, rev, by, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(coll, id) DO UPDATE SET data = excluded.data, rev = excluded.rev, by = excluded.by, at = excluded.at')
    for (const c of changes) st.run(c.coll, c.id, c.data === null ? null : JSON.stringify(c.data), r, by, at)
  }
  function validChanges(x: unknown): InChange[] {
    if (!Array.isArray(x)) throw new SyncError(400, 'Pedido inválido.')
    return x.map((c) => {
      const o = c as Record<string, unknown>
      if (!o || typeof o.coll !== 'string' || !COLLS.has(o.coll) || typeof o.id !== 'string' || !o.id || o.id.length > 120) throw new SyncError(400, 'Pedido inválido: registro sin tabla o sin id.')
      if (o.data !== null && (typeof o.data !== 'object' || Array.isArray(o.data))) throw new SyncError(400, 'Pedido inválido: datos de un registro.')
      if (o.data !== null && o.coll !== 'settings' && (o.data as Record<string, unknown>).id !== o.id) throw new SyncError(400, 'Pedido inválido: el id no coincide.')
      return { coll: o.coll, id: o.id, data: o.data }
    })
  }
  function checkSchema(s: unknown) {
    const v = Number(s)
    if (!Number.isInteger(v) || v < 1) throw new SyncError(400, 'Falta la versión de los datos.')
    if (v < schema()) throw new SyncError(426, 'Esta app es una versión anterior a la de los datos del servidor: recargá la página para actualizarla.')
    if (v > schema()) setMeta('schema', v)
  }

  return {
    status: () => ({ enabled: hasCredentials(), rev: rev(), schema: schema() }),

    /** Primer dispositivo: sube todos los datos y crea la contraseña del administrador. */
    setup(body: { userId?: unknown; password?: unknown; schema?: unknown; device?: unknown; changes?: unknown }) {
      if (hasCredentials()) throw new SyncError(409, 'La sincronización ya está activada en este servidor: entrá con tu email y contraseña.')
      const password = validPassword(body.password)
      const changes = validChanges(body.changes)
      const u = asUser(changes.find((c) => c.coll === 'users' && c.id === body.userId)?.data)
      if (!u) throw new SyncError(400, 'Falta el usuario administrador en los datos.')
      if (u.role !== 'Administrador' || !u.active) throw new SyncError(403, 'Solo un administrador activo puede activar la sincronización.')
      if (!u.email.includes('@')) throw new SyncError(400, 'El administrador necesita un email para entrar desde otros dispositivos.')
      db.exec('BEGIN')
      try {
        checkSchema(body.schema)
        write(changes, u.id, 1)
        setMeta('rev', 1)
        const { salt, hash } = hashPassword(password)
        db.prepare('INSERT INTO sync_credentials (user_id, salt, hash, updated_at) VALUES (?, ?, ?, ?)').run(u.id, salt, hash, now().toISOString())
        const token = newSession(u.id, body.device)
        db.exec('COMMIT')
        return { token, user: u, rev: 1, schema: schema() }
      } catch (e) { db.exec('ROLLBACK'); throw e }
    },

    login(body: { email?: unknown; password?: unknown; device?: unknown }) {
      const email = String(body.email ?? '').trim().toLowerCase()
      const fail = new SyncError(401, 'Email o contraseña incorrectos.')
      const u = users().find((x) => x.email.trim().toLowerCase() === email)
      const cred = u && (db.prepare('SELECT salt, hash FROM sync_credentials WHERE user_id = ?').get(u.id) as { salt: string; hash: string } | undefined)
      if (!u || !cred || !checkPassword(String(body.password ?? ''), cred.salt, cred.hash)) throw fail
      if (!u.active) throw new SyncError(403, 'Tu usuario está dado de baja. Pedile al administrador que lo active.')
      return { token: newSession(u.id, body.device), user: u, rev: rev(), schema: schema() }
    },

    /** Usuario de un token (o error 401). */
    auth(token: string | undefined): SyncUser {
      if (!token) throw new SyncError(401, 'Iniciá sesión para sincronizar.')
      const s = db.prepare('SELECT user_id, last_seen FROM sync_sessions WHERE token_hash = ?').get(sha(token)) as { user_id: string; last_seen: string } | undefined
      if (!s) throw new SyncError(401, 'La sesión venció o se cerró: volvé a entrar.')
      if (now().getTime() - new Date(s.last_seen).getTime() > SESSION_DAYS * 86400000) {
        db.prepare('DELETE FROM sync_sessions WHERE token_hash = ?').run(sha(token))
        throw new SyncError(401, 'La sesión venció: volvé a entrar.')
      }
      const u = userById(s.user_id)
      if (!u || !u.active) throw new SyncError(403, 'Tu usuario fue dado de baja.')
      db.prepare('UPDATE sync_sessions SET last_seen = ? WHERE token_hash = ?').run(now().toISOString(), sha(token))
      return u
    },
    logout(token: string | undefined) { if (token) db.prepare('DELETE FROM sync_sessions WHERE token_hash = ?').run(sha(token)) },

    /** Recibe los cambios del dispositivo y devuelve todo lo que cambió desde `since`. */
    sync(user: SyncUser, body: { since?: unknown; schema?: unknown; changes?: unknown }) {
      const since = Math.max(0, Number(body.since) || 0)
      const changes = validChanges(body.changes ?? [])
      const rejected: { coll: string; id: string; reason: string }[] = []
      let accepted = changes.filter((c) => {
        if (canEdit(user.role, c.coll)) return true
        rejected.push({ coll: c.coll, id: c.id, reason: `Tu usuario (${user.role}) no puede modificar esos datos.` })
        return false
      })
      // Siempre tiene que quedar al menos un administrador activo que pueda entrar.
      const userChanges = accepted.filter((c) => c.coll === 'users')
      if (userChanges.length) {
        const after = new Map(users().map((u) => [u.id, u]))
        for (const c of userChanges) { const u = asUser(c.data); if (u) after.set(c.id, u); else after.delete(c.id) }
        const creds = credentialed()
        if (![...after.values()].some((u) => u.role === 'Administrador' && u.active && creds.has(u.id))) {
          for (const c of userChanges) rejected.push({ coll: c.coll, id: c.id, reason: 'Tiene que quedar al menos un administrador activo con contraseña.' })
          accepted = accepted.filter((c) => c.coll !== 'users')
        }
        for (const c of accepted.filter((x) => x.coll === 'users')) { const u = asUser(c.data); if (u && !ROLES.includes(u.role as never)) throw new SyncError(400, `Rol desconocido: ${u.role}.`) }
      }
      db.exec('BEGIN')
      try {
        checkSchema(body.schema)
        let r = rev()
        if (accepted.length) { r += 1; write(accepted, user.id, r); setMeta('rev', r) }
        db.exec('COMMIT')
        const rows = db.prepare(`SELECT coll, id, data, rev, by, at FROM sync_records WHERE rev > ?${since === 0 ? ' AND data IS NOT NULL' : ''} ORDER BY rev`).all(since) as { coll: string; id: string; data: string | null; rev: number; by: string | null; at: string | null }[]
        const records: OutRecord[] = rows.map((x) => ({ coll: x.coll, id: x.id, data: x.data === null ? null : JSON.parse(x.data), rev: x.rev, by: x.by ?? undefined, at: x.at ?? undefined }))
        // Lo rechazado vuelve como está en el servidor, para que el dispositivo lo deshaga.
        const got = new Set(records.map((x) => `${x.coll}|${x.id}`))
        for (const x of rejected) if (!got.has(`${x.coll}|${x.id}`)) { got.add(`${x.coll}|${x.id}`); records.push({ coll: x.coll, id: x.id, data: record(x.coll, x.id), rev: r }) }
        return { rev: r, schema: schema(), records, rejected }
      } catch (e) { try { db.exec('ROLLBACK') } catch { /* ya cerrada */ } throw e }
    },

    /** Contraseña de un usuario: el administrador pone la de cualquiera; cada uno cambia la suya con la actual. */
    setPassword(actor: SyncUser, body: { userId?: unknown; password?: unknown; current?: unknown }) {
      const userId = String(body.userId ?? '')
      const target = userById(userId)
      if (!target) throw new SyncError(404, 'Ese usuario todavía no está en el servidor: sincronizá y probá de nuevo.')
      if (!target.email.includes('@')) throw new SyncError(400, 'El usuario necesita un email para poder entrar.')
      const password = validPassword(body.password)
      if (actor.role !== 'Administrador') {
        if (actor.id !== userId) throw new SyncError(403, 'Solo el administrador puede poner la contraseña de otro usuario.')
        const cred = db.prepare('SELECT salt, hash FROM sync_credentials WHERE user_id = ?').get(userId) as { salt: string; hash: string } | undefined
        if (!cred || !checkPassword(String(body.current ?? ''), cred.salt, cred.hash)) throw new SyncError(403, 'La contraseña actual no es correcta.')
      }
      const { salt, hash } = hashPassword(password)
      db.prepare('INSERT INTO sync_credentials (user_id, salt, hash, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET salt = excluded.salt, hash = excluded.hash, updated_at = excluded.updated_at').run(userId, salt, hash, now().toISOString())
      // Cambiar la contraseña cierra las otras sesiones de ese usuario.
      db.prepare('DELETE FROM sync_sessions WHERE user_id = ? AND user_id != ?').run(userId, actor.id)
      return { ok: true }
    },

    /** Quiénes tienen contraseña (para mostrarlo en la lista de usuarios). */
    credentialed: () => [...credentialed()],
  }
}
export type SyncStore = ReturnType<typeof createSyncStore>

// ───────────────────────── Rutas HTTP ─────────────────────────
const bearer = (req: Request) => (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '') || undefined

/** Intentos de entrada por IP y email: hasta 10 cada 15 minutos. */
const attempts = new Map<string, { n: number; until: number }>()
function throttle(key: string) {
  const t = Date.now()
  const a = attempts.get(key)
  if (a && a.until > t && a.n >= 10) throw new SyncError(429, 'Demasiados intentos. Esperá unos minutos y probá de nuevo.')
  if (!a || a.until <= t) attempts.set(key, { n: 1, until: t + 15 * 60000 })
  else a.n++
}

export function syncRouter(store: SyncStore) {
  const r = Router()
  r.use(express.json({ limit: '60mb' }))
  const auth = (req: Request, res: Response, next: NextFunction) => { res.locals.user = store.auth(bearer(req)); next() }
  r.get('/status', (_req, res) => { res.json(store.status()) })
  r.post('/setup', (req, res) => { res.json(store.setup(req.body ?? {})) })
  r.post('/login', (req, res) => {
    throttle(`${req.socket.remoteAddress}|${String(req.body?.email ?? '').toLowerCase()}`)
    res.json(store.login(req.body ?? {}))
  })
  r.post('/logout', (req, res) => { store.logout(bearer(req)); res.json({ ok: true }) })
  r.get('/me', auth, (_req, res) => { res.json({ user: res.locals.user, credentialed: store.credentialed() }) })
  r.post('/password', auth, (req, res) => { res.json(store.setPassword(res.locals.user, req.body ?? {})) })
  r.post('/', auth, (req, res) => { res.json(store.sync(res.locals.user, req.body ?? {})) })
  r.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyncError) { res.status(err.status).json({ error: err.message }); return }
    const e = err as { type?: string; status?: number }
    if (e?.type === 'entity.too.large') { res.status(413).json({ error: 'Los datos son demasiado grandes para mandarlos de una vez.' }); return }
    if (e?.status === 400) { res.status(400).json({ error: 'Pedido inválido.' }); return }
    console.error(err)
    res.status(500).json({ error: 'Error del servidor al sincronizar.' })
  })
  return r
}

/** CORS para usar el servidor desde la app publicada en otro dominio (SYNC_ORIGINS=https://... separados por coma). */
export function syncCors(origins = (process.env.SYNC_ORIGINS ?? '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean)) {
  return (req: Request, res: Response, next: NextFunction) => {
    const o = req.headers.origin
    if (o && origins.includes(o)) {
      res.setHeader('Access-Control-Allow-Origin', o)
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      res.setHeader('Access-Control-Max-Age', '600')
    }
    if (req.method === 'OPTIONS') { res.status(204).end(); return }
    next()
  }
}
