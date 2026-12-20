/**
 * Comercial (cálculos puros): consignaciones, pagos y cobros a cuenta, y cuenta corriente.
 *
 * - Consignación: la venta sale con un precio estimado. Cuando el consignatario vende, se carga su
 *   liquidación (kg vendidos, precio obtenido, comisión y gastos) y la venta pasa a valer el neto.
 * - A cuenta: un pago a un proveedor (anticipo a un productor) o un cobro a un cliente que todavía no
 *   se imputó a ninguna operación. Se imputa después; si sobra, el resto queda a cuenta.
 * - Cuenta corriente: debe y haber en pesos (las operaciones en dólares al tipo de cambio de la operación).
 */
import type { Cheque, Currency, DB, ID, Movement, PaymentMethod, Purchase, Sale, SaleType } from '@/data/types'
import {
  arsOf, buildIndex, consignmentInfo, latestRate, mvARS, nextNo, pendingConsignment, productLabel, purchaseBalance, purchaseTotal, saleBalance, saleTotal, settledARS, type Alert,
} from '@/data/selectors'
import { addDays, date, diffDays, kg as fmtKg, plural } from '@/lib/format'
import { convert, formatMoney } from '@/lib/currency'
import { uid } from '@/lib/utils'
import { headsLabel, herdBalance, herdTotal, herdTotalARS } from '@/lib/herd'
import { freightARS } from '@/lib/logistics'
import { contractorBalance, INPUT_UNIT_SHORT, inputBalance } from '@/lib/fieldwork'

export class CommercialError extends Error {}

/** Tipos de cliente y de proveedor (los que ya estaban cargados se respetan aunque no figuren). */
export const CLIENT_TYPES = ['Mercado concentrador', 'Mayorista', 'Supermercado', 'Verdulería / minorista', 'Exportador', 'Comprador del exterior', 'Industria', 'Frigorífico', 'Consignataria de hacienda', 'Otro']
export const SUPPLIER_TYPES = ['Productor de cebolla', 'Productor de papa', 'Productor (otros cultivos)', 'Contratista', 'Insumos', 'Fletes', 'Envases', 'Servicios', 'Hacienda', 'Otro']

/** Tipo de venta habitual según el tipo de cliente. */
const NAME_HINTS: Record<'client' | 'supplier', [RegExp, string][]> = {
  client: [
    [/verdul|fruter|almac[eé]n|minorist/i, 'Verdulería / minorista'],
    [/super(mercado)?s?\b|hiper|autoservicio/i, 'Supermercado'],
    [/mercado central|concentrador|puesto|consignatari[ao](?! de hacienda)/i, 'Mercado concentrador'],
    [/frigor[ií]fico/i, 'Frigorífico'],
    [/export/i, 'Exportador'],
    [/industria|deshidrat|conserv/i, 'Industria'],
    [/mayorista|distribu/i, 'Mayorista'],
  ],
  supplier: [
    [/transport|flete|log[ií]stic|camion/i, 'Fletes'],
    [/agroqu|semill|fertiliz|insumo|agro\b|veterinari/i, 'Insumos'],
    [/envase|bolsa|embalaj|cart[oó]n|pallet/i, 'Envases'],
    [/contratist|servicios agr[ií]colas/i, 'Contratista'],
    [/hacienda|feedlot|cabaña/i, 'Hacienda'],
  ],
}

/** Tipo de cliente o proveedor que sugiere el nombre (o undefined si no dice nada). */
export function typeFromName(kind: 'client' | 'supplier', name: string): string | undefined {
  return NAME_HINTS[kind].find(([re]) => re.test(name))?.[1]
}

/** Kilos de una operación nueva muy por encima de lo habitual (10 veces la mayor de las últimas 10, o más de 1.000 t sin historial): suele ser un error de unidad. */
export function unusualKg(past: number[], kg: number): { max?: number } | undefined {
  const recent = past.filter((x) => x > 0).slice(0, 10)
  if (!recent.length) return kg > 1_000_000 ? {} : undefined
  const max = Math.max(...recent)
  return kg >= max * 10 && kg > 50_000 ? { max } : undefined
}

