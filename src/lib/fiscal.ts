/**
 * Reglas fiscales para la factura electrónica de ARCA.
 * IMPORTANTE: son una base razonable; la configuración final (alícuotas, tipo de
 * comprobante por cliente, punto de venta) debe validarla el contador de la empresa.
 */
import type { FiscalSettings, Invoice, InvoiceItem, IvaCondition, Party } from '@/data/types'

export const CBTE: Record<number, { letra: 'A' | 'B' | 'C'; kind: 'Factura' | 'Nota de crédito'; code: string }> = {
  1: { letra: 'A', kind: 'Factura', code: '001' },
  6: { letra: 'B', kind: 'Factura', code: '006' },
  11: { letra: 'C', kind: 'Factura', code: '011' },
  3: { letra: 'A', kind: 'Nota de crédito', code: '003' },
  8: { letra: 'B', kind: 'Nota de crédito', code: '008' },
  13: { letra: 'C', kind: 'Nota de crédito', code: '013' },
}
export const NC_FOR: Record<number, number> = { 1: 3, 6: 8, 11: 13 }

/** Códigos de condición IVA del receptor (RG 5616). */
export const COND_IVA_ID: Record<IvaCondition, number> = { 'Responsable Inscripto': 1, Exento: 4, 'Consumidor Final': 5, Monotributo: 6 }
export const COND_IVA_NAME: Record<number, string> = { 1: 'IVA Responsable Inscripto', 4: 'IVA Sujeto Exento', 5: 'Consumidor Final', 6: 'Responsable Monotributo' }
/** Códigos de alícuota de IVA de ARCA. */
export const IVA_ID: Record<string, number> = { '0': 3, '2.5': 9, '5': 8, '10.5': 4, '21': 5, '27': 6 }
export const IVA_RATES = [0, 2.5, 5, 10.5, 21, 27]
export const DOC_NAME: Record<number, string> = { 80: 'CUIT', 86: 'CUIL', 96: 'DNI', 99: 'Sin identificar' }

/** Tipo de factura según condición del emisor y del receptor. */
export function invoiceTypeFor(emisor: FiscalSettings['ivaCondition'], receptor?: IvaCondition) {
  if (emisor === 'Monotributo') return 11
  return receptor === 'Responsable Inscripto' || receptor === 'Monotributo' ? 1 : 6
}

export function receptorDoc(p?: Party): { docTipo: number; docNro: string } {
  const cuit = (p?.cuit ?? '').replace(/\D/g, '')
  if (/^\d{11}$/.test(cuit)) return { docTipo: 80, docNro: cuit }
  return { docTipo: 99, docNro: '0' }
}

const r2 = (n: number) => Math.round(n * 100) / 100

/** Neto, IVA por alícuota y total. En comprobantes C no se discrimina IVA. */
export function computeTotals(items: InvoiceItem[], cbteTipo: number, pricesIncludeIva: boolean) {
  const isC = CBTE[cbteTipo]?.letra === 'C'
  if (isC) {
    const total = r2(items.reduce((s, i) => s + i.qty * i.price, 0))
    return { neto: total, iva: [] as Invoice['iva'], total }
  }
  const byRate = new Map<number, number>()
  for (const i of items) {
    const gross = i.qty * i.price
    const net = pricesIncludeIva ? gross / (1 + i.ivaRate / 100) : gross
    byRate.set(i.ivaRate, (byRate.get(i.ivaRate) ?? 0) + net)
  }
  const iva = [...byRate.entries()].map(([rate, base]) => ({ id: IVA_ID[String(rate)] ?? 5, rate, base: r2(base), importe: r2(base * rate / 100) }))
  const neto = r2(iva.reduce((s, x) => s + x.base, 0))
  const total = r2(neto + iva.reduce((s, x) => s + x.importe, 0))
  return { neto, iva, total }
}

export const cbteNumber = (ptoVta: number, numero: number) => `${String(ptoVta).padStart(5, '0')}-${String(numero).padStart(8, '0')}`

/** URL del código QR obligatorio (RG 4892). */
export function qrUrl(inv: Invoice, cuitEmisor: string) {
  const data = {
    ver: 1, fecha: inv.fecha, cuit: Number(cuitEmisor.replace(/\D/g, '')), ptoVta: inv.ptoVta, tipoCmp: inv.cbteTipo, nroCmp: inv.numero,
    importe: inv.total, moneda: 'PES', ctz: 1, tipoDocRec: inv.docTipo, nroDocRec: Number(inv.docNro), tipoCodAut: 'E', codAut: Number(inv.cae),
  }
  const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(data))))
  return `https://www.afip.gob.ar/fe/qr/?p=${b64}`
}
