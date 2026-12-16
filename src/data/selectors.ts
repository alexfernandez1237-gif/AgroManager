import type { Activity, Currency, CrewJob, DB, ID, Movement, Product, Purchase, Sale, Settlement, TradeTerms } from './types.ts'
import { addDays, diffDays, parseDate, plural, toISO } from '../lib/format.ts'

// ───────────────────────── Períodos ─────────────────────────
export type PeriodKey = 'month' | '30d' | '90d' | 'ytd' | '12m' | 'all'
export const PERIODS: { key: PeriodKey; label: string; short: string }[] = [
  { key: 'month', label: 'Este mes', short: 'Mes' },
  { key: '30d', label: 'Últimos 30 días', short: '30 días' },
  { key: '90d', label: 'Últimos 90 días', short: '90 días' },
  { key: 'ytd', label: 'Este año', short: 'Año' },
  { key: '12m', label: 'Últimos 12 meses', short: '12 meses' },
  { key: 'all', label: 'Todo el historial', short: 'Todo' },
]
export interface Range { from: string; to: string }

export function periodRange(key: PeriodKey, today: string): { current: Range; previous: Range; label: string } {
  const label = PERIODS.find((p) => p.key === key)!.label
  const t = parseDate(today)
  if (key === 'month') {
    const from = toISO(new Date(t.getFullYear(), t.getMonth(), 1))
    const pf = toISO(new Date(t.getFullYear(), t.getMonth() - 1, 1))
    const pt = toISO(new Date(t.getFullYear(), t.getMonth() - 1, Math.min(t.getDate(), new Date(t.getFullYear(), t.getMonth(), 0).getDate())))
    return { current: { from, to: today }, previous: { from: pf, to: pt }, label }
  }
  if (key === 'ytd') {
    const from = toISO(new Date(t.getFullYear(), 0, 1))
    return { current: { from, to: today }, previous: { from: toISO(new Date(t.getFullYear() - 1, 0, 1)), to: toISO(new Date(t.getFullYear() - 1, t.getMonth(), t.getDate())) }, label }
  }
  if (key === 'all') return { current: { from: '1900-01-01', to: today }, previous: { from: '1900-01-01', to: '1900-01-01' }, label }
  const days = key === '30d' ? 30 : key === '90d' ? 90 : 365
  const from = addDays(today, -(days - 1))
  return { current: { from, to: today }, previous: { from: addDays(from, -days), to: addDays(from, -1) }, label }
}
export const inRange = (iso: string, r: Range) => iso >= r.from && iso <= r.to

// ───────────────────────── Etiquetas ─────────────────────────
export const productLabel = (p?: Product) => (p ? `${p.name} ${p.variety}` : '—')

// ───────────────────────── Monedas ─────────────────────────
// La moneda base es el peso. Cada operación en dólares guarda su tipo de cambio y
// se valúa en pesos con ESE tipo de cambio; una deuda en dólares se sigue llevando
// en dólares (los cobros en pesos se convierten con el tipo de cambio del día del cobro).
/** Pesos que vale un importe, con el tipo de cambio dado (pesos por dólar). */
export const arsOf = (amount: number, currency: Currency | undefined, rate?: number) => (currency === 'USD' ? amount * (rate || 0) : amount)
/** Importe de un movimiento en pesos. */
export const mvARS = (m: Movement) => arsOf(m.amount, m.currency, m.fxRate)
/** Pesos por unidad de moneda de la operación (1 si es en pesos). */
export const opRate = (x: Pick<TradeTerms, 'currency' | 'fxRate'>) => (x.currency === 'USD' ? x.fxRate || 0 : 1)
/** Tipo de cambio vigente (último cargado hasta la fecha). 0 si no hay ninguno. */
export function latestRate(db: DB, asOf?: string) {
  let best: { date: string; rate: number } | undefined
  for (const r of db.fxRates ?? []) if ((!asOf || r.date <= asOf) && (!best || r.date >= best.date)) best = r
  return best?.rate ?? 0
}