/** Qué registros usan a un cliente o proveedor (si hay alguno, no se puede eliminar). Devuelve frases como "3 ventas". */
export function partyUsage(db: DB, id: ID): string[] {
  const n = (count: number, one: string, many: string) => (count ? [`${count.toLocaleString('es-AR')} ${count === 1 ? one : many}`] : [])
  return [
    ...n(db.sales.filter((x) => x.clientId === id).length, 'venta', 'ventas'),
    ...n(db.purchases.filter((x) => x.supplierId === id).length, 'compra', 'compras'),
    ...n(db.movements.filter((x) => x.partyId === id).length, 'movimiento', 'movimientos'),
    ...n(db.cheques.filter((x) => x.partyId === id).length, 'cheque', 'cheques'),
    ...n(db.invoices.filter((x) => x.clientId === id).length, 'factura', 'facturas'),
    ...n(db.herdMoves.filter((x) => x.partyId === id).length, 'operación de hacienda', 'operaciones de hacienda'),
    ...n(db.loads.filter((x) => x.carrierId === id).length, 'carga como transportista', 'cargas como transportista'),
    ...n(db.leases.filter((x) => x.partyId === id).length, 'contrato de arrendamiento', 'contratos de arrendamiento'),
    ...n(db.inputMoves.filter((x) => x.supplierId === id).length, 'compra de insumos', 'compras de insumos'),
    ...n(db.fieldTasks.filter((x) => x.contractorId === id).length, 'labor como contratista', 'labores como contratista'),
  ]
}

export function defaultSaleType(clientType?: string): SaleType {
  const t = clientType ?? ''
  if (/concentrador|consignat/i.test(t)) return 'Consignación'
  if (/exterior/i.test(t)) return 'Exportación'
  if (/verdul|minorista$/i.test(t) && !/cadena/i.test(t)) return 'Contado'
  return 'Cuenta corriente'
}

export interface ConsignmentInput {
  date: string
  number: string
  kgSold: number
  /** Precio obtenido por kg, en la moneda de la venta. */
  pricePerKg: number
  commissionPct: number
  charges: number
  dueDate: string
}

/** Registra la liquidación del consignatario. La venta pasa a valer el neto (bruto − comisión − gastos). */
export function settleConsignment(d: DB, saleId: ID, x: ConsignmentInput) {
  const s = d.sales.find((y) => y.id === saleId)
  if (!s) throw new CommercialError('No se encontró la venta.')
  if (s.saleType !== 'Consignación') throw new CommercialError('La venta no es en consignación.')
  if (!x.date || x.date < s.date) throw new CommercialError('La liquidación no puede ser anterior al envío.')
  if (!(x.kgSold > 0)) throw new CommercialError('Ingresá los kilos vendidos.')
  if (x.kgSold > s.kg + 0.001) throw new CommercialError(`Se vendieron más kilos de los que se enviaron (${fmtKg(s.kg)}).`)
  if (!(x.pricePerKg > 0)) throw new CommercialError('Ingresá el precio obtenido.')
  if (x.commissionPct < 0 || x.commissionPct > 30) throw new CommercialError('La comisión tiene que estar entre 0 y 30 %.')
  if (x.charges < 0) throw new CommercialError('Los gastos no pueden ser negativos.')
  const next: Sale = { ...s, pricePerKg: x.pricePerKg, dueDate: x.dueDate || x.date, consignment: { commissionPct: x.commissionPct, charges: x.charges, settledDate: x.date, number: x.number.trim() || undefined, kgSold: x.kgSold } }
  const net = consignmentInfo(next).net
  if (net <= 0) throw new CommercialError('La comisión y los gastos superan lo vendido: revisá los importes.')
  const collected = buildIndex(d).collected.get(s.id) ?? 0
  if (saleTotal(next) < collected - 1) throw new CommercialError(`Ya se cobraron ${formatMoney(collected, 'ARS')}: el neto de la liquidación no puede ser menor.`)
  Object.assign(s, next)
  return next
}

/** Pagos (a proveedores) o cobros (de clientes) a cuenta, todavía sin imputar. */
export const onAccountOf = (db: DB, partyId: ID) => db.movements.filter((m) => m.link?.kind === 'onAccount' && m.link.id === partyId).sort((a, b) => a.date.localeCompare(b.date))

