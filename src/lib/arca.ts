/** Cliente de la API de facturación del servidor (/api/arca). */
import { sessionFor } from '@/data/sync-client'
import { validate, type InvoiceRequest } from './arca-rules'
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

// En desarrollo, la pista técnica; en la versión publicada, qué significa para quien la usa.
const NO_SERVER = import.meta.env.DEV
  ? 'No hay conexión con el servidor de facturación de AgroManager. Iniciá la app con "npm start" (o "npm run dev") para emitir facturas.'
  : 'Esta versión todavía no está conectada con ARCA, así que no puede pedir el CAE. Podés ver y preparar todo lo demás.'

async function call<T>(path: string, body?: unknown): Promise<T> {
  // Versión publicada en internet (GitHub Pages): no hay servidor para el certificado.
  if (IS_ONLINE_DEMO) throw new Error('En la versión online sólo se puede facturar en modo prueba. Para facturar con validez fiscal hace falta el servidor de AgroManager con tu certificado de ARCA.')
  let r: Response
  try {
    const auth = sessionFor(window.location.origin)
    const headers: Record<string, string> = { ...(auth ? { Authorization: `Bearer ${auth}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }
    r = await fetch(`/api/arca${path}`, body === undefined ? { headers } : { method: 'POST', headers, body: JSON.stringify(body) })
  } catch {
    throw new Error(NO_SERVER)
  }
  const j = await r.json().catch(() => ({}))
  // 502-504 sin cuerpo: el proxy no llega al servidor (no está iniciado).
  if (!r.ok && r.status >= 502 && r.status <= 504 && !j.error) throw new Error(NO_SERVER)
  if (!r.ok) throw new Error([j.error, ...(j.problems ?? [])].filter(Boolean).join(' ') || `Error ${r.status}`)
  return j as T
}

/** Versión publicada en internet (sin servidor): la facturación funciona en modo prueba, sin validez fiscal. */
export const IS_ONLINE_DEMO = import.meta.env.VITE_STATIC === '1'

const DEMO_STATUS: ArcaStatus = {
  env: 'simulacion', cuit: null, ready: true, problems: [], hasCert: false, hasKey: false, cert: null, csrAvailable: false,
  server: { simulated: true },
}

export const arcaStatus = (check = false) =>
  IS_ONLINE_DEMO ? Promise.resolve(DEMO_STATUS) : call<ArcaStatus>(`/status${check ? '?check=1' : ''}`)

/**
 * Pide el CAE. En la versión online se simula como lo hace el servidor en modo "simulación":
 * mismas validaciones, número siguiente al último de prueba y un CAE inventado.
 */
export async function arcaFacturar(req: InvoiceRequest, lastSimulated = 0): Promise<CaeResult> {
  if (!IS_ONLINE_DEMO) return call<CaeResult>('/facturar', req)
  const errores = validate(req)
  if (errores.length) return { env: 'simulacion', resultado: 'R', numero: null, cae: null, caeVto: null, observaciones: [], errores }
  const vto = new Date(req.fecha + 'T12:00:00')
  vto.setDate(vto.getDate() + 10)
  const cae = String(Date.now()).slice(-8) + String(Math.floor(Math.random() * 1e6)).padStart(6, '0')
  return { env: 'simulacion', resultado: 'A', numero: lastSimulated + 1, cae, caeVto: vto.toISOString().slice(0, 10), observaciones: ['Comprobante de PRUEBA: sin validez fiscal.'], errores: [] }
}
export const arcaCSR = (cuit: string, razonSocial: string, alias?: string) => call<{ csr: string; reused: boolean }>('/csr', { cuit, razonSocial, alias })
export const ENV_LABEL: Record<ArcaStatus['env'], string> = { simulacion: IS_ONLINE_DEMO ? 'Modo prueba' : 'Simulación', homologacion: 'Homologación (pruebas ARCA)', produccion: 'Producción' }
