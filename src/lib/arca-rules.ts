/**
 * Reglas de la factura electrónica (WSFEv1) que usan tanto la app como el servidor.
 * Sin dependencias: el servidor lo importa directo desde acá.
 */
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