export function registerOnAccount(d: DB, x: { kind: 'client' | 'supplier'; partyId: ID; date: string; amount: number; accountId: ID; method: PaymentMethod; receipt?: string; notes: string }) {
  const party = (x.kind === 'client' ? d.clients : d.suppliers).find((p) => p.id === x.partyId)
  if (!party) throw new CommercialError(x.kind === 'client' ? 'Elegí el cliente.' : 'Elegí el proveedor.')
  if (!(x.amount > 0)) throw new CommercialError('Ingresá un importe mayor a cero.')
  const acc = d.accounts.find((a) => a.id === x.accountId)
  if (!acc) throw new CommercialError('Elegí la cuenta.')
  const isC = x.kind === 'client'
  const cat = isC ? d.categories.find((c) => c.id === 'c-vcb') ?? d.categories.find((c) => c.type === 'ingreso') : d.categories.find((c) => c.id === 'c-mer') ?? d.categories.find((c) => c.type === 'egreso')
  const m: Movement = {
    id: uid('m-'), number: nextNo(d.movements, 'M-', 5), type: isC ? 'ingreso' : 'egreso', date: x.date, amount: acc.currency === 'USD' ? Math.round(x.amount * 100) / 100 : Math.round(x.amount), currency: acc.currency,
    categoryId: cat?.id ?? '', activity: 'Reventa de cebolla', accountId: acc.id, method: x.method, description: `${isC ? 'Cobro a cuenta de' : 'Anticipo a'} ${party.name}`,
    receipt: x.receipt ?? '', notes: x.notes, partyId: party.id, link: { kind: 'onAccount', id: party.id }, createdAt: new Date().toISOString(),
  }
  d.movements.push(m)
  return m
}

/**
 * Imputa un pago o cobro a cuenta a una compra o venta del mismo proveedor o cliente.
 * Si el importe supera el saldo de la operación, se divide: lo que sobra queda a cuenta.
 */
export function applyOnAccount(d: DB, movementId: ID, opId: ID) {
  const m = d.movements.find((x) => x.id === movementId)
  if (!m || m.link?.kind !== 'onAccount') throw new CommercialError('El movimiento no está a cuenta.')
  const isSale = m.type === 'ingreso'
  const herd = d.herdMoves.find((h) => h.id === opId && h.kind === (isSale ? 'Venta' : 'Compra'))
  if (herd) return applyToOther(d, m, { partyId: herd.partyId, bal: herdBalance(d, herd), cur: herd.currency ?? 'ARS', fxRate: herd.fxRate, link: { kind: 'herd', id: herd.id }, label: `la ${herd.kind.toLowerCase()} de hacienda ${herd.number}` })
  // Labores de contratista y compras de insumos: también se les puede imputar un anticipo.
  const task = isSale ? undefined : d.fieldTasks.find((t) => t.id === opId && t.mode === 'contratista')
  if (task) return applyToOther(d, m, { partyId: task.contractorId, bal: contractorBalance(d, task).balance, cur: task.currency, fxRate: task.fxRate, link: { kind: 'task', id: task.id }, label: `la labor ${task.kind.toLowerCase()} del ${date(task.date)}` })
  const im = isSale ? undefined : d.inputMoves.find((x) => x.id === opId && x.qty > 0 && x.unitCost)
  if (im) return applyToOther(d, m, { partyId: im.supplierId, bal: inputBalance(d, im).balance, cur: im.currency, fxRate: im.fxRate, link: { kind: 'input', id: im.id }, label: `la compra de ${d.inputs.find((i) => i.id === im.inputId)?.name ?? 'insumos'} del ${date(im.date)}` })
  const op: Purchase | Sale | undefined = isSale ? d.sales.find((s) => s.id === opId) : d.purchases.find((p) => p.id === opId)
  if (!op) throw new CommercialError('No se encontró la operación.')
  if ((isSale ? (op as Sale).clientId : (op as Purchase).supplierId) !== m.link.id) throw new CommercialError('La operación es de otro cliente o proveedor.')
  const idx = buildIndex(d)
  const bal = isSale ? saleBalance(op as Sale, idx) : purchaseBalance(op as Purchase, idx)
  if (bal <= 0.5) throw new CommercialError(`La ${isSale ? 'venta' : 'compra'} ${op.number} ya está saldada.`)
  const value = settledARS(m, op)
  const link = { kind: isSale ? 'sale' : 'purchase', id: op.id } as const
  const label = `${isSale ? 'venta' : 'compra'} ${op.number}`
  // Igual que un cobro común: la venta entregada que queda saldada pasa a cerrada.
  const close = () => { if (isSale && (op as Sale).status === 'Entregada' && saleBalance(op as Sale, buildIndex(d)) <= 0.5) (op as Sale).status = 'Cerrada' }
  if (value <= bal + 1) {
    m.link = link
    m.description = `${m.description} — imputado a ${label}`
    close()
    return { applied: m.amount, rest: 0 }
  }
  const usd = m.currency === 'USD'
  const part = usd ? Math.round(((m.amount * bal) / value) * 100) / 100 : Math.round((m.amount * bal) / value)
  m.amount = usd ? Math.round((m.amount - part) * 100) / 100 : m.amount - part
  d.movements.push({ ...m, id: uid('m-'), number: nextNo(d.movements, 'M-', 5), amount: part, link, splitFrom: m.splitFrom ?? m.id, description: `${m.description} — imputado a ${label}`, createdAt: new Date().toISOString() })
  close()
  return { applied: part, rest: m.amount }
}

