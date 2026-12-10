/**
 * Mano de obra (cálculos puros): trabajos por jornal o a destajo, anticipos y liquidaciones.
 *
 * - Un trabajo (CrewJob) es de una cuadrilla o de un empleado; su costo va al lote si tiene uno.
 * - Un anticipo es un pago a cuenta (movimiento con link `advance` → id de la cuadrilla o empleado).
 * - Una liquidación junta trabajos pendientes + sueldo + premios − descuentos, descuenta anticipos
 *   y deja el neto a pagar. Su pago es un movimiento con link `settlement`.
 * - El sueldo liquidado se imputa a un lote, se prorratea por hectárea entre los lotes de una campaña,
 *   o queda como gasto general.
 */
import type { CrewJob, DB, Employee, ID, Movement, PaymentMethod, Settlement } from '@/data/types'
import { buildIndex, crewJobBalance, mvARS, nextNo, settlementBalance, settlementGross, settlementSalaryPart, workerName, type Alert, type Index } from '@/data/selectors'
import { addDays, money } from '@/lib/format'
import { uid } from '@/lib/utils'

export const SALARY_CATEGORY = 'Sueldos y cargas sociales'
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export const monthName = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`

export class LaborError extends Error {}

/** A quién se le paga: cuadrilla o empleado. */
export type Target = { kind: 'crew' | 'employee'; id: ID }
export const targetKey = (t: Target) => `${t.kind}:${t.id}`
export const parseTarget = (k: string): Target | undefined => {
  const [kind, id] = k.split(':')
  return (kind === 'crew' || kind === 'employee') && id ? { kind, id } : undefined
}
export const targetOf = (x: { crewId?: ID; employeeId?: ID }): Target | undefined =>
  x.employeeId ? { kind: 'employee', id: x.employeeId } : x.crewId ? { kind: 'crew', id: x.crewId } : undefined
const isOf = (x: { crewId?: ID; employeeId?: ID }, t: Target) => (t.kind === 'employee' ? x.employeeId === t.id : !x.employeeId && x.crewId === t.id)

/** Anticipos pagados a una cuadrilla o empleado. */
export const advancesOf = (db: DB, targetId: ID) => db.movements.filter((m) => m.link?.kind === 'advance' && m.link.id === targetId && m.type === 'egreso')
/** Anticipos todavía no descontados en ninguna liquidación. */
export const openAdvances = (db: DB, idx: Index, targetId: ID) => advancesOf(db, targetId).filter((m) => !idx.advanceApplied.has(m.id))

/** Trabajos con saldo de una cuadrilla o empleado (opcionalmente hasta una fecha). */
export function pendingJobs(db: DB, idx: Index, t: Target, to?: string) {
  return db.crewJobs.filter((j) => isOf(j, t) && (!to || j.date <= to) && crewJobBalance(j, idx) > 0).sort((a, b) => a.date.localeCompare(b.date))
}

/** Liquidaciones de una cuadrilla o empleado, la más nueva primero. */
export const settlementsOf = (db: DB, t: Target) => db.settlements.filter((s) => isOf(s, t)).sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))

/** Lo que se le debe hoy: trabajos pendientes + liquidaciones sin pagar − anticipos sin descontar. */
export function owedTo(db: DB, idx: Index, t: Target) {
  const jobs = db.crewJobs.filter((j) => isOf(j, t)).reduce((s, j) => s + crewJobBalance(j, idx), 0)
  const sett = db.settlements.filter((s) => isOf(s, t)).reduce((x, s) => x + settlementBalance(s, idx), 0)
  const adv = openAdvances(db, idx, t.id).reduce((s, m) => s + mvARS(m), 0)
  return { jobs, settlements: sett, advances: Math.round(adv), net: Math.round(jobs + sett - adv) }
}

const lastDay = (ym: string) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}` }
export const monthRange = (ym: string) => ({ from: `${ym}-01`, to: lastDay(ym) })

