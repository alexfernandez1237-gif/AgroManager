/**
 * Motor de la sincronización del lado de la app: cada tanto (y un ratito después de cada cambio) manda lo que
 * cambió desde la última vez y trae lo que cargaron los demás. Sin señal sigue funcionando todo en el
 * dispositivo; los cambios quedan pendientes y se suben cuando vuelve la conexión.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import type { DB, ID, User } from './types'
import { CURRENT_VERSION } from './migrations'
import { normalize } from './normalize'
import { writeSync, type SyncSaved } from './persist'
import { dbFromRecords, diffDB, mergeResponse } from './sync'
import { SyncApiError, SyncOfflineError, deviceName, normalizeUrl, setSession, syncApi, type LoginResponse, type SyncResponse } from './sync-client'

export type SyncPhase = 'off' | 'idle' | 'syncing' | 'ok' | 'offline' | 'error' | 'expired' | 'outdated'
export interface SyncInfo {
  /** Hay sesión de sincronización en este dispositivo. */
  on: boolean
  url?: string
  userId?: ID
  phase: SyncPhase
  message?: string
  lastSync: string | null
  /** Cambios de este dispositivo que todavía no llegaron al servidor. */
  pending: number
  /** Algo que el servidor no aceptó (por permisos). */
  notice?: string
}
export interface SyncActions {
  syncNow: () => Promise<void>
  /** Primer dispositivo: sube los datos y crea la contraseña del administrador. */
  syncSetup: (url: string, user: User, password: string) => Promise<void>
  /** Entrar desde otro dispositivo: reemplaza los datos de este por los del servidor (guardando antes una copia). */
  syncLogin: (url: string, email: string, password: string) => Promise<{ replaced: boolean }>
  syncLogout: () => Promise<void>
  syncSetPassword: (userId: ID, password: string, current?: string) => Promise<void>
  /** Ids de los usuarios que ya tienen contraseña en el servidor. */
  syncCredentialed: () => Promise<ID[]>
}

const INTERVAL = 30000
const errorPhase = (e: unknown): Pick<SyncInfo, 'phase' | 'message'> => {
  if (e instanceof SyncOfflineError) return { phase: 'offline', message: e.message }
  if (e instanceof SyncApiError) return { phase: e.status === 401 || e.status === 403 ? 'expired' : e.status === 426 ? 'outdated' : 'error', message: e.message }
  return { phase: 'error', message: e instanceof Error ? e.message : String(e) }
}
const plural = (n: number, s: string, p: string) => `${n} ${n === 1 ? s : p}`
/** Cambios propios sin subir (sin contar las entradas del registro de actividad, que viajan con ellos). */
const pendingOf = (base: DB, cur: DB) => diffDB(base, cur).filter((c) => c.coll !== 'changeLog').length