/**
 * Anula una venta: la mercadería vuelve al stock (las anuladas no cuentan) y lo ya cobrado no se pierde:
 * queda a cuenta del cliente, como saldo a favor, para imputarlo a otra venta o devolverlo.
 */
export function voidSale(d: DB, saleId: ID) {
  const s = d.sales.find((x) => x.id === saleId)
  if (!s) throw new CommercialError('No se encontró la venta.')
  if (s.status === 'Anulada') throw new CommercialError(`La venta ${s.number} ya está anulada.`)
  s.status = 'Anulada'
  // Un cobro con cheque rechazado ya tiene su contraasiento: los dos quedan en la venta y se cancelan.
  const bounced = new Set(d.cheques.filter((c) => c.status === 'Rechazado' && c.movementId).map((c) => c.movementId))
  let paid = 0
  for (const m of d.movements) {
    if (m.type !== 'ingreso' || m.link?.kind !== 'sale' || m.link.id !== s.id || bounced.has(m.id)) continue
    m.link = { kind: 'onAccount', id: s.clientId }
    m.partyId = s.clientId
    paid += mvARS(m)
  }
  return { paid }
}

/**
 * Imputa a una operación nueva (venta, compra, hacienda, labor de contratista o compra de insumos) lo que la misma parte dejó a cuenta,
 * los más viejos primero, hasta saldarla. Lo que sobra sigue a cuenta. Devuelve cuántos movimientos se usaron.
 */
export function applyCredits(d: DB, opId: ID) {
  const sale = d.sales.find((x) => x.id === opId)
  const purchase = sale ? undefined : d.purchases.find((x) => x.id === opId)
  const herd = sale || purchase ? undefined : d.herdMoves.find((x) => x.id === opId && (x.kind === 'Venta' || x.kind === 'Compra'))
  const task = sale || purchase || herd ? undefined : d.fieldTasks.find((x) => x.id === opId && x.mode === 'contratista')
  const input = sale || purchase || herd || task ? undefined : d.inputMoves.find((x) => x.id === opId && x.qty > 0 && x.unitCost)
  const partyId = sale?.clientId ?? purchase?.supplierId ?? herd?.partyId ?? task?.contractorId ?? input?.supplierId
  if (!partyId) return 0
  const type = sale || herd?.kind === 'Venta' ? 'ingreso' : 'egreso'
  const open = () => sale ? saleBalance(sale, buildIndex(d)) > 0.5
    : purchase ? purchaseBalance(purchase, buildIndex(d)) > 0.5
      : herd ? herdBalance(d, herd) > 0.005
        : task ? contractorBalance(d, task).balance > 0.5
          : inputBalance(d, input!).balance > 0.5
  let used = 0
  for (const m of onAccountOf(d, partyId).filter((x) => x.type === type)) {
    if (!open()) break
    applyOnAccount(d, m.id, opId)
    used++
  }
  return used
}

