/**
 * Ganadería básica (cálculos puros). El rodeo no se guarda: las existencias por campo y categoría salen
 * de sumar los movimientos (existencia inicial, nacimientos, compras, ventas, muertes, traslados y
 * cambios de categoría). Nunca se permite que una categoría quede con cabezas negativas en ningún día.
 */
import { CATTLE_CATEGORIES, type Currency, type DB, type HerdMove, type HerdMoveKind, type ID } from '@/data/types'
import { nextNo, type Alert } from '@/data/selectors'
import { convert, formatMoney, validateRate } from '@/lib/currency'
import { addDays, date, diffDays, plural } from '@/lib/format'
import { uid } from '@/lib/utils'
import { releaseLinks } from '@/lib/onaccount'

export class HerdError extends Error {}

const IN: HerdMoveKind[] = ['Existencia inicial', 'Nacimiento', 'Compra']
const OUT: HerdMoveKind[] = ['Venta', 'Muerte']
/** Mismo día: primero lo que entra, después lo que se mueve, al final lo que sale. */
const rank = (k: HerdMoveKind) => (IN.includes(k) ? 0 : OUT.includes(k) ? 2 : 1)
const byDate = (a: HerdMove, b: HerdMove) => a.date.localeCompare(b.date) || rank(a.kind) - rank(b.kind) || a.createdAt.localeCompare(b.createdAt)
const key = (fieldId: ID, category: string) => `${fieldId}|${category}`
const lower = (c: string) => c.charAt(0).toLowerCase() + c.slice(1)
/** "1 vaca", "12 vacas", "1 toro". */
export function headsLabel(n: number, category: string) {
  if (n !== 1) return `${n.toLocaleString('es-AR')} ${lower(category)}`
  const one: Record<string, string> = { Vacas: 'vaca', Vaquillonas: 'vaquillona', Terneros: 'ternero', Terneras: 'ternera', Novillitos: 'novillito', Novillos: 'novillo', Toros: 'toro', 'Vacas de descarte': 'vaca de descarte' }
  return `1 ${one[category] ?? lower(category)}`
}

/** Aplica un movimiento a las existencias (suma o resta por campo y categoría). */
function apply(stock: Map<string, number>, m: HerdMove) {
  const add = (k: string, n: number) => stock.set(k, (stock.get(k) ?? 0) + n)
  if (IN.includes(m.kind)) add(key(m.fieldId, m.category), m.heads)
  else if (OUT.includes(m.kind)) add(key(m.fieldId, m.category), -m.heads)
  else if (m.kind === 'Traslado' && m.toFieldId) { add(key(m.fieldId, m.category), -m.heads); add(key(m.toFieldId, m.category), m.heads) }
  else if (m.kind === 'Cambio de categoría' && m.toCategory) { add(key(m.fieldId, m.category), -m.heads); add(key(m.fieldId, m.toCategory), m.heads) }
}

/** Existencias por campo y categoría hasta una fecha (incluida). Clave "campo|categoría". */
export function herdStock(db: Pick<DB, 'herdMoves'>, upTo?: string, excludeId?: ID) {
  const stock = new Map<string, number>()
  for (const m of [...db.herdMoves].sort(byDate)) {
    if ((upTo && m.date > upTo) || m.id === excludeId) continue
    apply(stock, m)
  }
  return stock
}
export const headsAt = (stock: Map<string, number>, fieldId: ID, category: string) => stock.get(key(fieldId, category)) ?? 0

/** Totales del rodeo: por campo, por categoría y en total. */
export function herdTotals(db: Pick<DB, 'herdMoves'>, upTo?: string) {
  const stock = herdStock(db, upTo)
  const byField = new Map<ID, number>()
  const byCategory = new Map<string, number>()
  const grid = new Map<ID, Map<string, number>>()
  let total = 0
  for (const [k, n] of stock) {
    if (n <= 0) continue
    const [f, c] = k.split('|')
    byField.set(f, (byField.get(f) ?? 0) + n)
    byCategory.set(c, (byCategory.get(c) ?? 0) + n)
    if (!grid.has(f)) grid.set(f, new Map())
    grid.get(f)!.set(c, n)
    total += n
  }
  return { total, byField, byCategory, grid }
}