export function useSyncEngine(o: { latest: MutableRefObject<DB>; put: (db: DB) => void; backupNow: (reason: string) => Promise<void>; initial: SyncSaved | null; disabled?: boolean }) {
  const { latest, put, backupNow, disabled } = o
  const ref = useRef<SyncSaved | null>(o.initial)
  // La facturación (mismo servidor) usa la misma sesión.
  useState(() => { setSession(o.initial && { url: o.initial.url, token: o.initial.token }); return 0 })
  const [who, setWho] = useState(() => o.initial && { url: o.initial.url, userId: o.initial.userId })
  const [info, setInfo] = useState<Omit<SyncInfo, 'on' | 'url' | 'userId'>>({ phase: o.initial ? 'idle' : 'off', lastSync: o.initial?.lastSync ?? null, pending: 0 })
  const inflight = useRef<Promise<unknown> | null>(null)
  const again = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const runRef = useRef<() => Promise<unknown>>(async () => null)

  const schedule = useCallback((ms = 1500) => {
    if (!ref.current || disabled) return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => { void runRef.current() }, ms)
  }, [disabled])

  const keep = async (s: SyncSaved | null) => {
    ref.current = s
    setSession(s && { url: s.url, token: s.token })
    setWho(s && { url: s.url, userId: s.userId })
    await writeSync(s)
  }

  /** Una vuelta de sincronización. Devuelve el error si falló (no lo lanza). */
  const once = async (): Promise<unknown> => {
    const s = ref.current
    if (!s || disabled) return null
    setInfo((i) => ({ ...i, phase: 'syncing' }))
    try {
      const sent = latest.current
      const changes = diffDB(s.base, sent)
      const res = await syncApi<SyncResponse>(s.url, '', { since: s.rev, schema: CURRENT_VERSION, changes }, s.token)
      const cur = ref.current
      if (!cur || cur.token !== s.token) return null // se salió mientras tanto
      const m = mergeResponse(s.base, sent, latest.current, res.records)
      const lastSync = new Date().toISOString()
      const next: SyncSaved = { ...cur, rev: res.rev, base: m.base, lastSync }
      ref.current = next
      if (res.records.length || res.rev !== s.rev) await writeSync(next)
      if (m.applied) put(m.local)
      const pending = pendingOf(m.base, latest.current)
      const r = res.rejected
      setInfo({ phase: 'ok', lastSync, pending, notice: r.length ? `El servidor no aceptó ${plural(r.length, 'cambio', 'cambios')}: ${r[0].reason}` : undefined })
      if (pending) schedule(500)
      return null
    } catch (e) {
      let pending = 0
      try { pending = pendingOf(s.base, latest.current) } catch { /* noop */ }
      setInfo((i) => ({ ...i, ...errorPhase(e), pending }))
      return e
    }
  }
  const run = (): Promise<unknown> => {
    if (inflight.current) { again.current = true; return inflight.current }
    const p = once().finally(() => {
      inflight.current = null
      if (again.current) { again.current = false; schedule(300) }
    })
    inflight.current = p
    return p
  }
  runRef.current = run

  // Cada 30 segundos con la app a la vista, y enseguida al volver la señal o volver a la app.
  useEffect(() => {
    if (!who || disabled) return
    schedule(400)
    const iv = setInterval(() => { if (document.visibilityState === 'visible') void runRef.current() }, INTERVAL)
    const onVis = () => { if (document.visibilityState === 'visible') schedule(200) }
    const onOnline = () => schedule(200)
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('online', onOnline)
    return () => { clearInterval(iv); clearTimeout(timer.current); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('online', onOnline) }
  }, [who, disabled, schedule])

  const actions = useMemo<SyncActions>(() => ({
    async syncNow() {
      if (inflight.current) await inflight.current
      const e = await runRef.current()
      if (e) throw e
    },
    async syncSetup(rawUrl, user, password) {
      const url = normalizeUrl(rawUrl)
      if (!url) throw new Error('Revisá la dirección del servidor.')
      const db = latest.current
      const r = await syncApi<LoginResponse>(url, '/setup', { userId: user.id, password, schema: CURRENT_VERSION, device: deviceName(), changes: diffDB(null, db) })
      const at = new Date().toISOString()
      await keep({ url, token: r.token, userId: r.user.id, userName: r.user.name, rev: r.rev, base: db, lastSync: at })
      setInfo({ phase: 'ok', lastSync: at, pending: 0 })
    },
    async syncLogin(rawUrl, email, password) {
      const url = normalizeUrl(rawUrl)
      if (!url) throw new Error('Revisá la dirección del servidor.')
      const r = await syncApi<LoginResponse>(url, '/login', { email: email.trim(), password, device: deviceName() })
      const cur = ref.current
      const at = new Date().toISOString()
      // Volver a entrar después de que venció la sesión: se sigue desde donde estaba, sin perder lo pendiente.
      if (cur && cur.url === url && cur.userId === r.user.id) {
        await keep({ ...cur, token: r.token, userName: r.user.name })
        setInfo((i) => ({ ...i, phase: 'idle', message: undefined }))
        await runRef.current()
        return { replaced: false }
      }
      const data = await syncApi<SyncResponse>(url, '', { since: 0, schema: CURRENT_VERSION, changes: [] }, r.token)
      await backupNow('Antes de entrar con la sincronización (datos que había en este dispositivo)')
      const next = normalize(dbFromRecords(latest.current, data.records, CURRENT_VERSION))
      put(next)
      await keep({ url, token: r.token, userId: r.user.id, userName: r.user.name, rev: data.rev, base: next, lastSync: at })
      setInfo({ phase: 'ok', lastSync: at, pending: 0 })
      return { replaced: true }
    },
    async syncLogout() {
      const s = ref.current
      if (s) syncApi(s.url, '/logout', {}, s.token, 8000).catch(() => {})
      await keep(null)
      setInfo({ phase: 'off', lastSync: null, pending: 0 })
    },
    async syncSetPassword(userId, password, current) {
      const s = ref.current
      if (!s) throw new Error('La sincronización no está activa en este dispositivo.')
      // Primero se sube lo pendiente, así el servidor ya conoce al usuario nuevo.
      if (inflight.current) await inflight.current
      const e = await runRef.current()
      if (e) throw e
      await syncApi(s.url, '/password', { userId, password, current }, s.token)
    },
    async syncCredentialed() {
      const s = ref.current
      if (!s) return []
      const r = await syncApi<{ credentialed: ID[] }>(s.url, '/me', undefined, s.token, 10000)
      return r.credentialed
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [])

  const sync: SyncInfo = useMemo(() => ({ ...info, on: !!who, url: who?.url, userId: who?.userId }), [info, who])
  return { sync, schedule, actions }
}
