/**
 * Tierras: lotes físicos, rotación, tenencia, arrendamientos y riego (cálculos puros).
 */
import type { CanonInstallment, Currency, DB, ID, Lease, Movement, Tenancy, TenureKind } from '@/data/types'
import { arsOf, latestRate, mvARS, type Alert } from '@/data/selectors'
import { addDays, diffDays } from '@/lib/format'
import { formatQty } from '@/lib/units'
import { uid } from '@/lib/utils'

/** Importe de un pago expresado en la moneda del contrato (convierte con el tipo de cambio del pago). */
export function inCurrency(m: Movement, currency: Currency): number {
  if (m.currency === currency) return m.amount
  const ars = mvARS(m)
  return currency === 'ARS' ? ars : ars / (m.fxRate || 1)
}

/** Siembras de un lote físico, de la campaña más vieja a la más nueva (historial de rotación). */
export function plotRotation(db: DB, plotId: ID) {
  const start = new Map(db.campaigns.map((c) => [c.id, c.startDate]))
  return db.lots.filter((l) => l.plotId === plotId).sort((a, b) => (start.get(a.campaignId) ?? '').localeCompare(start.get(b.campaignId) ?? ''))
}

export function tenancyOf(db: DB, plotId: ID, campaignId: ID): Tenancy | undefined {
  return db.tenancies.find((t) => t.plotId === plotId && t.campaignId === campaignId)
}

/** Fija la tenencia de un lote físico en una campaña (crea o actualiza). */
export function setTenancy(d: DB, plotId: ID, campaignId: ID, kind: TenureKind, leaseId?: ID) {
  const t = d.tenancies.find((x) => x.plotId === plotId && x.campaignId === campaignId)
  if (t) { t.kind = kind; t.leaseId = leaseId }
  else d.tenancies.push({ id: uid('tn-'), plotId, campaignId, kind, leaseId })
}

/** Kilos cosechados en los lotes físicos del contrato durante su campaña. */
export function leaseHarvestKg(db: DB, lease: Lease) {
  const lots = new Set(db.lots.filter((l) => l.campaignId === lease.campaignId && l.plotId && lease.plotIds.includes(l.plotId)).map((l) => l.id))
  return db.harvests.filter((h) => lots.has(h.lotId)).reduce((s, h) => s + h.kg, 0)
}

export interface LeaseSummary {
  /** 'money' si se paga en $ o USD; 'kg' si se paga en especie o porcentaje. */
  unit: 'money' | 'kg'
  due: number
  paid: number
  balance: number
  /** Lo que ya venció y no se pagó. */
  overdue: number
  nextDue?: { date: string; amount: number }
  hectares: number
}

/**
 * Estado de un arrendamiento: cuánto se debe, cuánto se pagó (o entregó en especie)
 * y cuánto está vencido, en la moneda del contrato o en kg.
 */
export function leaseSummary(db: DB, lease: Lease, today: string): LeaseSummary {
  const hectares = db.plots.filter((p) => lease.plotIds.includes(p.id)).reduce((s, p) => s + p.hectares, 0)
  const inKind = lease.priceType !== 'fijo'
  const perUnit = lease.kindUnitKg || 1
  let due: number
  if (lease.priceType === 'porcentaje') due = (leaseHarvestKg(db, lease) * (lease.percent ?? 0)) / 100
  else due = lease.installments.reduce((s, i) => s + i.amount * (inKind ? perUnit : 1), 0)
  const paid = inKind
    ? db.adjustments.filter((a) => a.ref?.kind === 'lease' && a.ref.id === lease.id).reduce((s, a) => s + Math.abs(a.kg), 0)
    : db.movements.filter((m) => m.link?.kind === 'lease' && m.link.id === lease.id).reduce((s, m) => s + inCurrency(m, lease.currency), 0)
  const dueToDate = lease.priceType === 'porcentaje'
    ? (lease.endDate <= today ? due : 0)
    : lease.installments.filter((i) => i.dueDate <= today).reduce((s, i) => s + i.amount * (inKind ? perUnit : 1), 0)
  let acc = 0
  const next = [...lease.installments].sort((a, b) => a.dueDate.localeCompare(b.dueDate)).find((i) => { acc += i.amount * (inKind ? perUnit : 1); return acc > paid + 0.005 })
  return {
    unit: inKind ? 'kg' : 'money', due, paid, balance: Math.max(0, due - paid), overdue: Math.max(0, dueToDate - paid),
    nextDue: next ? { date: next.dueDate, amount: Math.min(next.amount * (inKind ? perUnit : 1), acc - paid) } : undefined, hectares,
  }
}

/** Genera cuotas iguales: `count` cuotas cada `everyMonths` meses desde `first`. */
export function splitInstallments(total: number, count: number, first: string, everyMonths: number, decimals = 0) {
  const n = Math.max(1, Math.floor(count))
  const f = 10 ** decimals
  const each = Math.floor((total / n) * f) / f
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(first + 'T00:00:00')
    d.setMonth(d.getMonth() + i * everyMonths)
    const amount = i === n - 1 ? Math.round((total - each * (n - 1)) * f) / f : each
    return { id: uid('cu-'), dueDate: d.toISOString().slice(0, 10), amount, note: `Cuota ${i + 1} de ${n}` }
  })
}