/** Imputa un movimiento a cuenta a una operación que no es venta ni compra común (hacienda, labor, insumo). */
function applyToOther(d: DB, m: Movement, o: { partyId?: ID; bal: number; cur: Currency; fxRate?: number; link: { kind: 'herd' | 'task' | 'input'; id: ID }; label: string }) {
  if (o.partyId !== m.link!.id) throw new CommercialError('La operación es de otro cliente o proveedor.')
  const { bal, cur, link, label } = o
  if (bal <= 0.005) throw new CommercialError(`${label[0].toUpperCase()}${label.slice(1)} ya está saldada.`)
  const rate = m.fxRate || o.fxRate || 0
  const value = m.currency === cur ? m.amount : rate ? convert(m.amount, m.currency, cur, rate) : 0
  if (!value) throw new CommercialError('Falta el tipo de cambio para imputar este importe.')
  if (value <= bal + (cur === 'USD' ? 0.01 : 1)) {
    m.link = link
    m.description = `${m.description} — imputado a ${label}`
    return { applied: m.amount, rest: 0 }
  }
  const usd = m.currency === 'USD'
  const part = usd ? Math.round(((m.amount * bal) / value) * 100) / 100 : Math.round((m.amount * bal) / value)
  m.amount = usd ? Math.round((m.amount - part) * 100) / 100 : m.amount - part
  d.movements.push({ ...m, id: uid('m-'), number: nextNo(d.movements, 'M-', 5), amount: part, link, splitFrom: m.splitFrom ?? m.id, description: `${m.description} — imputado a ${label}`, createdAt: new Date().toISOString() })
  return { applied: part, rest: m.amount }
}

export interface LedgerLine { date: string; concept: string; detail?: string; debit: number; credit: number; balance: number; opId?: ID; movementId?: ID; /** Pantalla donde está la operación (p. ej. hacienda). */ to?: string }

/**
 * Cuenta corriente en pesos. Cliente: debe = ventas, haber = cobros (saldo a cobrar).
 * Proveedor: haber = compras, debe = pagos (saldo a pagar). Incluye lo cobrado o pagado a cuenta.
 */