/** Meses (o fracción) entre dos fechas: un mes calendario completo cuenta 1. */
export function monthsBetween(from: string, to: string) {
  if (!from || !to || to < from) return 0
  let n = 0
  let cur = from
  while (cur <= to) {
    const ym = cur.slice(0, 7)
    const end = lastDay(ym) < to ? lastDay(ym) : to
    const daysInMonth = Number(lastDay(ym).slice(8))
    n += (Number(end.slice(8)) - Number(cur.slice(8)) + 1) / daysInMonth
    cur = addDays(lastDay(ym), 1)
  }
  return Math.round(n * 100) / 100
}

/** Sueldo sugerido para un período (personal mensual). */
export const suggestedSalary = (e: Employee, from: string, to: string) => (e.pay === 'mensual' ? Math.round(e.salary * monthsBetween(from, to)) : 0)

/** Meses cerrados sin sueldo liquidado de un empleado mensual (como máximo los últimos 3). */
export function pendingSalaryMonths(db: DB, e: Employee, today: string): string[] {
  if (e.pay !== 'mensual' || !e.active) return []
  const out: string[] = []
  const cur = today.slice(0, 7)
  const start = e.startDate ? e.startDate.slice(0, 7) : cur
  const own = db.settlements.filter((s) => s.employeeId === e.id && s.salary > 0)
  for (let i = 3; i >= 1; i--) {
    const d = new Date(Number(cur.slice(0, 4)), Number(cur.slice(5, 7)) - 1 - i, 1)
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    if (ym < start) continue
    const r = monthRange(ym)
    if (!own.some((s) => s.from <= r.to && s.to >= r.from)) out.push(ym)
  }
  return out
}

/** Costo de sueldos (parte no cubierta por trabajos) imputado a cada lote, por rubro. */
export function laborCostsByLot(db: DB) {
  const out = new Map<ID, Map<string, number>>()
  const add = (lotId: ID, v: number) => {
    const m = out.get(lotId) ?? new Map<string, number>()
    m.set(SALARY_CATEGORY, (m.get(SALARY_CATEGORY) ?? 0) + v)
    out.set(lotId, m)
  }
  for (const s of db.settlements) {
    const v = settlementSalaryPart(s)
    if (!v) continue
    if (s.lotId) add(s.lotId, v)
    else if (s.campaignId) {
      const lots = db.lots.filter((l) => l.campaignId === s.campaignId && l.hectares > 0)
      const ha = lots.reduce((t, l) => t + l.hectares, 0)
      for (const l of lots) add(l.id, (v * l.hectares) / ha)
    }
  }
  return out
}

export interface SettlementInput {
  /** Id a usar (para poder abrir el recibo después de guardar). */
  id?: ID
  date: string
  from: string
  to: string
  target: Target
  jobIds: ID[]
  salary: number
  extras: number
  deductions: number
  advanceIds: ID[]
  lotId?: ID
  campaignId?: ID
  notes: string
}
export interface PayNow { accountId: ID; method: PaymentMethod; date?: string }

function categoryFor(d: DB, t: Target) {
  const re = t.kind === 'employee' ? /sueldo/i : /cuadrilla|mano de obra/i
  let c = d.categories.find((x) => x.type === 'egreso' && (t.kind === 'crew' ? x.id === 'c-cua' : x.id === 'c-sue')) ?? d.categories.find((x) => x.type === 'egreso' && re.test(x.name))
  if (!c) { c = { id: uid('c-'), name: t.kind === 'employee' ? SALARY_CATEGORY : 'Mano de obra y cuadrillas', type: 'egreso' }; d.categories.push(c) }
  return c.id
}