/** Total de la compra en su moneda (mercadería + flete + gastos). */
export const purchaseAmount = (p: Purchase) => p.kg * p.pricePerKg + (p.freight || 0) + (p.extraCosts || 0)
/** Total de la compra en pesos. */
export const purchaseTotal = (p: Purchase) => Math.round(purchaseAmount(p) * opRate(p))
export const purchaseGoods = (p: Purchase) => Math.round(p.kg * p.pricePerKg * opRate(p))
/** Consignación liquidada: bruto (kg vendidos × precio), comisión y gastos que descuenta el consignatario, en la moneda de la venta. */
export function consignmentInfo(s: Sale) {
  const c = s.consignment
  const settled = !!c?.settledDate
  const kgSold = settled ? c!.kgSold ?? s.kg : s.kg
  const gross = kgSold * s.pricePerKg
  const commission = settled ? (gross * (c!.commissionPct || 0)) / 100 : 0
  const charges = settled ? c!.charges || 0 : 0
  return { settled, kgSold, gross, commission, charges, net: gross - commission - charges }
}
/** Venta en consignación todavía sin liquidar (precio estimado). */
export const pendingConsignment = (s: Sale) => s.saleType === 'Consignación' && !s.consignment?.settledDate && s.status !== 'Anulada'
/** Total de la venta en su moneda (en consignación liquidada: el neto que paga el consignatario). */
export const saleAmount = (s: Sale) => (s.consignment?.settledDate ? consignmentInfo(s).net : s.kg * s.pricePerKg)
/** Total de la venta en pesos. */
export const saleTotal = (s: Sale) => Math.round(saleAmount(s) * opRate(s))
/** Total de un trabajo: personas × días × jornal, o cantidad × precio si es a destajo. */
export const crewJobTotal = (j: CrewJob) => Math.round(j.basis && j.basis !== 'jornal' ? (j.qty || 0) * j.rate : j.workers * j.days * j.rate)
/** Bruto de una liquidación: trabajos + sueldo + premios − descuentos. */
export const settlementGross = (s: Settlement) => Math.round(s.jobs.reduce((t, j) => t + j.amount, 0) + (s.salary || 0) + (s.extras || 0) - (s.deductions || 0))
/** Parte de la liquidación que no viene de trabajos ya registrados (sueldo, premios, descuentos). */
export const settlementSalaryPart = (s: Settlement) => (s.salary || 0) + (s.extras || 0) - (s.deductions || 0)
/** Pagos de operaciones cuyo resultado se cuenta por lo devengado (compras, ventas, jornales, liquidaciones) y anticipos a cuenta. */
export const ACCRUED_LINKS = new Set(['purchase', 'sale', 'crewJob', 'settlement', 'advance', 'onAccount'])

// ───────────────────────── Índices derivados ─────────────────────────
export interface Index {
  paid: Map<ID, number> // compras: egresos vinculados
  collected: Map<ID, number> // ventas: ingresos vinculados
  saleExpensesPaid: Map<ID, number>
  crewPaid: Map<ID, number>
  /** Trabajos incluidos en una liquidación: importe liquidado de cada uno. */
  jobSettled: Map<ID, number>
  /** Liquidaciones: neto a pagar (bruto − anticipos) y lo pagado. */
  settlementNet: Map<ID, number>
  settlementPaid: Map<ID, number>
  /** Anticipos ya descontados en alguna liquidación (id del movimiento → liquidación). */
  advanceApplied: Map<ID, ID>
  byId: {
    client: Map<ID, DB['clients'][number]>
    supplier: Map<ID, DB['suppliers'][number]>
    product: Map<ID, Product>
    location: Map<ID, DB['locations'][number]>
    account: Map<ID, DB['accounts'][number]>
    category: Map<ID, DB['categories'][number]>
    lot: Map<ID, DB['lots'][number]>
    field: Map<ID, DB['fields'][number]>
    crew: Map<ID, DB['crews'][number]>
    campaign: Map<ID, DB['campaigns'][number]>
    employee: Map<ID, DB['employees'][number]>
  }
}

export function buildIndex(db: DB, asOf?: string): Index {
  const paid = new Map<ID, number>()
  const collected = new Map<ID, number>()
  const saleExpensesPaid = new Map<ID, number>()
  const crewPaid = new Map<ID, number>()
  const settlementPaid = new Map<ID, number>()
  const map = <T extends { id: ID }>(xs: T[]) => new Map(xs.map((x) => [x.id, x]))
  const sales = map(db.sales)
  const purchases = map(db.purchases)
  for (const m of db.movements) {
    if (!m.link || (asOf && m.date > asOf)) continue
    const op = m.link.kind === 'sale' ? sales.get(m.link.id) : m.link.kind === 'purchase' ? purchases.get(m.link.id) : undefined
    const v = (m.reversal ? -1 : 1) * settledARS(m, op)
    const add = (mp: Map<ID, number>) => mp.set(m.link!.id, (mp.get(m.link!.id) ?? 0) + v)
    if (m.link.kind === 'purchase' && m.type === 'egreso') add(paid)
    else if (m.link.kind === 'sale' && (m.type === 'ingreso' || m.reversal)) add(collected)
    else if (m.link.kind === 'sale' && m.type === 'egreso') add(saleExpensesPaid)
    else if (m.link.kind === 'crewJob' && m.type === 'egreso') add(crewPaid)
    else if (m.link.kind === 'settlement' && m.type === 'egreso') add(settlementPaid)
  }
  const jobSettled = new Map<ID, number>()
  const settlementNet = new Map<ID, number>()
  const advanceApplied = new Map<ID, ID>()
  const movById = new Map(db.movements.map((m) => [m.id, m]))
  for (const st of db.settlements ?? []) {
    if (asOf && st.date > asOf) continue
    for (const j of st.jobs) jobSettled.set(j.jobId, (jobSettled.get(j.jobId) ?? 0) + j.amount)
    let adv = 0
    for (const id of st.advanceIds) {
      const m = movById.get(id)
      if (!m || (asOf && m.date > asOf)) continue
      adv += mvARS(m)
      advanceApplied.set(id, st.id)
    }
    settlementNet.set(st.id, Math.max(0, settlementGross(st) - Math.round(adv)))
  }
  return {
    paid, collected, saleExpensesPaid, crewPaid, jobSettled, settlementNet, settlementPaid, advanceApplied,
    byId: {
      client: map(db.clients), supplier: map(db.suppliers), product: map(db.products), location: map(db.locations),
      account: map(db.accounts), category: map(db.categories), lot: map(db.lots), field: map(db.fields), crew: map(db.crews),
      campaign: map(db.campaigns), employee: map(db.employees ?? []),
    },
  }
}

