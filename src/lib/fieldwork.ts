/**
 * Labores, insumos y stock en campo (cálculos puros).
 *
 * Insumos: cada compra es una entrada con costo unitario; cada labor consume insumos
 * (salidas con lote) que se valúan al costo promedio ponderado de las compras hasta esa fecha.
 * Así el costo de semillas, fertilizantes y fitosanitarios llega al lote donde se usaron.
 */
import type { DB, FieldTask, ID, InputKind, InputMove, InputUnit } from '@/data/types'
import { arsOf, mvARS, productLabel, stockAt, stockLevels, type Alert } from '@/data/selectors'
import { uid } from '@/lib/utils'
import { releaseLinks } from '@/lib/onaccount'

export const INPUT_UNIT_LABEL: Record<InputUnit, string> = { kg: 'kg', l: 'litros', unidad: 'unidades' }
export const INPUT_UNIT_SHORT: Record<InputUnit, string> = { kg: 'kg', l: 'L', unidad: 'u.' }
/** Rubro de costo de cada tipo de insumo (coincide con las categorías de egresos). */
export const INPUT_CATEGORY: Record<InputKind, string> = {
  Semilla: 'Semillas', Fertilizante: 'Fertilizantes', Herbicida: 'Agroquímicos', Insecticida: 'Agroquímicos', Fungicida: 'Agroquímicos', Combustible: 'Combustible', Otro: 'Otros insumos',
}
/** Categoría de egreso para pagar la compra de un insumo. */
export const INPUT_EXPENSE: Record<InputKind, RegExp> = {
  Semilla: /semilla/i, Fertilizante: /fertiliz/i, Herbicida: /agroqu|fitosan/i, Insecticida: /agroqu|fitosan/i, Fungicida: /agroqu|fitosan/i, Combustible: /combust/i, Otro: /insumo/i,
}
export const CONTRACTOR_CATEGORY = 'Labores contratadas'

const r2 = (n: number) => Math.round(n * 1000) / 1000

/** Existencia de un insumo (opcionalmente a una fecha). */
export function inputStock(db: DB, inputId: ID, asOf?: string) {
  return r2(db.inputMoves.filter((m) => m.inputId === inputId && (!asOf || m.date <= asOf)).reduce((s, m) => s + m.qty, 0))
}

/** Dosis habitual por hectárea de un insumo: mediana de las últimas 5 labores que lo usaron (sin contar `excludeTaskId`). */
export function usualDose(db: DB, inputId: ID, excludeTaskId?: ID): number | undefined {
  const doses = db.inputMoves
    .filter((m) => m.inputId === inputId && m.taskId && m.taskId !== excludeTaskId && m.qty < 0)
    .map((m) => ({ date: m.date, ha: db.fieldTasks.find((t) => t.id === m.taskId)?.hectares ?? 0, qty: -m.qty }))
    .filter((x) => x.ha > 0)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 5)
    .map((x) => x.qty / x.ha)
    .sort((a, b) => a - b)
  if (!doses.length) return undefined
  const mid = doses.length >> 1
  return r2(doses.length % 2 ? doses[mid] : (doses[mid - 1] + doses[mid]) / 2)
}

/** Si la dosis se aleja 3 veces o más de la habitual, devuelve la habitual y la proporción. */
export function doseCheck(db: DB, inputId: ID, dose: number, excludeTaskId?: ID) {
  const usual = usualDose(db, inputId, excludeTaskId)
  if (!usual || !(dose > 0)) return undefined
  const ratio = dose / usual
  return ratio >= 3 || ratio <= 1 / 3 ? { usual, ratio } : undefined
}

/** Costo promedio ponderado en pesos por unidad, con las compras hasta `asOf` (si no hay, con todas). */
export function inputAvgCost(db: DB, inputId: ID, asOf?: string) {
  const entries = db.inputMoves.filter((m) => m.inputId === inputId && m.qty > 0 && m.unitCost !== undefined)
  const upTo = asOf ? entries.filter((m) => m.date <= asOf) : entries
  const list = upTo.length ? upTo : entries
  const qty = list.reduce((s, m) => s + m.qty, 0)
  if (!qty) return 0
  return list.reduce((s, m) => s + arsOf((m.unitCost ?? 0) * m.qty, m.currency, m.fxRate), 0) / qty
}

/** Valor en pesos de un consumo (salida) al costo promedio de su fecha. */
export const consumptionARS = (db: DB, m: InputMove) => (m.qty < 0 ? -m.qty * inputAvgCost(db, m.inputId, m.date) : 0)

