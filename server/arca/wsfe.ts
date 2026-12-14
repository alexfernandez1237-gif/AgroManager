/**
 * WSFEv1: factura electrónica de ARCA (comprobantes A, B, C y notas de crédito).
 * Documentación oficial: "Manual para el desarrollador — Factura Electrónica WSFEv1".
 */
import { db } from '../db.ts'
import { arcaConfig, ENDPOINTS, type ArcaEnv } from './config.ts'
import { getTicket } from './wsaa.ts'
import { escapeXml, postSoap, tag, tags } from './soap.ts'

const NS = 'http://ar.gov.afip.dif.FEV1/'

export interface InvoiceRequest {
  cbteTipo: number // 1 A, 6 B, 11 C, 3/8/13 notas de crédito
  ptoVta: number
  concepto: 1 | 2 | 3 // 1 productos
  docTipo: number // 80 CUIT, 96 DNI, 99 consumidor final
  docNro: string
  condIvaReceptor: number // 1 RI, 4 exento, 5 CF, 6 monotributo
  fecha: string // YYYY-MM-DD
  neto: number
  iva: { id: number; base: number; importe: number }[]
  total: number
  asoc?: { tipo: number; ptoVta: number; nro: number; cuit?: string; fecha?: string }
}
export interface InvoiceResult {
  env: ArcaEnv
  resultado: 'A' | 'R' | 'P'
  numero: number | null
  cae: string | null
  caeVto: string | null
  observaciones: string[]
  errores: string[]
}

const r2 = (n: number) => (Math.round(n * 100) / 100).toFixed(2)
const ymd = (iso: string) => iso.replace(/-/g, '')
const fromYmd = (s?: string) => (s && /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null)

function auth(token: string, sign: string, cuit: string) {
  return `<ar:Auth><ar:Token>${token}</ar:Token><ar:Sign>${sign}</ar:Sign><ar:Cuit>${cuit}</ar:Cuit></ar:Auth>`
}
function envelope(op: string, inner: string) {
  return `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="${NS}"><soap:Header/><soap:Body><ar:${op}>${inner}</ar:${op}></soap:Body></soap:Envelope>`
}
function errorsOf(xml: string) {
  return tags(xml, 'Err').map((e) => `${tag(e, 'Code')}: ${tag(e, 'Msg')}`)
}