/**
 * Cuánto cancela un pago/cobro de una operación, expresado en pesos al tipo de
 * cambio de la operación. Para operaciones en dólares, el pago se pasa a dólares
 * con el tipo de cambio del día del pago (así la deuda en dólares baja en dólares).
 */
export function settledARS(m: Movement, op?: Pick<TradeTerms, 'currency' | 'fxRate'>): number {
  const ars = mvARS(m)
  if (!op || op.currency !== 'USD') return ars
  const usd = m.currency === 'USD' ? m.amount : ars / (m.fxRate || op.fxRate || 1)
  return usd * (op.fxRate || 0)
}
/** Saldo en la moneda de la operación (p. ej. dólares para una exportación). */
export const balanceInOpCurrency = (balanceARS: number, op: Pick<TradeTerms, 'currency' | 'fxRate'>) => (op.currency === 'USD' ? balanceARS / (op.fxRate || 1) : balanceARS)

/**
 * Saldo pendiente. Menos de un peso es redondeo (p. ej. una venta en dólares cobrada al centavo) y cuenta como cancelado:
 * si no, aparecía como deuda vencida de $ 0 en la agenda, las alertas y los avisos.
 */
const owed = (b: number) => (b < 1 ? 0 : b)
export const purchaseBalance = (p: Purchase, idx: Index) => owed(purchaseTotal(p) - (idx.paid.get(p.id) ?? 0))
export const saleBalance = (s: Sale, idx: Index) => (s.status === 'Anulada' ? 0 : owed(saleTotal(s) - (idx.collected.get(s.id) ?? 0)))
export const crewJobBalance = (j: CrewJob, idx: Index) => owed(crewJobTotal(j) - (idx.crewPaid.get(j.id) ?? 0) - (idx.jobSettled.get(j.id) ?? 0))
export const settlementBalance = (s: Settlement, idx: Index) => owed((idx.settlementNet.get(s.id) ?? 0) - Math.round(idx.settlementPaid.get(s.id) ?? 0))
/** Quién hizo un trabajo o a quién se liquida: cuadrilla o empleado. */
export const workerName = (x: { crewId?: ID; employeeId?: ID }, idx: Index) =>
  (x.employeeId ? idx.byId.employee.get(x.employeeId)?.name : x.crewId ? idx.byId.crew.get(x.crewId)?.name : undefined) ?? '—'

export type PayStatus = 'Pagado' | 'Parcial' | 'Pendiente' | 'Vencido'
export function payStatus(total: number, paid: number, dueDate: string, today: string): PayStatus {
  if (paid >= total - 1) return 'Pagado'
  if (dueDate && dueDate < today) return 'Vencido'
  return paid > 0 ? 'Parcial' : 'Pendiente'
}

// ───────────────────────── Stock ─────────────────────────
export interface StockMove {
  id: string
  date: string
  kind: 'Cosecha' | 'Compra' | 'Venta' | 'Ajuste'
  direction: 'Entrada' | 'Salida'
  productId: ID
  locationId: ID
  kg: number // siempre positivo
  ref: string
  detail: string
}