/** Valida y crea una liquidación (y su pago si se indica). Lanza LaborError con el motivo. */
export function saveSettlement(d: DB, x: SettlementInput, pay?: PayNow): Settlement {
  const idx = buildIndex(d)
  const t = x.target
  const who = t.kind === 'crew' ? d.crews.find((c) => c.id === t.id) : d.employees.find((e) => e.id === t.id)
  if (!who) throw new LaborError('Elegí a quién se liquida.')
  if (!x.from || !x.to || x.to < x.from) throw new LaborError('El período no es válido: la fecha "hasta" tiene que ser igual o posterior a "desde".')
  if ([x.salary, x.extras, x.deductions].some((n) => n < 0)) throw new LaborError('Sueldo, premios y descuentos no pueden ser negativos.')
  const jobs: Settlement['jobs'] = []
  for (const id of x.jobIds) {
    const j = d.crewJobs.find((y) => y.id === id)
    if (!j || !isOf(j, t)) throw new LaborError('Uno de los trabajos no corresponde a quien se liquida.')
    const b = crewJobBalance(j, idx)
    if (b <= 0) throw new LaborError(`El trabajo "${j.task}" del ${j.date} ya está pagado o liquidado.`)
    jobs.push({ jobId: id, amount: b })
  }
  const advances: Movement[] = []
  for (const id of x.advanceIds) {
    const m = d.movements.find((y) => y.id === id)
    if (!m || m.link?.kind !== 'advance' || m.link.id !== t.id) throw new LaborError('Uno de los anticipos no corresponde a quien se liquida.')
    if (idx.advanceApplied.has(id)) throw new LaborError('Uno de los anticipos ya se descontó en otra liquidación.')
    advances.push(m)
  }
  const st: Settlement = {
    id: x.id ?? uid('st-'), number: nextNo(d.settlements, 'L-', 4), date: x.date, from: x.from, to: x.to,
    ...(t.kind === 'crew' ? { crewId: t.id } : { employeeId: t.id }),
    jobs, salary: Math.round(x.salary), extras: Math.round(x.extras), deductions: Math.round(x.deductions), advanceIds: advances.map((m) => m.id),
    lotId: x.lotId || undefined, campaignId: x.lotId ? undefined : x.campaignId || undefined, notes: x.notes.trim(),
  }
  const gross = settlementGross(st)
  if (gross <= 0) throw new LaborError('No hay nada para liquidar: elegí trabajos pendientes o cargá el sueldo del período.')
  const adv = Math.round(advances.reduce((s, m) => s + mvARS(m), 0))
  if (adv > gross) throw new LaborError(`Los anticipos (${money(adv)}) superan lo liquidado (${money(gross)}). Destildá alguno: se descuenta en la próxima liquidación.`)
  d.settlements.push(st)
  const net = gross - adv
  if (pay && net > 0) {
    if (!d.accounts.some((a) => a.id === pay.accountId)) throw new LaborError('Elegí la cuenta de la que sale el pago.')
    d.movements.push(paymentMovement(d, st, net, pay))
  }
  return st
}

function paymentMovement(d: DB, st: Settlement, amount: number, pay: PayNow): Movement {
  const t = targetOf(st)!
  const name = workerName(st, buildIndex(d))
  const acc = d.accounts.find((a) => a.id === pay.accountId)
  return {
    id: uid('m-'), number: nextNo(d.movements, 'M-', 5), type: 'egreso', date: pay.date ?? st.date, amount, currency: acc?.currency ?? 'ARS',
    categoryId: categoryFor(d, t), activity: t.kind === 'crew' ? 'Cuadrillas' : st.lotId || st.campaignId ? 'Producción propia' : 'Administración',
    accountId: pay.accountId, method: pay.method, description: `Liquidación ${st.number} — ${name}`, receipt: '', notes: `Período ${st.from} a ${st.to}`,
    link: { kind: 'settlement', id: st.id }, createdAt: new Date().toISOString(),
  }
}

/** Elimina una liquidación y sus pagos. Los trabajos vuelven a quedar pendientes y los anticipos sin descontar. */
export function removeSettlement(d: DB, id: ID) {
  d.settlements = d.settlements.filter((s) => s.id !== id)
  d.movements = d.movements.filter((m) => !(m.link?.kind === 'settlement' && m.link.id === id))
}