/** Primer día en que alguna categoría queda negativa (para validar). */
function firstNegative(moves: HerdMove[]) {
  const stock = new Map<string, number>()
  for (const m of [...moves].sort(byDate)) {
    apply(stock, m)
    for (const [k, n] of stock) if (n < 0) return { m, k, n }
  }
  return undefined
}

/** Importe de una compra o venta en su moneda: venta = bruto − comisión; compra = bruto + comisión. */
export function herdGross(m: Pick<HerdMove, 'kg' | 'pricePerKg'>) { return (m.kg ?? 0) * (m.pricePerKg ?? 0) }
export function herdTotal(m: Pick<HerdMove, 'kind' | 'kg' | 'pricePerKg' | 'commissionPct' | 'currency'>) {
  const g = herdGross(m)
  const c = (g * (m.commissionPct ?? 0)) / 100
  const t = m.kind === 'Venta' ? g - c : g + c
  return m.currency === 'USD' ? Math.round(t * 100) / 100 : Math.round(t)
}
export const herdTotalARS = (m: HerdMove) => (m.currency === 'USD' ? herdTotal(m) * (m.fxRate || 0) : herdTotal(m))
/** Cobrado (venta) o pagado (compra), en la moneda de la operación. */
export function herdSettled(db: DB, m: HerdMove) {
  const type = m.kind === 'Venta' ? 'ingreso' : 'egreso'
  let t = 0
  for (const x of db.movements) {
    if (x.link?.kind !== 'herd' || x.link.id !== m.id || x.type !== type) continue
    const cur: Currency = m.currency ?? 'ARS'
    const rate = x.fxRate || m.fxRate || 0
    t += x.currency === cur ? x.amount : rate ? convert(x.amount, x.currency, cur, rate) : 0
  }
  return t
}
export const herdBalance = (db: DB, m: HerdMove) => (m.kind === 'Venta' || m.kind === 'Compra' ? Math.max(0, herdTotal(m) - herdSettled(db, m)) : 0)

export interface HerdInput {
  id?: ID
  date: string
  kind: HerdMoveKind
  fieldId: ID
  category: string
  heads: number
  toFieldId?: ID
  toCategory?: string
  partyId?: ID
  kg?: number
  pricePerKg?: number
  currency?: Currency
  fxRate?: number
  commissionPct?: number
  channel?: string
  dueDate?: string
  dte?: string
  cause?: string
  notes: string
}