export type CanonStatus = 'Pagada' | 'Parcial' | 'Pendiente' | 'Vencida'
/** Estado de una cuota del canon de riego según los pagos vinculados. */
export function canonStatus(db: DB, c: CanonInstallment, today: string): { paid: number; balance: number; status: CanonStatus } {
  const paid = db.movements.filter((m) => m.link?.kind === 'canon' && m.link.id === c.id).reduce((s, m) => s + inCurrency(m, c.currency), 0)
  const balance = Math.max(0, c.amount - paid)
  const status: CanonStatus = balance <= 0.5 ? 'Pagada' : c.dueDate < today ? 'Vencida' : paid > 0 ? 'Parcial' : 'Pendiente'
  return { paid, balance, status }
}

/** Resumen del riego de un establecimiento en un período: horas de turno y deuda de canon. */
export function waterSummary(db: DB, fieldId: ID, today: string) {
  const rights = db.waterRights.filter((w) => w.fieldId === fieldId)
  const ids = new Set(rights.map((r) => r.id))
  const cuotas = db.canonInstallments.filter((c) => ids.has(c.waterRightId))
  const st = cuotas.map((c) => ({ c, ...canonStatus(db, c, today) }))
  const plots = new Set(db.plots.filter((p) => p.fieldId === fieldId).map((p) => p.id))
  const lastYear = addDays(today, -365)
  // En pesos: las cuotas en dólares se pasan con la cotización del día.
  const rate = latestRate(db, today)
  const ars = (x: (typeof st)[number]) => arsOf(x.balance, x.c.currency, rate)
  return {
    rightHa: rights.reduce((s, r) => s + r.rightHa, 0),
    owed: st.reduce((s, x) => s + ars(x), 0),
    overdue: st.filter((x) => x.status === 'Vencida').reduce((s, x) => s + ars(x), 0),
    hoursYear: db.irrigationTurns.filter((t) => plots.has(t.plotId) && t.date >= lastYear).reduce((s, t) => s + t.hours, 0),
  }
}

/** Avisos de tierras: cuotas de arrendamiento y de canon vencidas o que vencen en los próximos 10 días. */
export function landAlerts(db: DB, today: string): Alert[] {
  const out: Alert[] = []
  const rate = latestRate(db, today)
  const soon = addDays(today, 10)
  for (const l of db.leases) {
    const s = leaseSummary(db, l, today)
    if (s.balance <= 0.5) continue
    const fmtAmt = (x: number) => (s.unit === 'kg' ? formatQty(x, l.kindUnit ?? 'kg', db.settings.units) : undefined)
    const verb = l.direction === 'tomado' ? 'Pagar' : 'Cobrar'
    if (s.overdue > 0.5) {
      out.push({ id: `arr-${l.id}`, severity: l.direction === 'tomado' ? 'critical' : 'warning', kind: 'arrendamiento', title: `${verb} arrendamiento ${l.number}`, detail: `${l.partyName} · cuota vencida${fmtAmt(s.overdue) ? ` · ${fmtAmt(s.overdue)}` : ''}`, amount: s.unit === 'money' ? arsOf(s.overdue, l.currency, rate) : undefined, to: s.unit === 'money' ? `/produccion/arrendamientos?pagar=${l.id}` : '/produccion/arrendamientos' })
    } else if (s.nextDue && s.nextDue.date <= soon) {
      const d = diffDays(s.nextDue.date, today)
      out.push({ id: `arr-${l.id}`, severity: 'warning', kind: 'arrendamiento', title: `${verb} arrendamiento ${l.number}`, detail: `${l.partyName} · vence ${d === 0 ? 'hoy' : `en ${d} ${d === 1 ? 'día' : 'días'}`}${fmtAmt(s.nextDue.amount) ? ` · ${fmtAmt(s.nextDue.amount)}` : ''}`, amount: s.unit === 'money' ? arsOf(s.nextDue.amount, l.currency, rate) : undefined, to: s.unit === 'money' ? `/produccion/arrendamientos?pagar=${l.id}` : '/produccion/arrendamientos' })
    }
  }
  const cuotas = db.canonInstallments.map((c) => ({ c, ...canonStatus(db, c, today) })).filter((x) => x.balance > 0.5 && x.c.dueDate <= soon)
  const late = cuotas.filter((x) => x.status === 'Vencida')
  const next = cuotas.filter((x) => x.status !== 'Vencida')
  const sum = (xs: typeof cuotas) => xs.reduce((t, x) => t + arsOf(x.balance, x.c.currency, rate), 0)
  if (late.length) out.push({ id: 'canon-late', severity: 'critical', kind: 'riego', title: `${late.length} cuota${late.length > 1 ? 's' : ''} de canon de riego vencida${late.length > 1 ? 's' : ''}`, detail: 'Pagá el canon para no perder el turno de agua', amount: sum(late), to: '/produccion/riego' })
  if (next.length) out.push({ id: 'canon-next', severity: 'warning', kind: 'riego', title: `Canon de riego por vencer`, detail: `${next.length} cuota${next.length > 1 ? 's' : ''} en los próximos 10 días`, amount: sum(next), to: '/produccion/riego' })
  return out
}
