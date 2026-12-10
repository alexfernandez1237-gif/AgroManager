/** Cliente de la API de facturación del servidor (/api/arca). */
import { sessionFor } from '@/data/sync-client'
export interface ArcaStatus {
  env: 'simulacion' | 'homologacion' | 'produccion'
  cuit: string | null
  ready: boolean
  problems: string[]
  hasCert: boolean
  hasKey: boolean
  cert: { subject: string; validTo: string } | null
  csrAvailable: boolean
  server?: { appServer?: string; dbServer?: string; authServer?: string; simulated: boolean }
  serverError?: string
}
export interface CaeResult {
  env: ArcaStatus['env']
  resultado: 'A' | 'R' | 'P'
  numero: number | null
  cae: string | null
  caeVto: string | null
  observaciones: string[]
  errores: string[]
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  // Versión publicada en internet (GitHub Pages): no hay servidor, así que no se puede facturar.
  if (import.meta.env.VITE_STATIC === '1') throw new Error('En la versión online la facturación electrónica no está disponible: necesita el servidor de AgroManager con tu certificado. Usala desde la computadora con "npm start".')
  let r: Response
  try {
    const auth = sessionFor(window.location.origin)
    const headers: Record<string, string> = { ...(auth ? { Authorization: `Bearer ${auth}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }
    r = await fetch(`/api/arca${path}`, body === undefined ? { headers } : { method: 'POST', headers, body: JSON.stringify(body) })
  } catch {
    throw new Error('No hay conexión con el servidor de AgroManager. Iniciá la app con "npm run dev" o "npm start".')
  }
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error([j.error, ...(j.problems ?? [])].filter(Boolean).join(' ') || `Error ${r.status}`)
  return j as T
}

export const arcaStatus = (check = false) => call<ArcaStatus>(`/status${check ? '?check=1' : ''}`)
export const arcaFacturar = (req: unknown) => call<CaeResult>('/facturar', req)
export const arcaCSR = (cuit: string, razonSocial: string, alias?: string) => call<{ csr: string; reused: boolean }>('/csr', { cuit, razonSocial, alias })
export const ENV_LABEL: Record<ArcaStatus['env'], string> = { simulacion: 'Simulación', homologacion: 'Homologación (pruebas ARCA)', produccion: 'Producción' }