export interface InputRow { id: ID; stock: number; avgCost: number; value: number; low: boolean; usedCampaign: number }
/** Existencia, costo promedio y valor de cada insumo. */
export function inputRows(db: DB, campaignId?: ID): InputRow[] {
  const lots = new Set(db.lots.filter((l) => l.campaignId === campaignId).map((l) => l.id))
  return db.inputs.map((i) => {
    const stock = inputStock(db, i.id)
    const avgCost = inputAvgCost(db, i.id)
    const usedCampaign = -db.inputMoves.filter((m) => m.inputId === i.id && m.qty < 0 && m.lotId && lots.has(m.lotId)).reduce((s, m) => s + m.qty, 0)
    return { id: i.id, stock, avgCost, value: Math.max(0, stock) * avgCost, low: i.minStock > 0 && stock < i.minStock, usedCampaign }
  })
}

/** Costo de una labor en pesos: el contratista (ha × $/ha) y los insumos usados. */
export function taskCost(db: DB, t: FieldTask) {
  const contractor = t.mode === 'contratista' ? arsOf(t.hectares * t.costPerHa, t.currency, t.fxRate) : 0
  const inputs = db.inputMoves.filter((m) => m.taskId === t.id).reduce((s, m) => s + consumptionARS(db, m), 0)
  return { contractor, inputs, total: contractor + inputs }
}

/** Lo pagado al contratista de una labor (en la moneda de la labor) y el saldo. */
export function contractorBalance(db: DB, t: FieldTask) {
  if (t.mode !== 'contratista') return { due: 0, paid: 0, balance: 0 }
  const due = t.hectares * t.costPerHa
  const paid = db.movements.filter((m) => m.link?.kind === 'task' && m.link.id === t.id).reduce((s, m) => {
    if (m.currency === t.currency) return s + m.amount
    const ars = mvARS(m)
    return s + (t.currency === 'ARS' ? ars : ars / (m.fxRate || t.fxRate || 1))
  }, 0)
  return { due, paid, balance: Math.max(0, due - paid) }
}

/** Lo pagado de una compra de insumos (en la moneda de la compra) y el saldo. */
export function inputBalance(db: DB, m: InputMove) {
  if (!(m.qty > 0) || !m.unitCost) return { due: 0, paid: 0, balance: 0 }
  const due = m.qty * m.unitCost
  const paid = db.movements.filter((x) => x.link?.kind === 'input' && x.link.id === m.id).reduce((s, x) => {
    if (x.currency === m.currency) return s + x.amount
    const ars = mvARS(x)
    return s + (m.currency === 'ARS' ? ars : ars / (x.fxRate || 1))
  }, 0)
  return { due, paid, balance: due - paid > 1 ? due - paid : 0 }
}

/** Costos de labores e insumos por lote, por rubro (para sumar al costo de cada lote). */
export function fieldworkCostsByLot(db: DB) {
  const out = new Map<ID, Map<string, number>>()
  const add = (lotId: ID, cat: string, v: number) => {
    if (!v) return
    const m = out.get(lotId) ?? new Map<string, number>()
    m.set(cat, (m.get(cat) ?? 0) + v)
    out.set(lotId, m)
  }
  const kind = new Map(db.inputs.map((i) => [i.id, i.kind]))
  for (const m of db.inputMoves) if (m.qty < 0 && m.lotId) add(m.lotId, INPUT_CATEGORY[kind.get(m.inputId) ?? 'Otro'], consumptionARS(db, m))
  for (const t of db.fieldTasks) if (t.mode === 'contratista') add(t.lotId, CONTRACTOR_CATEGORY, taskCost(db, t).contractor)
  return out
}

export class StockError extends Error {}

/**
 * Guarda una labor con los insumos que usó: reemplaza los consumos anteriores de esa labor
 * y valida que alcance el stock. Lanza StockError con un mensaje para el usuario.
 */
