import type { Activity, CrewJob, DB, ID, Movement, Product, Purchase, Sale } from './types.ts'
import { addDays, diffDays, parseDate, toISO } from '../lib/format.ts'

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
export const purchaseTotal = (p: Purchase) => Math.round(p.kg * p.pricePerKg + (p.freight || 0) + (p.extraCosts || 0))
export const purchaseGoods = (p: Purchase) => Math.round(p.kg * p.pricePerKg)
export const saleTotal = (s: Sale) => Math.round(s.kg * s.pricePerKg)
export const crewJobTotal = (j: CrewJob) => Math.round(j.workers * j.days * j.rate)

// ───────────────────────── Índices derivados ─────────────────────────
export interface Index {
  paid: Map<ID, number> // compras: egresos vinculados
  collected: Map<ID, number> // ventas: ingresos vinculados
  saleExpensesPaid: Map<ID, number>
  crewPaid: Map<ID, number>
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
  }
}

export function buildIndex(db: DB, asOf?: string): Index {
  const paid = new Map<ID, number>()
  const collected = new Map<ID, number>()
  const saleExpensesPaid = new Map<ID, number>()
  const crewPaid = new Map<ID, number>()
  for (const m of db.movements) {
    if (!m.link || (asOf && m.date > asOf)) continue
    const add = (map: Map<ID, number>) => map.set(m.link!.id, (map.get(m.link!.id) ?? 0) + m.amount)
    if (m.link.kind === 'purchase' && m.type === 'egreso') add(paid)
    else if (m.link.kind === 'sale' && m.type === 'ingreso') add(collected)
    else if (m.link.kind === 'sale' && m.type === 'egreso') add(saleExpensesPaid)
    else if (m.link.kind === 'crewJob' && m.type === 'egreso') add(crewPaid)
  }
  const map = <T extends { id: ID }>(xs: T[]) => new Map(xs.map((x) => [x.id, x]))
  return {
    paid, collected, saleExpensesPaid, crewPaid,
    byId: {
      client: map(db.clients), supplier: map(db.suppliers), product: map(db.products), location: map(db.locations),
      account: map(db.accounts), category: map(db.categories), lot: map(db.lots), field: map(db.fields), crew: map(db.crews),
      campaign: map(db.campaigns),
    },
  }
}

export const purchaseBalance = (p: Purchase, idx: Index) => Math.max(0, purchaseTotal(p) - (idx.paid.get(p.id) ?? 0))
export const saleBalance = (s: Sale, idx: Index) => (s.status === 'Anulada' ? 0 : Math.max(0, saleTotal(s) - (idx.collected.get(s.id) ?? 0)))
export const crewJobBalance = (j: CrewJob, idx: Index) => Math.max(0, crewJobTotal(j) - (idx.crewPaid.get(j.id) ?? 0))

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
export function totalCash(db: DB, asOf?: string) {
  return db.accounts.reduce((s, a) => s + accountBalance(db, a.id, asOf), 0)
}

/** Movimientos internos (fondeo de caja) que no son ingresos ni egresos reales. */
export const isInternal = (m: Movement) => m.notes?.startsWith('Fondeo de caja')

export function receivablesAt(db: DB, asOf: string) {
  const idx = buildIndex(db, asOf)
  return db.sales.filter((s) => s.date <= asOf).reduce((t, s) => t + saleBalance(s, idx), 0)
}
export function payablesAt(db: DB, asOf: string) {
  const idx = buildIndex(db, asOf)
  return (
    db.purchases.filter((p) => p.date <= asOf).reduce((t, p) => t + purchaseBalance(p, idx), 0) +
    db.crewJobs.filter((j) => j.date <= asOf).reduce((t, j) => t + crewJobBalance(j, idx), 0)
  )
}

export function flows(db: DB, r: Range) {
  let income = 0
  let expense = 0
  for (const m of db.movements) {
    if (!inRange(m.date, r) || isInternal(m)) continue
    if (m.type === 'ingreso') income += m.amount
    else expense += m.amount
  }
  return { income, expense }
}