/** Registra un anticipo (pago a cuenta) a una cuadrilla o empleado. */
export function addAdvance(d: DB, t: Target, a: { date: string; amount: number; accountId: ID; method: PaymentMethod; notes: string }) {
  const who = t.kind === 'crew' ? d.crews.find((c) => c.id === t.id)?.name : d.employees.find((e) => e.id === t.id)?.name
  if (!who) throw new LaborError('Elegí a quién se le da el anticipo.')
  if (!(a.amount > 0)) throw new LaborError('Ingresá un importe mayor a cero.')
  const acc = d.accounts.find((x) => x.id === a.accountId)
  if (!acc) throw new LaborError('Elegí la cuenta de la que sale el anticipo.')
  const m: Movement = {
    id: uid('m-'), number: nextNo(d.movements, 'M-', 5), type: 'egreso', date: a.date, amount: Math.round(a.amount), currency: acc.currency,
    categoryId: categoryFor(d, t), activity: t.kind === 'crew' ? 'Cuadrillas' : 'Administración', accountId: a.accountId, method: a.method,
    description: `Anticipo a ${who}`, receipt: '', notes: a.notes, link: { kind: 'advance', id: t.id }, createdAt: new Date().toISOString(),
  }
  d.movements.push(m)
  return m
}

/** Avisos: sueldos sin liquidar, liquidaciones sin pagar, anticipos viejos sin descontar. */
export function laborAlerts(db: DB, today: string): Alert[] {
  const out: Alert[] = []
  const idx = buildIndex(db)
  for (const e of db.employees) {
    const months = pendingSalaryMonths(db, e, today)
    if (months.length) out.push({ id: `sal-${e.id}`, severity: months.length > 1 ? 'warning' : 'info', kind: 'cuadrilla', title: `Sueldo sin liquidar: ${e.name}`, detail: months.map(monthName).join(', '), amount: e.salary * months.length, to: '/produccion/cuadrillas' })
  }
  const unpaid = db.settlements.filter((s) => settlementBalance(s, idx) > 0)
  if (unpaid.length) out.push({ id: 'sett-unpaid', severity: unpaid.some((s) => s.date < addDays(today, -7)) ? 'warning' : 'info', kind: 'cuadrilla', title: `${unpaid.length} liquidaci${unpaid.length > 1 ? 'ones' : 'ón'} sin pagar`, detail: unpaid.slice(0, 3).map((s) => `${s.number} ${workerName(s, idx)}`).join(', '), amount: unpaid.reduce((s, x) => s + settlementBalance(x, idx), 0), to: '/produccion/cuadrillas' })
  const old = db.movements.filter((m) => m.link?.kind === 'advance' && !idx.advanceApplied.has(m.id) && m.date < addDays(today, -30))
  if (old.length) out.push({ id: 'adv-old', severity: 'info', kind: 'cuadrilla', title: `${old.length} anticipo${old.length > 1 ? 's' : ''} sin descontar hace más de 30 días`, detail: 'Descontalos en la próxima liquidación', amount: Math.round(old.reduce((s, m) => s + mvARS(m), 0)), to: '/produccion/cuadrillas' })
  return out
}

/** Trabajo a destajo a partir de una cosecha manual (bolsas o big bags cosechados por la cuadrilla). */
export function harvestJob(h: { id: ID; date: string; lotId: ID; kg: number }, crewId: ID, basis: 'bolsa' | 'bigbag' | 'kg', qty: number, rate: number, members: number): CrewJob {
  return { id: uid('cj-'), date: h.date, crewId, lotId: h.lotId, task: 'Cosecha', workers: members, days: 1, rate, basis, qty, harvestId: h.id, notes: `${qty} ${basis === 'bolsa' ? 'bolsas' : basis === 'bigbag' ? 'big bags' : 'kg'} cosechados` }
}