export function saveTask(d: DB, task: FieldTask, uses: { inputId: ID; qty: number }[]) {
  const prev = d.inputMoves.filter((m) => m.taskId === task.id)
  const merged = new Map<ID, number>()
  for (const u of uses) if (u.qty > 0) merged.set(u.inputId, (merged.get(u.inputId) ?? 0) + u.qty)
  for (const [inputId, qty] of merged) {
    const input = d.inputs.find((i) => i.id === inputId)
    const own = -prev.filter((m) => m.inputId === inputId).reduce((s, m) => s + m.qty, 0)
    const available = inputStock(d, inputId) + own
    if (qty > available + 0.0005) {
      const u = INPUT_UNIT_SHORT[input?.unit ?? 'kg']
      throw new StockError(`No alcanza el stock de ${input?.name ?? 'un insumo'}: hay ${fmt(available)} ${u} y la labor usa ${fmt(qty)} ${u}. Registrá primero la compra.`)
    }
  }
  const i = d.fieldTasks.findIndex((t) => t.id === task.id)
  const before = i >= 0 ? d.fieldTasks[i] : undefined
  if (i >= 0) d.fieldTasks[i] = task
  else d.fieldTasks.push(task)
  // Los pagos ya hechos siguen al contratista: si cambió, pasan al nuevo; si la labor dejó de ser
  // de un contratista, quedan a cuenta del anterior.
  if (before?.mode === 'contratista') {
    if (task.mode !== 'contratista') releaseLinks(d, 'task', task.id, before.contractorId)
    else if (task.contractorId !== before.contractorId) {
      for (const m of d.movements) if (m.link?.kind === 'task' && m.link.id === task.id) m.partyId = task.contractorId
    }
  }
  d.inputMoves = d.inputMoves.filter((m) => m.taskId !== task.id)
  for (const [inputId, qty] of merged) {
    d.inputMoves.push({ id: uid('ic-'), inputId, date: task.date, qty: -qty, currency: 'ARS', taskId: task.id, lotId: task.lotId, notes: '' })
  }
}
const fmt = (n: number) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 }).format(n)

/** Elimina una labor y devuelve los insumos al stock. Los pagos al contratista quedan como anticipo (o sueltos). */
export function removeTask(d: DB, taskId: ID) {
  const t = d.fieldTasks.find((x) => x.id === taskId)
  d.fieldTasks = d.fieldTasks.filter((x) => x.id !== taskId)
  d.inputMoves = d.inputMoves.filter((m) => m.taskId !== taskId)
  releaseLinks(d, 'task', taskId, t?.contractorId)
}

/** Stock de mercadería en ubicaciones de campo (pilas, big bags) por producto. */
export function fieldStock(db: DB) {
  const levels = stockLevels(db)
  return db.locations.filter((l) => l.kind === 'Campo').map((loc) => {
    const items = db.products.map((p) => ({ product: p, kg: levels.get(`${p.id}|${loc.id}`) ?? 0 })).filter((x) => x.kg > 0.5)
    // Calidad: la de la última cosecha que entró a esa ubicación por producto.
    const quality = new Map<ID, string>()
    for (const h of [...db.harvests].sort((a, b) => a.date.localeCompare(b.date))) if (h.locationId === loc.id && h.quality) quality.set(h.productId, h.quality)
    const lastIn = db.harvests.filter((h) => h.locationId === loc.id).reduce((m, h) => (h.date > m ? h.date : m), '')
    return { loc, items: items.map((x) => ({ ...x, label: productLabel(x.product), quality: quality.get(x.product.id) })), kg: items.reduce((s, x) => s + x.kg, 0), lastIn }
  })
}

/** Traslado de mercadería entre ubicaciones (p. ej. de la pila del campo al galpón): dos ajustes enlazados. */
export function transferStock(d: DB, x: { productId: ID; from: ID; to: ID; kg: number; date: string; note?: string }) {
  const available = stockLevels(d).get(`${x.productId}|${x.from}`) ?? 0
  if (!(x.kg > 0)) throw new StockError('Poné cuántos kilos se trasladan.')
  if (x.from === x.to) throw new StockError('El origen y el destino son el mismo lugar.')
  if (x.kg > available + 0.5) throw new StockError(`En el origen hay ${fmt(Math.max(0, available))} kg de ese producto.`)
  const transferId = uid('tf-')
  const from = d.locations.find((l) => l.id === x.from)?.name ?? ''
  const to = d.locations.find((l) => l.id === x.to)?.name ?? ''
  d.adjustments.push({ id: uid('aj-'), date: x.date, productId: x.productId, locationId: x.from, kg: -x.kg, reason: `Traslado a ${to}${x.note ? ` · ${x.note}` : ''}`, kind: 'traslado', transferId })
  d.adjustments.push({ id: uid('aj-'), date: x.date, productId: x.productId, locationId: x.to, kg: x.kg, reason: `Traslado desde ${from}${x.note ? ` · ${x.note}` : ''}`, kind: 'traslado', transferId })
}

