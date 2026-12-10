import { Router } from 'express'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import forge from 'node-forge'
import { arcaConfig, arcaDir } from './config.ts'
import { generateCSR } from './wsaa.ts'
import { lastAuthorized, requestCAE, serverStatus, type InvoiceRequest } from './wsfe.ts'
import { db } from '../db.ts'

export const arcaRouter = Router()

/** Estado de la configuración (sin exponer secretos). */
arcaRouter.get('/status', async (req, res) => {
  const c = arcaConfig()
  let cert: { subject: string; validTo: string } | null = null
  if (c.hasCert) {
    try {
      const x = forge.pki.certificateFromPem(readFileSync(c.certPath, 'utf8'))
      cert = { subject: x.subject.attributes.map((a) => `${a.shortName ?? a.name}=${a.value}`).join(', '), validTo: x.validity.notAfter.toISOString().slice(0, 10) }
    } catch {
      cert = null
    }
  }
  const out: Record<string, unknown> = { env: c.env, cuit: c.cuit || null, ready: c.ready, problems: c.problems, hasCert: c.hasCert, hasKey: c.hasKey, cert, csrAvailable: existsSync(join(arcaDir, 'request.csr')) }
  if (req.query.check === '1') {
    try { out.server = await serverStatus() } catch (e) { out.serverError = (e as Error).message }
  }
  res.json(out)
})

arcaRouter.post('/ultimo', async (req, res) => {
  try {
    const { ptoVta, cbteTipo } = req.body as { ptoVta: number; cbteTipo: number }
    res.json({ numero: await lastAuthorized(Number(ptoVta), Number(cbteTipo)) })
  } catch (e) {
    res.status(502).json({ error: (e as Error).message })
  }
})

arcaRouter.post('/facturar', async (req, res) => {
  const c = arcaConfig()
  if (!c.ready) return res.status(400).json({ error: 'La facturación electrónica no está configurada.', problems: c.problems })
  try {
    res.json(await requestCAE(req.body as InvoiceRequest))
  } catch (e) {
    res.status(502).json({ error: (e as Error).message })
  }
})

/**
 * Genera la clave privada (queda guardada en el servidor) y el pedido de certificado (CSR)
 * para cargar en ARCA. Nunca sobrescribe una clave existente.
 */
arcaRouter.post('/csr', (req, res) => {
  const { cuit, razonSocial, alias } = req.body as { cuit: string; razonSocial: string; alias?: string }
  const clean = String(cuit ?? '').replace(/\D/g, '')
  if (!/^\d{11}$/.test(clean)) return res.status(400).json({ error: 'CUIT inválido (11 dígitos).' })
  if (!razonSocial?.trim()) return res.status(400).json({ error: 'Falta la razón social.' })
  mkdirSync(arcaDir, { recursive: true })
  const keyPath = join(arcaDir, 'private.key')
  const csrPath = join(arcaDir, 'request.csr')
  if (existsSync(keyPath) && existsSync(csrPath)) return res.json({ csr: readFileSync(csrPath, 'utf8'), reused: true })
  const { keyPem, csrPem } = generateCSR(clean, razonSocial.trim(), (alias || 'agromanager').replace(/[^\w-]/g, ''))
  writeFileSync(keyPath, keyPem, { mode: 0o600 })
  writeFileSync(csrPath, csrPem)
  res.json({ csr: csrPem, reused: false })
})

arcaRouter.get('/comprobantes', (_req, res) => {
  res.json(db.prepare('SELECT id, env, cbte_tipo, pto_vta, numero, fecha, doc_nro, total, cae, cae_vto, resultado, created_at FROM arca_comprobantes ORDER BY id DESC LIMIT 200').all())
})