/** Resultado operativo estimado (criterio devengado): ventas + otros ingresos − compras − jornales − gastos no vinculados. */
export function operatingResult(db: DB, r: Range) {
  let res = 0
  for (const s of db.sales) if (s.status !== 'Anulada' && inRange(s.date, r)) res += saleTotal(s) - (s.expenses || 0)
  for (const p of db.purchases) if (inRange(p.date, r)) res -= purchaseTotal(p)
  for (const j of db.crewJobs) if (inRange(j.date, r)) res -= crewJobTotal(j)
  for (const m of db.movements) {
    if (!inRange(m.date, r) || m.link || isInternal(m)) continue
    res += m.type === 'ingreso' ? m.amount : -m.amount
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
    if (m.type === 'ingreso') row.ingresos += m.amount
    else row.egresos += m.amount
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

export function expensesByCategory(db: DB, r: Range) {
  const m = new Map<string, number>()
  for (const x of db.movements) {
    if (x.type !== 'egreso' || !inRange(x.date, r) || isInternal(x)) continue
    m.set(x.categoryId, (m.get(x.categoryId) ?? 0) + x.amount)
  }
  return [...m.entries()].map(([id, value]) => ({ id, name: db.categories.find((c) => c.id === id)?.name ?? '—', value })).sort((a, b) => b.value - a.value)
}

export function activityBreakdown(db: DB, r: Range) {
  const m = new Map<Activity, { income: number; expense: number }>()
  for (const x of db.movements) {
    if (!inRange(x.date, r) || isInternal(x)) continue
    const row = m.get(x.activity) ?? { income: 0, expense: 0 }
    if (x.type === 'ingreso') row.income += x.amount
    else row.expense += x.amount
    m.set(x.activity, row)
  }
  return [...m.entries()].map(([activity, v]) => ({ activity, ...v, result: v.income - v.expense }))
}

// ───────────────────────── Alertas ─────────────────────────
export interface Alert {
  id: string
  severity: 'critical' | 'warning' | 'info'
  kind: 'cobro' | 'pago' | 'stock' | 'incompleto' | 'cuadrilla'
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
    if (bal <= 0) continue
    const row = byClient.get(s.clientId) ?? { total: 0, overdue: 0, oldest: s.dueDate }
    row.total += bal
    if (s.dueDate < today) row.overdue += bal
    if (s.dueDate < row.oldest) row.oldest = s.dueDate
    byClient.set(s.clientId, row)
  }
  for (const [cid, v] of byClient) {
    const c = idx.byId.client.get(cid)
    if (!c) continue
    if (v.overdue > 0) out.push({ id: `cob-${cid}`, severity: 'critical', kind: 'cobro', title: `${c.name}`, detail: `Saldo vencido hace ${diffDays(today, v.oldest)} días`, amount: v.overdue, to: `/clientes?id=${cid}` })
    else out.push({ id: `cob-${cid}`, severity: 'info', kind: 'cobro', title: `${c.name}`, detail: `Saldo a cobrar · vence ${v.oldest.split('-').reverse().join('/')}`, amount: v.total, to: `/clientes?id=${cid}` })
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
    out.push({ id: `pag-${sid}`, severity: v.overdue > 0 ? 'critical' : days <= 7 ? 'warning' : 'info', kind: 'pago', title: s.name, detail: v.overdue > 0 ? 'Pago vencido' : `Vence en ${days} días`, amount: v.total, to: `/proveedores?id=${sid}` })
  }
  // Jornales pendientes
  const pendingCrew = db.crewJobs.filter((j) => crewJobBalance(j, idx) > 0)
  if (pendingCrew.length) {
    out.push({ id: 'crew', severity: 'warning', kind: 'cuadrilla', title: `${pendingCrew.length} trabajo${pendingCrew.length > 1 ? 's' : ''} de cuadrilla sin pagar`, detail: 'Jornales pendientes de liquidación', amount: pendingCrew.reduce((s, j) => s + crewJobBalance(j, idx), 0), to: '/cuadrillas' })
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
  const noReceipt = db.movements.filter((m) => m.type === 'egreso' && !m.receipt && !m.link && !isInternal(m) && diffDays(today, m.date) <= 45 && m.amount >= 300000)
  if (noReceipt.length) out.push({ id: 'noreceipt', severity: 'info', kind: 'incompleto', title: `${noReceipt.length} egreso${noReceipt.length > 1 ? 's' : ''} sin comprobante`, detail: 'Cargá el comprobante para completar el registro', to: '/finanzas?sinComprobante=1' })
  const order = { critical: 0, warning: 1, info: 2 }
  return out.sort((a, b) => order[a.severity] - order[b.severity] || (b.amount ?? 0) - (a.amount ?? 0))
}

export function nextNo(list: { number: string }[], prefix: string, pad: number) {
  const max = list.reduce((m, x) => Math.max(m, Number(x.number.replace(/\D/g, '')) || 0), 0)
  return `${prefix}${String(max + 1).padStart(pad, '0')}`
}
