/**
 * Vencimientos completos: los de selectors (ventas, compras, personal, arrendamientos, canon)
 * más hacienda y fletes, que viven en sus propios módulos.
 */
import { arsOf, buildIndex, kpis, latestRate, payablesAt, periodRange, receivablesAt, upcomingDues, type Due, type Index, type PeriodKey } from '@/data/selectors'
import type { DB } from '@/data/types'
import { addDays, date } from '@/lib/format'
import { herdBalance } from '@/lib/herd'
import { freightDue } from '@/lib/logistics'
import { contractorBalance, inputBalance } from '@/lib/fieldwork'

/** Días que se dan para pagar un flete desde la fecha de la carga (igual que en la proyección de caja). */
export const FREIGHT_DAYS = 15
/** Plazo que se toma para pagar insumos y labores de contratistas sin fecha pactada. */
export const SUPPLY_DAYS = 30

export function allDues(db: DB, idx: Index, today: string): Due[] {
  const out = upcomingDues(db, idx, today)
  const rate = latestRate(db, today)
  for (const m of db.herdMoves) {
    if (m.kind !== 'Venta' && m.kind !== 'Compra') continue
    const b = herdBalance(db, m)
    if (b <= 0.5) continue
    const sale = m.kind === 'Venta'
    const party = m.partyId ? (sale ? idx.byId.client.get(m.partyId) ?? idx.byId.supplier.get(m.partyId) : idx.byId.supplier.get(m.partyId) ?? idx.byId.client.get(m.partyId)) : undefined
    const dueDate = m.dueDate || m.date
    out.push({ id: `h-${m.id}`, kind: sale ? 'cobro' : 'pago', refId: m.id, number: m.number, party: party?.name ?? '—', partyId: m.partyId, dueDate, balance: arsOf(b, m.currency ?? 'ARS', m.fxRate || rate), overdue: dueDate < today, what: sale ? 'Venta de hacienda' : 'Compra de hacienda', to: `/produccion/ganaderia?pagar=${m.id}` })
  }
  for (const l of db.loads) {
    if (l.status === 'Programada') continue
    const b = freightDue(db, l)
    if (b <= 0.5) continue
    const dueDate = addDays(l.date, FREIGHT_DAYS)
    out.push({ id: `f-${l.id}`, kind: 'pago', refId: l.id, number: l.number, party: (l.carrierId && idx.byId.supplier.get(l.carrierId)?.name) || l.carrier || 'Transportista', partyId: l.carrierId, dueDate, balance: arsOf(b, l.freight.currency, l.freight.fxRate || rate), overdue: dueDate < today, what: 'Flete de la carga', to: `/logistica?carga=${l.id}` })
  }
  for (const m of db.inputMoves) {
    const b = inputBalance(db, m).balance
    if (b <= 0.5) continue
    const dueDate = addDays(m.date, SUPPLY_DAYS)
    const input = db.inputs.find((i) => i.id === m.inputId)
    out.push({ id: `i-${m.id}`, kind: 'pago', refId: m.id, number: `${input?.name ?? 'insumos'} del ${date(m.date)}`, party: (m.supplierId && idx.byId.supplier.get(m.supplierId)?.name) || 'Proveedor de insumos', partyId: m.supplierId, dueDate, balance: arsOf(b, m.currency, m.fxRate || rate), overdue: dueDate < today, what: 'Compra de', to: `/produccion/insumos?pagar=${m.id}` })
  }
  for (const t of db.fieldTasks) {
    const b = contractorBalance(db, t).balance
    if (b <= 0.5) continue
    const dueDate = addDays(t.date, SUPPLY_DAYS)
    out.push({ id: `t-${t.id}`, kind: 'pago', refId: t.id, number: `${t.kind} del ${date(t.date)}`, party: (t.contractorId && idx.byId.supplier.get(t.contractorId)?.name) || 'Contratista', partyId: t.contractorId, dueDate, balance: arsOf(b, t.currency, t.fxRate || rate), overdue: dueDate < today, what: 'Labor:', to: `/produccion/labores?pagar=${t.id}` })
  }
  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate))
}

/** Insumos y labores de contratistas sin pagar a una fecha, en pesos. */
export function suppliesOpenAt(db: DB, asOf: string) {
  const upTo = { ...db, movements: db.movements.filter((m) => m.date <= asOf) }
  const rate = latestRate(db, asOf)
  return db.inputMoves.filter((m) => m.date <= asOf).reduce((t, m) => t + arsOf(inputBalance(upTo, m).balance, m.currency, m.fxRate || rate), 0)
    + db.fieldTasks.filter((x) => x.date <= asOf).reduce((t, x) => t + arsOf(contractorBalance(upTo, x).balance, x.currency, x.fxRate || rate), 0)
}