/** Validaciones locales antes de enviar (evitan rechazos evitables). */
export function validate(req: InvoiceRequest): string[] {
  const e: string[] = []
  const isC = [11, 12, 13].includes(req.cbteTipo)
  if (!(req.ptoVta >= 1 && req.ptoVta <= 99998)) e.push('Punto de venta inválido.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(req.fecha)) e.push('Fecha inválida.')
  if (req.docTipo === 80 && !/^\d{11}$/.test(req.docNro)) e.push('El CUIT del receptor debe tener 11 dígitos.')
  if (req.docTipo === 99 && req.docNro !== '0') e.push('Para consumidor final sin identificar el documento debe ser 0.')
  if ([1, 2, 3].includes(req.cbteTipo) && req.docTipo !== 80) e.push('La factura A requiere CUIT del receptor.')
  const ivaSum = req.iva.reduce((s, x) => s + x.importe, 0)
  const baseSum = req.iva.reduce((s, x) => s + x.base, 0)
  if (!isC && Math.abs(baseSum - req.neto) > 0.01) e.push('La suma de bases de IVA no coincide con el neto.')
  if (Math.abs(req.neto + (isC ? 0 : ivaSum) - req.total) > 0.01) e.push('El total no coincide con neto + IVA.')
  if (req.total <= 0) e.push('El total debe ser mayor a cero.')
  if ([3, 8, 13].includes(req.cbteTipo) && !req.asoc) e.push('La nota de crédito debe indicar el comprobante asociado.')
  return e
}

export function buildDetail(req: InvoiceRequest, numero: number, cuitEmisor: string) {
  const isC = [11, 12, 13].includes(req.cbteTipo)
  const asoc = req.asoc
    ? `<ar:CbtesAsoc><ar:CbteAsoc><ar:Tipo>${req.asoc.tipo}</ar:Tipo><ar:PtoVta>${req.asoc.ptoVta}</ar:PtoVta><ar:Nro>${req.asoc.nro}</ar:Nro><ar:Cuit>${req.asoc.cuit ?? cuitEmisor}</ar:Cuit>${req.asoc.fecha ? `<ar:CbteFch>${ymd(req.asoc.fecha)}</ar:CbteFch>` : ''}</ar:CbteAsoc></ar:CbtesAsoc>`
    : ''
  const iva = !isC && req.iva.length
    ? `<ar:Iva>${req.iva.map((x) => `<ar:AlicIva><ar:Id>${x.id}</ar:Id><ar:BaseImp>${r2(x.base)}</ar:BaseImp><ar:Importe>${r2(x.importe)}</ar:Importe></ar:AlicIva>`).join('')}</ar:Iva>`
    : ''
  return `<ar:FECAEDetRequest><ar:Concepto>${req.concepto}</ar:Concepto><ar:DocTipo>${req.docTipo}</ar:DocTipo><ar:DocNro>${escapeXml(req.docNro)}</ar:DocNro><ar:CbteDesde>${numero}</ar:CbteDesde><ar:CbteHasta>${numero}</ar:CbteHasta><ar:CbteFch>${ymd(req.fecha)}</ar:CbteFch><ar:ImpTotal>${r2(req.total)}</ar:ImpTotal><ar:ImpTotConc>0.00</ar:ImpTotConc><ar:ImpNeto>${r2(isC ? req.total : req.neto)}</ar:ImpNeto><ar:ImpOpEx>0.00</ar:ImpOpEx><ar:ImpTrib>0.00</ar:ImpTrib><ar:ImpIVA>${r2(isC ? 0 : req.iva.reduce((s, x) => s + x.importe, 0))}</ar:ImpIVA><ar:MonId>PES</ar:MonId><ar:MonCotiz>1</ar:MonCotiz><ar:CondicionIVAReceptorId>${req.condIvaReceptor}</ar:CondicionIVAReceptorId>${asoc}${iva}</ar:FECAEDetRequest>`
}

export async function serverStatus() {
  const c = arcaConfig()
  if (c.env === 'simulacion') return { appServer: 'OK', dbServer: 'OK', authServer: 'OK', simulated: true }
  const xml = await postSoap(ENDPOINTS[c.env].wsfe, `${NS}FEDummy`, envelope('FEDummy', ''))
  return { appServer: tag(xml, 'AppServer'), dbServer: tag(xml, 'DbServer'), authServer: tag(xml, 'AuthServer'), simulated: false }
}

export async function lastAuthorized(ptoVta: number, cbteTipo: number): Promise<number> {
  const c = arcaConfig()
  if (c.env === 'simulacion') {
    const row = db.prepare('SELECT MAX(numero) AS n FROM arca_comprobantes WHERE env = ? AND pto_vta = ? AND cbte_tipo = ? AND resultado = ?').get('simulacion', ptoVta, cbteTipo, 'A') as { n: number | null }
    return row.n ?? 0
  }
  const t = await getTicket(c.env)
  const xml = await postSoap(ENDPOINTS[c.env].wsfe, `${NS}FECompUltimoAutorizado`,
    envelope('FECompUltimoAutorizado', `${auth(t.token, t.sign, c.cuit)}<ar:PtoVta>${ptoVta}</ar:PtoVta><ar:CbteTipo>${cbteTipo}</ar:CbteTipo>`))
  const errs = errorsOf(xml)
  if (errs.length) throw new Error(errs.join(' · '))
  return Number(tag(xml, 'CbteNro') ?? 0)
}

export async function requestCAE(req: InvoiceRequest): Promise<InvoiceResult> {
  const c = arcaConfig()
  const local = validate(req)
  if (local.length) return { env: c.env, resultado: 'R', numero: null, cae: null, caeVto: null, observaciones: [], errores: local }

  const numero = (await lastAuthorized(req.ptoVta, req.cbteTipo)) + 1
  let result: InvoiceResult
  let raw: string
  if (c.env === 'simulacion') {
    const cae = String(Date.now()).slice(-8) + String(Math.floor(Math.random() * 1e6)).padStart(6, '0')
    const vto = new Date(req.fecha + 'T12:00:00')
    vto.setDate(vto.getDate() + 10)
    result = { env: c.env, resultado: 'A', numero, cae, caeVto: vto.toISOString().slice(0, 10), observaciones: ['Comprobante SIMULADO: sin validez fiscal.'], errores: [] }
    raw = '<simulacion/>'
  } else {
    const t = await getTicket(c.env)
    const body = envelope('FECAESolicitar', `${auth(t.token, t.sign, c.cuit)}<ar:FeCAEReq><ar:FeCabReq><ar:CantReg>1</ar:CantReg><ar:PtoVta>${req.ptoVta}</ar:PtoVta><ar:CbteTipo>${req.cbteTipo}</ar:CbteTipo></ar:FeCabReq><ar:FeDetReq>${buildDetail(req, numero, c.cuit)}</ar:FeDetReq></ar:FeCAEReq>`)
    raw = await postSoap(ENDPOINTS[c.env].wsfe, `${NS}FECAESolicitar`, body)
    const det = tag(raw, 'FECAEDetResponse') ?? ''
    result = {
      env: c.env,
      resultado: (tag(det, 'Resultado') ?? tag(raw, 'Resultado') ?? 'R') as 'A' | 'R' | 'P',
      numero,
      cae: tag(det, 'CAE') || null,
      caeVto: fromYmd(tag(det, 'CAEFchVto')),
      observaciones: tags(det, 'Obs').map((o) => `${tag(o, 'Code')}: ${tag(o, 'Msg')}`),
      errores: errorsOf(raw),
    }
    if (result.resultado !== 'A') result.numero = null
  }
  db.prepare('INSERT INTO arca_comprobantes (env, cbte_tipo, pto_vta, numero, fecha, doc_tipo, doc_nro, total, cae, cae_vto, resultado, request_json, response_xml) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(c.env, req.cbteTipo, req.ptoVta, result.numero, req.fecha, req.docTipo, req.docNro, req.total, result.cae, result.caeVto, result.resultado, JSON.stringify(req), raw.slice(0, 20000))
  return result
}