/** Avisos de producción: insumos por debajo del mínimo y contratistas con saldo. */
export function fieldworkAlerts(db: DB, today: string): Alert[] {
  const out: Alert[] = []
  const rows = inputRows(db)
  const low = rows.filter((r) => r.low)
  if (low.length) {
    const names = low.map((r) => db.inputs.find((i) => i.id === r.id)?.name).filter(Boolean).slice(0, 3).join(', ')
    out.push({ id: 'inputs-low', severity: 'warning', kind: 'stock', title: `${low.length} insumo${low.length > 1 ? 's' : ''} por debajo del mínimo`, detail: names, to: '/produccion/insumos' })
  }
  const unpaid = db.fieldTasks.map((t) => ({ t, ...contractorBalance(db, t) })).filter((x) => x.balance > 0.5 && x.t.date <= today)
  if (unpaid.length) {
    const amount = unpaid.reduce((s, x) => s + arsOf(x.balance, x.t.currency, x.t.fxRate), 0)
    out.push({ id: 'contractors', severity: 'info', kind: 'pago', title: `${unpaid.length} labor${unpaid.length > 1 ? 'es' : ''} de contratista sin pagar`, detail: 'Pagá desde Labores', amount, to: '/produccion/labores' })
  }
  return out
}

/**
 * Por qué no se puede eliminar una cosecha (o undefined si se puede): si esos kilos ya salieron del depósito
 * (se vendieron, se movieron o se empacaron), borrarla dejaría el stock en negativo.
 */
export function harvestRemovalProblem(db: DB, id: ID): string | undefined {
  const h = db.harvests.find((x) => x.id === id)
  if (!h) return 'La cosecha ya no existe.'
  const left = stockAt(stockLevels(db), h.productId, h.locationId)
  if (left - h.kg < -0.5) {
    const loc = db.locations.find((l) => l.id === h.locationId)?.name ?? 'el depósito'
    return `En ${loc} quedan ${Math.max(0, Math.round(left)).toLocaleString('es-AR')} kg de ${productLabel(db.products.find((p) => p.id === h.productId))} y la cosecha es de ${Math.round(h.kg).toLocaleString('es-AR')} kg: parte ya se vendió, se movió o se empacó. Si los kilos estaban mal, corregí el stock con un ajuste.`
  }
}

/**
 * Ajustes de stock que se eliminan juntos (un traslado son dos) o por qué no se puede:
 * los de un empaque o un arrendamiento se borran desde ahí, y no se puede dejar el stock en negativo.
 */
export function adjustmentRemoval(db: DB, id: ID): { ids: ID[]; problem?: undefined } | { ids?: undefined; problem: string } {
  const a = db.adjustments.find((x) => x.id === id)
  if (!a) return { problem: 'El ajuste ya no existe.' }
  if (a.ref) return { problem: a.ref.kind === 'pack' ? 'Es parte de una partida de empaque: eliminá la partida desde Empaque.' : 'Es una entrega de un arrendamiento: corregila desde Arrendamientos.' }
  const ids = a.transferId ? db.adjustments.filter((x) => x.transferId === a.transferId).map((x) => x.id) : [a.id]
  const after = stockLevels({ ...db, adjustments: db.adjustments.filter((x) => !ids.includes(x.id)) })
  for (const x of db.adjustments.filter((y) => ids.includes(y.id) && y.kg > 0)) {
    const left = stockAt(after, x.productId, x.locationId)
    if (left < -0.5) {
      const loc = db.locations.find((l) => l.id === x.locationId)?.name ?? 'el depósito'
      return { problem: `Esos kilos ya salieron de ${loc}: sin este ajuste el stock quedaría en ${Math.round(left).toLocaleString('es-AR')} kg.` }
    }
  }
  return { ids }
}

/**
 * Trabajos de cuadrilla a destajo creados con una cosecha: los que no tienen pagos ni liquidación se eliminan
 * con ella; los ya pagados o liquidados quedan (son plata que salió).
 */
export function harvestJobs(db: DB, id: ID) {
  const jobs = db.crewJobs.filter((j) => j.harvestId === id)
  const settled = new Set(db.settlements.flatMap((s) => s.jobs.map((x) => x.jobId)))
  const paid = (jid: ID) => settled.has(jid) || db.movements.some((m) => m.link?.kind === 'crewJob' && m.link.id === jid)
  return { remove: jobs.filter((j) => !paid(j.id)), keep: jobs.filter((j) => paid(j.id)) }
}

/** Elimina una cosecha y sus trabajos a destajo sin pagar. */
export function removeHarvest(d: DB, id: ID) {
  const { remove } = harvestJobs(d, id)
  const drop = new Set(remove.map((j) => j.id))
  d.harvests = d.harvests.filter((h) => h.id !== id)
  if (drop.size) d.crewJobs = d.crewJobs.filter((j) => !drop.has(j.id))
}