export function partyLedger(db: DB, partyId: ID, kind: 'client' | 'supplier') {
  const isC = kind === 'client'
  const idx = buildIndex(db)
  const cheques = new Map<ID, Cheque>(db.cheques.filter((c) => c.movementId).map((c) => [c.movementId!, c]))
  const payDetail = (m: Movement) => {
    const c = cheques.get(m.id)
    const cur: Currency = m.currency
    return [m.method, c ? `${c.kind === 'Echeq' ? 'e-cheq' : 'cheque'} ${c.number} · vence ${date(c.dueDate)} · ${c.status.toLowerCase()}` : '', cur === 'USD' ? formatMoney(m.amount, 'USD') : '', m.receipt].filter(Boolean).join(' · ')
  }
  const raw: Omit<LedgerLine, 'balance'>[] = []
  if (isC) {
    const sales = db.sales.filter((s) => s.clientId === partyId && s.status !== 'Anulada')
    const ids = new Set(sales.map((s) => s.id))
    for (const s of sales) {
      const c = consignmentInfo(s)
      const detail = [
        `${fmtKg(s.kg)} ${productLabel(idx.byId.product.get(s.productId))}`,
        s.currency === 'USD' ? `${formatMoney(s.kg * s.pricePerKg, 'USD')} a $\u00a0${s.fxRate?.toLocaleString('es-AR')}` : '',
        pendingConsignment(s) ? 'consignación a liquidar: importe estimado' : c.settled ? `consignación: comisión ${s.consignment!.commissionPct} % y gastos descontados` : '',
      ].filter(Boolean).join(' · ')
      raw.push({ date: s.date, concept: `Venta ${s.number}${s.saleType && s.saleType !== 'Cuenta corriente' ? ` (${s.saleType.toLowerCase()})` : ''}`, detail, debit: saleTotal(s), credit: 0, opId: s.id })
    }
    for (const m of db.movements) {
      if (m.link?.kind === 'sale' && ids.has(m.link.id) && (m.type === 'ingreso' || m.reversal)) {
        const s = sales.find((x) => x.id === m.link!.id)!
        const v = settledARS(m, s)
        if (m.reversal) raw.push({ date: m.date, concept: 'Cheque rechazado', detail: payDetail(m), debit: v, credit: 0, movementId: m.id })
        else raw.push({ date: m.date, concept: `Cobro venta ${s.number}`, detail: payDetail(m), debit: 0, credit: v, movementId: m.id })
      } else if (m.link?.kind === 'onAccount' && m.link.id === partyId && m.type === 'ingreso') {
        raw.push({ date: m.date, concept: 'Cobro a cuenta (sin imputar)', detail: payDetail(m), debit: 0, credit: mvARS(m), movementId: m.id })
      }
    }
  } else {
    const purchases = db.purchases.filter((p) => p.supplierId === partyId)
    const ids = new Set(purchases.map((p) => p.id))
    for (const p of purchases) {
      raw.push({ date: p.date, concept: `Compra ${p.number}`, detail: [`${fmtKg(p.kg)} ${productLabel(idx.byId.product.get(p.productId))}`, p.condition?.toLowerCase(), p.currency === 'USD' ? `${formatMoney(p.kg * p.pricePerKg, 'USD')} a $\u00a0${p.fxRate?.toLocaleString('es-AR')}` : '', p.terms].filter(Boolean).join(' · '), debit: 0, credit: purchaseTotal(p), opId: p.id })
    }
    for (const m of db.movements) {
      if (m.link?.kind === 'purchase' && ids.has(m.link.id) && m.type === 'egreso') {
        const p = purchases.find((x) => x.id === m.link!.id)!
        raw.push({ date: m.date, concept: `Pago compra ${p.number}`, detail: payDetail(m), debit: settledARS(m, p), credit: 0, movementId: m.id })
      } else if (m.link?.kind === 'onAccount' && m.link.id === partyId && m.type === 'egreso') {
        raw.push({ date: m.date, concept: 'Anticipo (sin imputar)', detail: payDetail(m), debit: mvARS(m), credit: 0, movementId: m.id })
      }
    }
  }
  // Hacienda vendida a este cliente (o comprada a este proveedor) y sus cobros o pagos.
  for (const h of db.herdMoves) {
    if (h.partyId !== partyId || h.kind !== (isC ? 'Venta' : 'Compra')) continue
    const total = herdTotalARS(h)
    raw.push({ date: h.date, concept: `${isC ? 'Venta' : 'Compra'} de hacienda ${h.number}`, detail: [headsLabel(h.heads, h.category), h.kg ? fmtKg(h.kg) : '', h.currency === 'USD' ? `${formatMoney(herdTotal(h), 'USD')} a $\u00a0${h.fxRate?.toLocaleString('es-AR')}` : ''].filter(Boolean).join(' · '), debit: isC ? total : 0, credit: isC ? 0 : total, to: '/produccion/ganaderia' })
    for (const m of db.movements) {
      if (m.link?.kind !== 'herd' || m.link.id !== h.id || m.type !== (isC ? 'ingreso' : 'egreso')) continue
      raw.push({ date: m.date, concept: `${isC ? 'Cobro' : 'Pago'} hacienda ${h.number}`, detail: payDetail(m), debit: isC ? 0 : mvARS(m), credit: isC ? mvARS(m) : 0, movementId: m.id })
    }
  }
  // Fletes a nuestro cargo con este transportista y sus pagos.
  if (!isC) {
    for (const l of db.loads) {
      if (l.carrierId !== partyId || l.status === 'Anulada' || l.status === 'Programada' || l.freight.payer !== 'Nosotros' || l.freight.inSale) continue
      raw.push({ date: l.date, concept: `Flete carga ${l.number}`, detail: [l.destination, l.freight.currency === 'USD' ? formatMoney(l.freight.amount, 'USD') : ''].filter(Boolean).join(' · '), debit: 0, credit: freightARS(l), to: `/logistica?carga=${l.id}` })
      for (const m of db.movements) {
        if (m.link?.kind === 'load' && m.link.id === l.id && m.type === 'egreso') raw.push({ date: m.date, concept: `Pago flete ${l.number}`, detail: payDetail(m), debit: mvARS(m), credit: 0, movementId: m.id })
      }
    }
  }
  // Insumos comprados a este proveedor y labores que nos hizo como contratista, con sus pagos.
  if (!isC) {
    const rate = latestRate(db)
    const paidLines = (kind: 'input' | 'task', id: ID, label: string) => {
      for (const m of db.movements) {
        if (m.link?.kind === kind && m.link.id === id && m.type === 'egreso') raw.push({ date: m.date, concept: `Pago ${label}`, detail: payDetail(m), debit: mvARS(m), credit: 0, movementId: m.id })
      }
    }
    for (const m of db.inputMoves) {
      if (m.supplierId !== partyId || !(m.qty > 0) || !m.unitCost) continue
      const i = db.inputs.find((x) => x.id === m.inputId)
      const label = `insumo ${i?.name ?? ''}`.trim()
      raw.push({ date: m.date, concept: `Compra de ${label}`, detail: [`${m.qty.toLocaleString('es-AR')} ${INPUT_UNIT_SHORT[i?.unit ?? 'kg']}`, m.currency === 'USD' ? formatMoney(m.qty * m.unitCost, 'USD') : ''].filter(Boolean).join(' · '), debit: 0, credit: arsOf(m.qty * m.unitCost, m.currency, m.fxRate || rate), to: '/produccion/insumos' })
      paidLines('input', m.id, label)
    }
    for (const t of db.fieldTasks) {
      if (t.contractorId !== partyId || t.mode !== 'contratista') continue
      const label = `labor ${t.kind.toLowerCase()}`
      raw.push({ date: t.date, concept: `Labor: ${t.kind}`, detail: [`${t.hectares.toLocaleString('es-AR')} ha`, t.currency === 'USD' ? formatMoney(t.hectares * t.costPerHa, 'USD') : ''].filter(Boolean).join(' · '), debit: 0, credit: arsOf(t.hectares * t.costPerHa, t.currency, t.fxRate || rate), to: '/produccion/labores' })
      paidLines('task', t.id, label)
    }
  }
  raw.sort((a, b) => a.date.localeCompare(b.date) || (a.opId ? -1 : 1) - (b.opId ? -1 : 1))
  let bal = 0
  const lines: LedgerLine[] = raw.map((l) => {
    bal += isC ? l.debit - l.credit : l.credit - l.debit
    return { ...l, debit: Math.round(l.debit), credit: Math.round(l.credit), balance: Math.round(bal) }
  })
  const onAccount = Math.round(onAccountOf(db, partyId).filter((m) => (isC ? m.type === 'ingreso' : m.type === 'egreso')).reduce((s, m) => s + mvARS(m), 0))
  return { lines, balance: Math.round(bal), onAccount }
}