export function stockMoves(db: DB, idx: Index): StockMove[] {
  const out: StockMove[] = []
  for (const h of db.harvests) {
    const lot = idx.byId.lot.get(h.lotId)
    const field = lot ? idx.byId.field.get(lot.fieldId) : undefined
    out.push({ id: h.id, date: h.date, kind: 'Cosecha', direction: 'Entrada', productId: h.productId, locationId: h.locationId, kg: h.kg, ref: 'Cosecha', detail: `${field?.name ?? ''} ${lot?.name ?? ''}`.trim() })
  }
  for (const p of db.purchases) out.push({ id: p.id, date: p.date, kind: 'Compra', direction: 'Entrada', productId: p.productId, locationId: p.locationId, kg: p.kg, ref: p.number, detail: idx.byId.supplier.get(p.supplierId)?.name ?? '' })
  for (const s of db.sales) {
    if (s.status === 'Anulada') continue
    out.push({ id: s.id, date: s.date, kind: 'Venta', direction: 'Salida', productId: s.productId, locationId: s.locationId, kg: s.kg, ref: s.number, detail: idx.byId.client.get(s.clientId)?.name ?? '' })
  }
  for (const a of db.adjustments) out.push({ id: a.id, date: a.date, kind: 'Ajuste', direction: a.kg >= 0 ? 'Entrada' : 'Salida', productId: a.productId, locationId: a.locationId, kg: Math.abs(a.kg), ref: 'Ajuste', detail: a.reason })
  return out.sort((a, b) => (a.date === b.date ? b.id.localeCompare(a.id) : b.date.localeCompare(a.date)))
}

export function stockLevels(db: DB, opts: { asOf?: string; excludeSaleId?: ID } = {}) {
  const levels = new Map<string, number>()
  const add = (p: ID, l: ID, kg: number, date: string) => {
    if (opts.asOf && date > opts.asOf) return
    const k = `${p}|${l}`
    levels.set(k, (levels.get(k) ?? 0) + kg)
  }
  for (const h of db.harvests) add(h.productId, h.locationId, h.kg, h.date)
  for (const p of db.purchases) add(p.productId, p.locationId, p.kg, p.date)
  for (const s of db.sales) if (s.status !== 'Anulada' && s.id !== opts.excludeSaleId) add(s.productId, s.locationId, -s.kg, s.date)
  for (const a of db.adjustments) add(a.productId, a.locationId, a.kg, a.date)
  return levels
}
export const stockAt = (levels: Map<string, number>, p: ID, l: ID) => levels.get(`${p}|${l}`) ?? 0
export function stockByProduct(levels: Map<string, number>) {
  const m = new Map<ID, number>()
  for (const [k, v] of levels) {
    const p = k.split('|')[0]
    m.set(p, (m.get(p) ?? 0) + v)
  }
  return m
}

// ───────────────────────── Finanzas ─────────────────────────
export function accountBalance(db: DB, accountId: ID, asOf?: string) {
  const acc = db.accounts.find((a) => a.id === accountId)
  let bal = acc?.openingBalance ?? 0
  for (const m of db.movements) {
    if (m.accountId !== accountId || (asOf && m.date > asOf)) continue
    bal += m.type === 'ingreso' ? m.amount : -m.amount
  }
  return bal
}
/** Total en caja y bancos, en pesos. Las cuentas en dólares se valúan al último tipo de cambio. */
export function totalCash(db: DB, asOf?: string) {
  const rate = latestRate(db, asOf)
  return db.accounts.reduce((s, a) => s + arsOf(accountBalance(db, a.id, asOf), a.currency, rate), 0)
}

/** Movimientos internos (fondeo de caja) que no son ingresos ni egresos reales. */
export const isInternal = (m: Movement) => !!m.transferId || !!m.notes?.startsWith('Fondeo de caja')
export const isTransfer = (m: Movement) => !!m.transferId

export function receivablesAt(db: DB, asOf: string) {
  const idx = buildIndex(db, asOf)
  return db.sales.filter((s) => s.date <= asOf).reduce((t, s) => t + saleBalance(s, idx), 0)
}
export function payablesAt(db: DB, asOf: string) {
  const idx = buildIndex(db, asOf)
  return (
    db.purchases.filter((p) => p.date <= asOf).reduce((t, p) => t + purchaseBalance(p, idx), 0) +
    db.crewJobs.filter((j) => j.date <= asOf).reduce((t, j) => t + crewJobBalance(j, idx), 0) +
    (db.settlements ?? []).filter((x) => x.date <= asOf).reduce((t, x) => t + settlementBalance(x, idx), 0)
  )
}

/** Convierte un importe en pesos de una fecha a la moneda del reporte (identidad = pesos). */
export type Conv = (ars: number, date: string) => number
const ID_CONV: Conv = (x) => x

export function flows(db: DB, r: Range, conv: Conv = ID_CONV) {
  let income = 0
  let expense = 0
  for (const m of db.movements) {
    if (!inRange(m.date, r) || isInternal(m)) continue
    if (m.type === 'ingreso') income += conv(mvARS(m), m.date)
    else expense += conv(mvARS(m), m.date)
  }
  return { income, expense }
}