/** Valida y guarda un movimiento de hacienda. Lanza HerdError con un mensaje para el usuario. */
export function saveHerdMove(d: DB, x: HerdInput): HerdMove {
  const ex = x.id ? d.herdMoves.find((m) => m.id === x.id) : undefined
  if (x.id && !ex) throw new HerdError('El movimiento ya no existe.')
  if (!x.date) throw new HerdError('Poné la fecha.')
  const field = d.fields.find((f) => f.id === x.fieldId)
  if (!field) throw new HerdError('Elegí el campo.')
  if (!x.category || !CATTLE_CATEGORIES.some((c) => c.value === x.category)) throw new HerdError('Elegí la categoría.')
  if (!Number.isInteger(x.heads) || x.heads < 1) throw new HerdError('La cantidad de cabezas tiene que ser un número entero mayor a cero.')
  if (x.kind === 'Traslado') {
    if (!x.toFieldId) throw new HerdError('Elegí a qué campo van.')
    if (x.toFieldId === x.fieldId) throw new HerdError('El campo de destino tiene que ser otro.')
    if (!d.fields.some((f) => f.id === x.toFieldId)) throw new HerdError('El campo de destino ya no existe.')
  }
  if (x.kind === 'Cambio de categoría') {
    if (!x.toCategory || !CATTLE_CATEGORIES.some((c) => c.value === x.toCategory)) throw new HerdError('Elegí la categoría nueva.')
    if (x.toCategory === x.category) throw new HerdError('La categoría nueva tiene que ser otra.')
  }
  const trade = x.kind === 'Compra' || x.kind === 'Venta'
  if (trade) {
    if (!(x.kg && x.kg > 0)) throw new HerdError('Poné los kilos (peso vivo total).')
    if (x.kg / x.heads < 30 || x.kg / x.heads > 1_500) throw new HerdError(`${Math.round(x.kg / x.heads)} kg por cabeza no parece correcto: revisá si cargaste el peso total.`)
    if (!(x.pricePerKg && x.pricePerKg > 0)) throw new HerdError('Poné el precio por kilo.')
    if (x.currency === 'USD') { const e = validateRate(x.fxRate); if (e) throw new HerdError(e) }
    const c = x.commissionPct ?? 0
    if (c < 0 || c > 20) throw new HerdError('La comisión tiene que estar entre 0 y 20 %.')
    if (x.partyId && !(x.kind === 'Venta' ? d.clients : d.suppliers).some((p) => p.id === x.partyId)) throw new HerdError(`El ${x.kind === 'Venta' ? 'cliente' : 'proveedor'} elegido ya no existe.`)
  }
  const data: Omit<HerdMove, 'id' | 'number' | 'createdAt'> = {
    date: x.date, kind: x.kind, fieldId: x.fieldId, category: x.category, heads: x.heads,
    toFieldId: x.kind === 'Traslado' ? x.toFieldId : undefined, toCategory: x.kind === 'Cambio de categoría' ? x.toCategory : undefined,
    partyId: trade ? x.partyId || undefined : undefined, kg: trade ? x.kg : undefined, pricePerKg: trade ? x.pricePerKg : undefined,
    currency: trade ? x.currency ?? 'ARS' : undefined, fxRate: trade && x.currency === 'USD' ? x.fxRate : undefined,
    commissionPct: trade && x.commissionPct ? x.commissionPct : undefined, channel: trade ? x.channel || undefined : undefined,
    dueDate: trade ? x.dueDate || x.date : undefined, dte: x.dte?.trim() || undefined, cause: x.kind === 'Muerte' ? x.cause || 'Desconocida' : undefined, notes: x.notes.trim(),
  }
  // Nunca hay cabezas negativas: se simula el rodeo completo con el movimiento nuevo o editado.
  const probe: HerdMove = { ...(ex ?? { id: '_new', number: '', createdAt: '9999' }), ...data }
  const moves = [...d.herdMoves.filter((m) => m.id !== ex?.id), probe]
  const neg = firstNegative(moves)
  if (neg) {
    const [f, c] = neg.k.split('|')
    const fname = d.fields.find((y) => y.id === f)?.name ?? 'el campo'
    const had = headsAt(herdStock({ herdMoves: moves.filter((m) => m !== neg.m) }, neg.m.date), f, c)
    throw new HerdError(neg.m === probe
      ? `En ${fname} hay ${headsLabel(Math.max(0, had), c)} al ${date(x.date)}: no alcanza para ${headsLabel(x.heads, c)}.`
      : `Con este cambio, el ${date(neg.m.date)} (${neg.m.number} · ${neg.m.kind.toLowerCase()}) faltarían ${lower(c)} en ${fname}.`)
  }
  if (ex) {
    // Los cobros o pagos ya hechos siguen a la operación: si cambia la persona, pasan a la nueva; si deja de
    // ser una compra o venta (o cambia de una a otra), quedan a cuenta de quien era.
    if (ex.kind === 'Venta' || ex.kind === 'Compra') {
      if (data.kind !== ex.kind) releaseLinks(d, 'herd', ex.id, ex.partyId)
      else if (data.partyId !== ex.partyId) for (const m of d.movements) if (m.link?.kind === 'herd' && m.link.id === ex.id) m.partyId = data.partyId
    }
    Object.assign(ex, data)
    return ex
  }
  const m: HerdMove = { id: uid('hm-'), number: nextNo(d.herdMoves, 'H-', 4), createdAt: new Date().toISOString(), ...data }
  d.herdMoves.push(m)
  return m
}