/** Saldo de hacienda (ventas a cobrar o compras a pagar) a una fecha, en pesos. */
export function herdOpenAt(db: DB, asOf: string, kind: 'Venta' | 'Compra') {
  const upTo = { ...db, movements: db.movements.filter((m) => m.date <= asOf) }
  const rate = latestRate(db, asOf)
  return db.herdMoves.filter((h) => h.kind === kind && h.date <= asOf).reduce((t, h) => t + arsOf(herdBalance(upTo, h), h.currency ?? 'ARS', h.fxRate || rate), 0)
}
/** Hacienda vencida a una fecha, en pesos. */
export function herdOverdue(db: DB, today: string, kind: 'Venta' | 'Compra') {
  const rate = latestRate(db, today)
  return db.herdMoves.filter((h) => h.kind === kind && (h.dueDate || h.date) < today).reduce((t, h) => t + arsOf(herdBalance(db, h), h.currency ?? 'ARS', h.fxRate || rate), 0)
}

/** Lo que nos deben y lo que debemos a una fecha, contando la hacienda (igual que Clientes y Proveedores). */
export const receivablesWithHerd = (db: DB, asOf: string) => receivablesAt(db, asOf) + herdOpenAt(db, asOf, 'Venta')
export const payablesWithHerd = (db: DB, asOf: string) => payablesAt(db, asOf) + herdOpenAt(db, asOf, 'Compra') + freightOpenAt(db, asOf) + suppliesOpenAt(db, asOf)

/** Fletes a nuestro cargo sin pagar a una fecha, en pesos. */
export function freightOpenAt(db: DB, asOf: string) {
  const upTo = { ...db, movements: db.movements.filter((m) => m.date <= asOf) }
  const rate = latestRate(db, asOf)
  return db.loads.filter((l) => l.date <= asOf && l.status !== 'Programada').reduce((t, l) => t + arsOf(freightDue(upTo, l), l.freight.currency, l.freight.fxRate || rate), 0)
}

/** Canon de riego y cuotas de arrendamiento a pagar a una fecha: no son deudas comerciales, pero hay que pagarlos. */
export const isCommitment = (d: Due) => d.kind === 'canon' || d.kind === 'arrendamiento'
export function commitmentsAt(db: DB, asOf: string) {
  return upcomingDues(db, buildIndex(db, asOf), asOf).filter(isCommitment).reduce((t, d) => t + d.balance, 0)
}

/** Indicadores del inicio con los saldos de hacienda incluidos. */
export function kpisWithHerd(db: DB, period: PeriodKey, today: string) {
  const k = kpis(db, period, today)
  const prevEnd = period === 'all' ? today : periodRange(period, today).previous.to
  return {
    ...k,
    receivables: { value: k.receivables.value + herdOpenAt(db, today, 'Venta'), prev: k.receivables.prev + herdOpenAt(db, prevEnd, 'Venta') },
    payables: { value: k.payables.value + herdOpenAt(db, today, 'Compra') + freightOpenAt(db, today) + suppliesOpenAt(db, today), prev: k.payables.prev + herdOpenAt(db, prevEnd, 'Compra') + freightOpenAt(db, prevEnd) + suppliesOpenAt(db, prevEnd) },
  }
}

/**
 * Saldos con un cliente o proveedor que no son ventas ni compras comunes (hacienda y fletes),
 * para sumarlos a su saldo. Cada uno lleva la pantalla donde se cobra o paga.
 */
export function partyExtraDues(db: DB, idx: Index, today: string, isClient: boolean): Due[] {
  return allDues(db, idx, today).filter((d) => d.partyId && /^[hfit]-/.test(d.id) && (isClient ? d.kind === 'cobro' : d.kind !== 'cobro'))
}
/** "de hacienda", "de fletes", "de insumos y labores"…, según qué haya. */
export function extraLabel(ds: Due[]) {
  const names: [string, string][] = [['h-', 'hacienda'], ['f-', 'fletes'], ['i-', 'insumos'], ['t-', 'labores']]
  const has = names.filter(([p]) => ds.some((d) => d.id.startsWith(p))).map(([, n]) => n)
  return has.length ? `de ${has.length > 1 ? `${has.slice(0, -1).join(', ')} y ${has.at(-1)}` : has[0]}` : ''
}