/** Resultado operativo estimado (criterio devengado): ventas + otros ingresos − compras − jornales − gastos no vinculados. */
export function operatingResult(db: DB, r: Range, conv: Conv = ID_CONV) {
  let res = 0
  for (const s of db.sales) if (s.status !== 'Anulada' && inRange(s.date, r)) res += conv(saleTotal(s) - (s.expenses || 0), s.date)
  for (const p of db.purchases) if (inRange(p.date, r)) res -= conv(purchaseTotal(p), p.date)
  for (const j of db.crewJobs) if (inRange(j.date, r)) res -= conv(crewJobTotal(j), j.date)
  for (const st of db.settlements ?? []) if (inRange(st.date, r)) res -= conv(settlementSalaryPart(st), st.date)
  for (const m of db.movements) {
    if (!inRange(m.date, r) || (m.link && ACCRUED_LINKS.has(m.link.kind)) || isInternal(m)) continue
    res += (m.type === 'ingreso' ? 1 : -1) * conv(mvARS(m), m.date)
  }
  return res
}

export function kpis(db: DB, period: PeriodKey, today: string) {
  const { current, previous } = periodRange(period, today)
  const c = flows(db, current)
  const p = flows(db, previous)
  const prevEnd = period === 'all' ? today : previous.to
  return {
    income: { value: c.income, prev: p.income },
    expense: { value: c.expense, prev: p.expense },
    result: { value: operatingResult(db, current), prev: operatingResult(db, previous) },
    cash: { value: totalCash(db, today), prev: totalCash(db, prevEnd) },
    receivables: { value: receivablesAt(db, today), prev: receivablesAt(db, prevEnd) },
    payables: { value: payablesAt(db, today), prev: payablesAt(db, prevEnd) },
    range: current,
    previous,
  }
}

/** Serie mensual de ingresos/egresos (cash) para gráficos. */
export function monthlySeries(db: DB, months: number, today: string) {
  const t = parseDate(today)
  const keys: string[] = []
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(t.getFullYear(), t.getMonth() - i, 1)
    keys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }
  const rows = new Map(keys.map((k) => [k, { key: k, ingresos: 0, egresos: 0, ventas: 0, kgVendidos: 0, compras: 0, kgComprados: 0 }]))
  for (const m of db.movements) {
    if (isInternal(m)) continue
    const row = rows.get(m.date.slice(0, 7))
    if (!row) continue
    if (m.type === 'ingreso') row.ingresos += mvARS(m)
    else row.egresos += mvARS(m)
  }
  for (const s of db.sales) {
    const row = rows.get(s.date.slice(0, 7))
    if (!row || s.status === 'Anulada') continue
    row.ventas += saleTotal(s)
    row.kgVendidos += s.kg
  }
  for (const p of db.purchases) {
    const row = rows.get(p.date.slice(0, 7))
    if (!row) continue
    row.compras += purchaseTotal(p)
    row.kgComprados += p.kg
  }
  return [...rows.values()].map((r) => ({ ...r, resultado: r.ingresos - r.egresos }))
}

export function expensesByCategory(db: DB, r: Range, conv: Conv = ID_CONV) {
  const m = new Map<string, number>()
  for (const x of db.movements) {
    if (x.type !== 'egreso' || !inRange(x.date, r) || isInternal(x)) continue
    m.set(x.categoryId, (m.get(x.categoryId) ?? 0) + conv(mvARS(x), x.date))
  }
  return [...m.entries()].map(([id, value]) => ({ id, name: db.categories.find((c) => c.id === id)?.name ?? '—', value })).sort((a, b) => b.value - a.value)
}

export function activityBreakdown(db: DB, r: Range) {
  const m = new Map<Activity, { income: number; expense: number }>()
  for (const x of db.movements) {
    if (!inRange(x.date, r) || isInternal(x)) continue
    const row = m.get(x.activity) ?? { income: 0, expense: 0 }
    if (x.type === 'ingreso') row.income += mvARS(x)
    else row.expense += mvARS(x)
    m.set(x.activity, row)
  }
  return [...m.entries()].map(([activity, v]) => ({ activity, ...v, result: v.income - v.expense }))
}

// ───────────────────────── Alertas ─────────────────────────
export interface Alert {
  id: string
  severity: 'critical' | 'warning' | 'info'
  kind: 'cobro' | 'pago' | 'stock' | 'incompleto' | 'cuadrilla' | 'cheque' | 'arrendamiento' | 'riego' | 'logistica' | 'precio'
  title: string
  detail: string
  amount?: number
  to: string
}