/**
 * Borra un movimiento si el rodeo no queda negativo después. Sus cobros o pagos quedan a cuenta del cliente o
 * proveedor (para imputarlos a otra operación); si no tenía, quedan como movimientos sueltos.
 */
export function removeHerdMove(d: DB, id: ID) {
  const m = d.herdMoves.find((x) => x.id === id)
  if (!m) return
  const neg = firstNegative(d.herdMoves.filter((x) => x.id !== id))
  if (neg) throw new HerdError(`No se puede borrar: el ${date(neg.m.date)} (${neg.m.number}) salen cabezas que dependen de este movimiento.`)
  d.herdMoves = d.herdMoves.filter((x) => x.id !== id)
  releaseLinks(d, 'herd', id, m.partyId)
}

/** Indicadores de un período: nacimientos, muertes y mortandad, compras, ventas con kilos y precio promedio. */
export function herdStats(db: DB, from: string, to: string) {
  const ms = db.herdMoves.filter((m) => m.date >= from && m.date <= to)
  const sum = (k: HerdMoveKind) => ms.filter((m) => m.kind === k).reduce((t, m) => t + m.heads, 0)
  const sales = ms.filter((m) => m.kind === 'Venta')
  const salesKg = sales.reduce((t, m) => t + (m.kg ?? 0), 0)
  const salesARS = sales.reduce((t, m) => t + herdTotalARS(m), 0)
  const grossARS = sales.reduce((t, m) => t + (m.currency === 'USD' ? herdGross(m) * (m.fxRate || 0) : herdGross(m)), 0)
  const start = herdTotals(db, addDays(from, -1)).total
  const deaths = sum('Muerte')
  const exposed = start + sum('Nacimiento') + sum('Compra') + sum('Existencia inicial')
  return {
    births: sum('Nacimiento'), deaths, bought: sum('Compra'), sold: sum('Venta'),
    mortality: exposed ? deaths / exposed : 0,
    salesKg, salesARS, perKg: salesKg ? grossARS / salesKg : 0, perHead: sum('Venta') ? salesKg / sum('Venta') : 0,
  }
}

/** Existencias totales a fin de cada mes (para ver cómo evoluciona el rodeo). */
export function herdSeries(db: DB, months: number, today: string) {
  const out: { month: string; total: number }[] = []
  const t = new Date(`${today}T12:00:00`)
  for (let i = months - 1; i >= 0; i--) {
    const end = new Date(t.getFullYear(), t.getMonth() - i + 1, 0)
    const iso = i === 0 ? today : `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`
    out.push({ month: iso.slice(0, 7), total: herdTotals(db, iso).total })
  }
  return out
}

/** Avisos: ventas de hacienda vencidas sin cobrar y compras vencidas sin pagar. */
export function herdAlerts(db: DB, today: string): Alert[] {
  const out: Alert[] = []
  for (const kind of ['Venta', 'Compra'] as const) {
    const due = db.herdMoves.filter((m) => m.kind === kind && (m.dueDate ?? m.date) < today && herdBalance(db, m) > 0.5)
    if (!due.length) continue
    const ars = due.reduce((t, m) => t + (m.currency === 'USD' ? herdBalance(db, m) * (m.fxRate || 0) : herdBalance(db, m)), 0)
    const oldest = due.reduce((a, m) => ((m.dueDate ?? m.date) < a ? m.dueDate ?? m.date : a), today)
    out.push({ id: `herd-${kind}`, severity: 'warning', kind: kind === 'Venta' ? 'cobro' : 'pago', amount: Math.round(ars), to: '/produccion/ganaderia',
      title: kind === 'Venta' ? `Hacienda vendida sin cobrar: ${formatMoney(ars, 'ARS')}` : `Hacienda comprada sin pagar: ${formatMoney(ars, 'ARS')}`,
      detail: `${due.length} ${due.length > 1 ? 'operaciones' : 'operación'}, vencida${due.length > 1 ? 's' : ''} hace ${plural(diffDays(today, oldest), 'día', 'días')}.` })
  }
  return out
}
