/** Conexión con el servidor de sincronización (server/sync.ts). */
import type { User } from './types'
import type { ServerRecord } from './sync'

export class SyncApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}
/** Sin conexión con el servidor (sin señal, servidor apagado o dirección equivocada). */
export class SyncOfflineError extends Error {}

export type SyncUser = Pick<User, 'id' | 'name' | 'email' | 'role' | 'active'>
export interface SyncResponse { rev: number; schema: number; records: ServerRecord[]; rejected: { coll: string; id: string; reason: string }[] }
export interface LoginResponse { token: string; user: SyncUser; rev: number; schema: number }

/** "agro.midominio.com" → "https://agro.midominio.com"; sin barra final. */
export function normalizeUrl(raw: string): string {
  let u = raw.trim().replace(/\/+$/, '')
  if (!u) return ''
  if (!/^https?:\/\//i.test(u)) u = `${/^(localhost|127\.|192\.168\.|10\.)/.test(u) ? 'http' : 'https'}://${u}`
  try { const x = new URL(u); return `${x.origin}${x.pathname.replace(/\/+$/, '')}` } catch { return '' }
}

export async function syncApi<T>(url: string, path: string, body?: unknown, token?: string, timeoutMs = 60000): Promise<T> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeoutMs)
  let res: Response
  try {
    res = await fetch(`${url}/api/sync${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
    })
  } catch {
    throw new SyncOfflineError(navigator.onLine === false ? 'Sin conexión a internet.' : 'No se pudo conectar con el servidor de sincronización.')
  } finally { clearTimeout(t) }
  const data = await res.json().catch(() => null) as (T & { error?: string }) | null
  if (!res.ok || data === null) {
    if (data === null && res.ok) throw new SyncApiError(502, 'Esa dirección no es un servidor de AgroManager.')
    throw new SyncApiError(res.status, data?.error ?? (res.status === 404 ? 'Esa dirección no es un servidor de AgroManager.' : `Error del servidor (${res.status}).`))
  }
  return data
}

/** ¿Hay un servidor de AgroManager en esa dirección? */
export async function probeServer(url: string): Promise<{ enabled: boolean } | null> {
  try { return await syncApi<{ enabled: boolean }>(url, '/status', undefined, undefined, 6000) } catch { return null }
}

/** Nombre corto del dispositivo (para el registro de sesiones del servidor). */
export function deviceName(): string {
  if (typeof navigator === 'undefined') return 'Dispositivo'
  const ua = navigator.userAgent
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Otro'
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Navegador'
  return `${os} · ${br}`
}

/** Sesión de sincronización activa en este dispositivo (la usa también la facturación, que vive en el mismo servidor). */
let session: { url: string; token: string } | null = null
export const setSession = (s: { url: string; token: string } | null) => { session = s }
/** Token de la sesión si el servidor de sincronización es esa dirección. */
export const sessionFor = (origin: string) => (session && session.url === origin ? session.token : undefined)