export function computeAlerts(db: DB, today: string): Alert[] {
  const idx = buildIndex(db)
  const out: Alert[] = []
  // Clientes con saldo vencido
  const byClient = new Map<ID, { total: number; overdue: number; oldest: string }>()
  for (const s of db.sales) {
    const bal = saleBalance(s, idx)
    // Las consignaciones sin liquidar no tienen saldo cierto: tienen su propio aviso.
    if (bal <= 0 || pendingConsignment(s)) continue
    const row = byClient.get(s.clientId) ?? { total: 0, overdue: 0, oldest: s.dueDate }
    row.total += bal
    if (s.dueDate < today) row.overdue += bal
    if (s.dueDate < row.oldest) row.oldest = s.dueDate
    byClient.set(s.clientId, row)
  }
  for (const [cid, v] of byClient) {
    const c = idx.byId.client.get(cid)
    if (!c) continue
    if (v.overdue > 0) out.push({ id: `cob-${cid}`, severity: 'critical', kind: 'cobro', title: `${c.name}`, detail: `Saldo vencido hace ${plural(diffDays(today, v.oldest), 'día', 'días')}`, amount: v.overdue, to: `/clientes/${cid}` })
    else out.push({ id: `cob-${cid}`, severity: 'info', kind: 'cobro', title: `${c.name}`, detail: `Saldo a cobrar · vence ${v.oldest.split('-').reverse().join('/')}`, amount: v.total, to: `/clientes/${cid}` })
  }
  // Proveedores por pagar
  const bySup = new Map<ID, { total: number; overdue: number; due: string }>()
  for (const p of db.purchases) {
    const bal = purchaseBalance(p, idx)
    if (bal <= 0) continue
    const row = bySup.get(p.supplierId) ?? { total: 0, overdue: 0, due: p.dueDate }
    row.total += bal
    if (p.dueDate < today) row.overdue += bal
    if (p.dueDate < row.due) row.due = p.dueDate
    bySup.set(p.supplierId, row)
  }
  for (const [sid, v] of bySup) {
    const s = idx.byId.supplier.get(sid)
    if (!s) continue
    const days = diffDays(v.due, today)
    out.push({ id: `pag-${sid}`, severity: v.overdue > 0 ? 'critical' : days <= 7 ? 'warning' : 'info', kind: 'pago', title: s.name, detail: v.overdue > 0 ? `Pago vencido hace ${plural(diffDays(today, v.due), 'día', 'días')}` : days === 0 ? 'Vence hoy' : days === 1 ? 'Vence mañana' : `Vence en ${plural(days, 'día', 'días')}`, amount: v.overdue > 0 ? v.overdue : v.total, to: `/proveedores/${sid}` })
  }
  // Jornales pendientes
  const pendingCrew = db.crewJobs.filter((j) => crewJobBalance(j, idx) > 0)
  if (pendingCrew.length) {
    out.push({ id: 'crew', severity: 'warning', kind: 'cuadrilla', title: `${pendingCrew.length} trabajo${pendingCrew.length > 1 ? 's' : ''} de personal sin pagar`, detail: 'Jornales pendientes de liquidación', amount: pendingCrew.reduce((s, j) => s + crewJobBalance(j, idx), 0), to: '/produccion/cuadrillas' })
  }
  // Stock bajo
  if (db.settings.lowStockAlerts) {
    const byProd = stockByProduct(stockLevels(db))
    for (const p of db.products) {
      const kgs = byProd.get(p.id) ?? 0
      if (p.minStockKg > 0 && kgs < p.minStockKg) out.push({ id: `stk-${p.id}`, severity: kgs <= 0 ? 'critical' : 'warning', kind: 'stock', title: `Stock bajo: ${productLabel(p)}`, detail: `${Math.round(kgs).toLocaleString('es-AR')} kg disponibles (mínimo ${p.minStockKg.toLocaleString('es-AR')} kg)`, to: '/stock' })
    }
  }
  // Operaciones incompletas
  for (const s of db.sales.filter((x) => x.status === 'Pendiente de entrega')) {
    out.push({ id: `inc-${s.id}`, severity: 'warning', kind: 'incompleto', title: `Venta ${s.number} sin entregar`, detail: `${idx.byId.client.get(s.clientId)?.name ?? ''} · ${s.kg.toLocaleString('es-AR')} kg`, to: `/ventas?id=${s.id}` })
  }
  const noReceipt = db.movements.filter((m) => m.type === 'egreso' && !m.receipt && !m.link && !isInternal(m) && diffDays(today, m.date) <= 45 && mvARS(m) >= 300000)
  if (noReceipt.length) out.push({ id: 'noreceipt', severity: 'info', kind: 'incompleto', title: `${noReceipt.length} egreso${noReceipt.length > 1 ? 's' : ''} sin comprobante`, detail: 'Cargá el comprobante para completar el registro', to: '/finanzas?sinComprobante=1' })
  // Cheques: recibidos para depositar y propios por debitar en los próximos días
  for (const c of db.cheques ?? []) {
    const days = diffDays(c.dueDate, today)
    const amount = arsOf(c.amount, c.currency, latestRate(db, today))
    if (c.direction === 'recibido' && c.status === 'En cartera' && days <= 0) out.push({ id: `chq-${c.id}`, severity: 'warning', kind: 'cheque', title: `Depositar ${c.kind === 'Echeq' ? 'e-cheq' : 'cheque'} N° ${c.number}`, detail: `${c.drawer} · ${days === 0 ? 'vence hoy' : `se puede depositar desde hace ${plural(-days, 'día', 'días')}`}`, amount, to: `/cheques?id=${c.id}` })
    if (c.direction === 'emitido' && c.status === 'Emitido' && days >= 0 && days <= 7) out.push({ id: `chq-${c.id}`, severity: 'warning', kind: 'cheque', title: `Fondos para ${c.kind === 'Echeq' ? 'e-cheq' : 'cheque'} N° ${c.number}`, detail: `A ${(c.partyId ? idx.byId.supplier.get(c.partyId)?.name ?? idx.byId.client.get(c.partyId)?.name : undefined) ?? (c.drawer === db.settings.companyName ? 'proveedor' : c.drawer)} · se debita ${days === 0 ? 'hoy' : `en ${plural(days, 'día', 'días')}`}`, amount, to: `/cheques?id=${c.id}` })
    if (c.status === 'Rechazado' && diffDays(today, c.history.at(-1)?.date ?? c.dueDate) <= 30) out.push({ id: `chq-${c.id}`, severity: 'critical', kind: 'cheque', title: `Cheque rechazado N° ${c.number}`, detail: `${c.drawer} · reclamar el pago`, amount, to: `/cheques?id=${c.id}` })
  }
  const order = { critical: 0, warning: 1, info: 2 }
  return out.sort((a, b) => order[a.severity] - order[b.severity] || (b.amount ?? 0) - (a.amount ?? 0))
}