/** Avisos comerciales: consignaciones sin liquidar y anticipos sin imputar. */
export function commercialAlerts(db: DB, today: string): Alert[] {
  const out: Alert[] = []
  const late = db.sales.filter((s) => pendingConsignment(s) && diffDays(today, s.date) > 15)
  if (late.length) {
    const oldest = late.reduce((m, s) => (s.date < m ? s.date : m), today)
    out.push({ id: 'consig', severity: 'warning', kind: 'cobro', title: `${late.length} consignaci${late.length > 1 ? 'ones' : 'ón'} sin liquidar`, detail: `La más vieja salió hace ${plural(diffDays(today, oldest), 'día', 'días')}. Pedí la liquidación al consignatario.`, amount: late.reduce((s, x) => s + saleTotal(x), 0), to: '/ventas' })
  }
  const byParty = new Map<ID, { amount: number; oldest: string; isC: boolean }>()
  for (const m of db.movements) {
    if (m.link?.kind !== 'onAccount' || m.date > addDays(today, -15)) continue
    const r = byParty.get(m.link.id) ?? { amount: 0, oldest: m.date, isC: m.type === 'ingreso' }
    r.amount += mvARS(m); if (m.date < r.oldest) r.oldest = m.date
    byParty.set(m.link.id, r)
  }
  for (const [pid, r] of byParty) {
    const p = (r.isC ? db.clients : db.suppliers).find((x) => x.id === pid)
    if (p) out.push({ id: `acta-${pid}`, severity: 'info', kind: r.isC ? 'cobro' : 'pago', title: `${r.isC ? 'Cobro' : 'Anticipo'} a cuenta sin imputar: ${p.name}`, detail: `Desde el ${date(r.oldest)}. Imputalo a una ${r.isC ? 'venta' : 'compra'} desde la cuenta corriente.`, amount: Math.round(r.amount), to: `/${r.isC ? 'clientes' : 'proveedores'}/${pid}` })
  }
  return out
}
