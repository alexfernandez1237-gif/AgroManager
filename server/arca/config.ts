/**
 * Configuración de la facturación electrónica de ARCA (ex AFIP).
 *
 * Se define con variables de entorno del servidor (nunca en el navegador):
 *   ARCA_ENV   simulacion | homologacion | produccion   (por defecto: simulacion)
 *   ARCA_CUIT  CUIT del emisor, sin guiones (el del certificado)
 *   ARCA_CERT  ruta al certificado .crt emitido por ARCA   (por defecto data/arca/cert.crt)
 *   ARCA_KEY   ruta a la clave privada .key                 (por defecto data/arca/private.key)
 *
 * En "simulacion" no se contacta a ARCA: se generan números y CAE ficticios,
 * claramente marcados como SIN VALIDEZ FISCAL, para probar el circuito.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export type ArcaEnv = 'simulacion' | 'homologacion' | 'produccion'

const here = dirname(fileURLToPath(import.meta.url))
export const arcaDir = join(here, '..', '..', 'data', 'arca')

export const ENDPOINTS: Record<Exclude<ArcaEnv, 'simulacion'>, { wsaa: string; wsfe: string }> = {
  homologacion: {
    wsaa: process.env.ARCA_WSAA_URL ?? 'https://wsaahomo.afip.gov.ar/ws/services/LoginCms',
    wsfe: process.env.ARCA_WSFE_URL ?? 'https://wswhomo.afip.gov.ar/wsfev1/service.asmx',
  },
  produccion: {
    wsaa: process.env.ARCA_WSAA_URL ?? 'https://wsaa.afip.gov.ar/ws/services/LoginCms',
    wsfe: process.env.ARCA_WSFE_URL ?? 'https://servicios1.afip.gov.ar/wsfev1/service.asmx',
  },
}

export function arcaConfig() {
  const raw = (process.env.ARCA_ENV ?? 'simulacion').toLowerCase()
  const env: ArcaEnv = raw === 'produccion' || raw === 'homologacion' ? raw : 'simulacion'
  const certPath = process.env.ARCA_CERT ?? join(arcaDir, 'cert.crt')
  const keyPath = process.env.ARCA_KEY ?? join(arcaDir, 'private.key')
  const cuit = (process.env.ARCA_CUIT ?? '').replace(/\D/g, '')
  const hasCert = existsSync(certPath)
  const hasKey = existsSync(keyPath)
  const problems: string[] = []
  if (env !== 'simulacion') {
    if (!/^\d{11}$/.test(cuit)) problems.push('Falta ARCA_CUIT (11 dígitos, sin guiones).')
    if (!hasKey) problems.push(`No se encontró la clave privada (${keyPath}).`)
    if (!hasCert) problems.push(`No se encontró el certificado (${certPath}).`)
  }
  return { env, cuit, certPath, keyPath, hasCert, hasKey, ready: env === 'simulacion' || problems.length === 0, problems }
}

export function readCredentials() {
  const c = arcaConfig()
  return { cert: readFileSync(c.certPath, 'utf8'), key: readFileSync(c.keyPath, 'utf8') }
}