export function nextNo(list: { number: string }[], prefix: string, pad: number) {
  const max = list.reduce((m, x) => Math.max(m, Number(x.number.replace(/\D/g, '')) || 0), 0)
  return `${prefix}${String(max + 1).padStart(pad, '0')}`
}

/** Saldo total en cuentas día por día (para la evolución del dinero disponible). */
export function cashSeries(db: DB, days: number, today: string, accountId?: string) {
  const from = addDays(today, -(days - 1))
  const accs = accountId ? db.accounts.filter((a) => a.id === accountId) : db.accounts
  const ids = new Set(accs.map((a) => a.id))
  const rate = latestRate(db, today)
  let bal = accs.reduce((s, a) => s + arsOf(a.openingBalance, a.currency, rate), 0)
  const byDay = new Map<string, number>()
  for (const m of db.movements) {
    if (!ids.has(m.accountId)) continue
    // Cuentas en dólares: valuadas al último tipo de cambio, igual que el total de caja.
    const amt = m.currency === 'USD' ? m.amount * rate : m.amount
    const v = m.type === 'ingreso' ? amt : -amt
    if (m.date < from) bal += v
    else byDay.set(m.date, (byDay.get(m.date) ?? 0) + v)
  }
  const out: { date: string; saldo: number }[] = []
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i)
    bal += byDay.get(d) ?? 0
    out.push({ date: d, saldo: Math.round(bal) })
  }
  return out
}

export interface Due {
  id: string
  kind: 'cobro' | 'pago' | 'jornal' | 'liquidacion' | 'arrendamiento' | 'canon'
  refId: ID
  number: string
  party: string
  partyId?: ID
  dueDate: string
  balance: number
  overdue: boolean
  /** Qué es, cuando no es una venta o compra común (p. ej. "Venta de hacienda"). */
  what?: string
  /** Pantalla donde se registra el cobro o pago, cuando no es el formulario común. */
  to?: string
}
/** Saldos pendientes ordenados por vencimiento (cobros, pagos, jornales, liquidaciones, arrendamientos y canon de riego). */
export function upcomingDues(db: DB, idx: Index, today: string): Due[] {
  const out: Due[] = []
  for (const s of db.sales) {
    const b = saleBalance(s, idx)
    if (b > 0) out.push({ id: `c-${s.id}`, kind: 'cobro', refId: s.id, number: pendingConsignment(s) ? `${s.number} (consignación a liquidar)` : s.number, party: idx.byId.client.get(s.clientId)?.name ?? '—', partyId: s.clientId, dueDate: s.dueDate, balance: b, overdue: s.dueDate < today && !pendingConsignment(s) })
  }
  for (const p of db.purchases) {
    const b = purchaseBalance(p, idx)
    if (b > 0) out.push({ id: `p-${p.id}`, kind: 'pago', refId: p.id, number: p.number, party: idx.byId.supplier.get(p.supplierId)?.name ?? '—', partyId: p.supplierId, dueDate: p.dueDate, balance: b, overdue: p.dueDate < today })
  }
  for (const j of db.crewJobs) {
    const b = crewJobBalance(j, idx)
    if (b > 0) out.push({ id: `j-${j.id}`, kind: 'jornal', refId: j.id, number: j.task, party: workerName(j, idx), dueDate: j.date, balance: b, overdue: diffDays(today, j.date) > 15 })
  }
  for (const st of db.settlements ?? []) {
    const b = settlementBalance(st, idx)
    if (b > 0) out.push({ id: `l-${st.id}`, kind: 'liquidacion', refId: st.id, number: st.number, party: workerName(st, idx), dueDate: st.date, balance: b, overdue: diffDays(today, st.date) > 7 })
  }
  // Arrendamientos en plata: cada cuota impaga (los pagos cubren las cuotas en orden). Los cedidos son cobros.
  const rate = latestRate(db, today)
  const inCur = (m: Movement, c: Currency) => (m.currency === c ? m.amount : c === 'ARS' ? mvARS(m) : mvARS(m) / (m.fxRate || 1))
  for (const l of db.leases ?? []) {
    if (l.priceType !== 'fijo') continue
    const mine = l.direction === 'cedido'
    let paid = db.movements.filter((m) => m.link?.kind === 'lease' && m.link.id === l.id).reduce((s, m) => s + inCur(m, l.currency), 0)
    for (const i of [...l.installments].sort((a, b) => a.dueDate.localeCompare(b.dueDate))) {
      const cover = Math.min(paid, i.amount)
      paid -= cover
      const b = i.amount - cover
      if (b > 0.5) out.push({ id: `a-${i.id}`, kind: mine ? 'cobro' : 'arrendamiento', what: mine ? 'Arrendamiento' : undefined, refId: l.id, number: `${l.number}${i.note ? ` · ${i.note}` : ''}`, party: l.partyName, partyId: l.partyId, dueDate: i.dueDate, balance: arsOf(b, l.currency, rate), overdue: i.dueDate < today, to: `/produccion/arrendamientos?pagar=${l.id}` })
    }
  }
  for (const c of db.canonInstallments ?? []) {
    const paid = db.movements.filter((m) => m.link?.kind === 'canon' && m.link.id === c.id).reduce((s, m) => s + inCur(m, c.currency), 0)
    const b = c.amount - paid
    const w = db.waterRights?.find((x) => x.id === c.waterRightId)
    const field = w && db.fields.find((f) => f.id === w.fieldId)?.name
    if (b > 0.5) out.push({ id: `r-${c.id}`, kind: 'canon', refId: c.id, number: `Canon ${c.period}${field ? ` · ${field}` : ''}`, party: w?.consortium ?? 'Consorcio de riego', dueDate: c.dueDate, balance: arsOf(b, c.currency, rate), overdue: c.dueDate < today, to: `/produccion/riego?pagar=${c.id}` })
  }
  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate))
}

/** Stock total por producto al cierre de cada semana (últimas N semanas). */
export function stockSeries(db: DB, weeks: number, today: string) {
  const points: string[] = []
  for (let i = weeks - 1; i >= 0; i--) points.push(addDays(today, -i * 7))
  const events: { date: string; p: ID; kg: number }[] = []
  for (const h of db.harvests) events.push({ date: h.date, p: h.productId, kg: h.kg })
  for (const x of db.purchases) events.push({ date: x.date, p: x.productId, kg: x.kg })
  for (const x of db.sales) if (x.status !== 'Anulada') events.push({ date: x.date, p: x.productId, kg: -x.kg })
  for (const a of db.adjustments) events.push({ date: a.date, p: a.productId, kg: a.kg })
  events.sort((a, b) => a.date.localeCompare(b.date))
  const acc = new Map<ID, number>()
  let i = 0
  return points.map((pt) => {
    while (i < events.length && events[i].date <= pt) {
      acc.set(events[i].p, (acc.get(events[i].p) ?? 0) + events[i].kg)
      i++
    }
    const row: Record<string, number | string> = { date: pt }
    let total = 0
    for (const p of db.products) { const v = Math.max(0, acc.get(p.id) ?? 0); row[p.id] = v; total += v }
    row.total = total
    return row
  })
}

/** Serie mensual de un indicador por parte (cliente/proveedor) para sparklines. */
export function monthlyBy<T extends { date: string }>(items: T[], months: number, today: string, value: (x: T) => number) {
  const t = parseDate(today)
  const keys: string[] = []
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(t.getFullYear(), t.getMonth() - i, 1)
    keys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }
  const m = new Map(keys.map((k) => [k, 0]))
  for (const x of items) { const k = x.date.slice(0, 7); if (m.has(k)) m.set(k, m.get(k)! + value(x)) }
  return keys.map((k) => m.get(k)!)
}

