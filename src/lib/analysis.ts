/**
 * Finanzas y análisis (cálculos puros).
 * - Costo por lote, cultivo y campaña: directos + arrendamiento + canon de riego + indirectos prorrateados por hectárea.
 * - Margen bruto en pesos y en dólares (cada costo se pasa a dólares con el tipo de cambio de su fecha).
 * - Punto de equilibrio: rinde necesario a un precio y precio necesario a un rinde.
 * - Simuladores: vender ahora y guardar para vender más adelante (con la estacionalidad de los precios).
 * - Flujo de caja proyectado: cobros y pagos que vienen, mes a mes.
 */
import type { Campaign, Currency, DB, ID, Lot } from '@/data/types'
import { lotStats, type LotStats } from '@/data/production'
import { buildIndex, crewJobBalance, crewJobTotal, isInternal, latestRate, mvARS, opRate, productLabel, purchaseBalance, saleBalance, saleTotal, settlementBalance, settlementSalaryPart, accountBalance, arsOf, type Index } from '@/data/selectors'
import { consumptionARS, CONTRACTOR_CATEGORY, INPUT_CATEGORY, taskCost } from '@/lib/fieldwork'
import { inCurrency } from '@/lib/land'
import { herdBalance } from '@/lib/herd'
import { freightDue } from '@/lib/logistics'
import { matches, perKg, priceRefs, rateFinder, seasonality, sortMarkets } from '@/lib/prices'
import { addDays, diffDays } from '@/lib/format'

export interface Money { ars: number; usd: number }
const zero = (): Money => ({ ars: 0, usd: 0 })
const addTo = (a: Money, b: Money) => { a.ars += b.ars; a.usd += b.usd }

/** Pasa pesos de una fecha a dólares (con el tipo de cambio vigente ese día, o el más viejo si es anterior). */
export function usdConverter(db: DB) {
  const find = rateFinder(db)
  const first = [...db.fxRates].sort((a, b) => a.date.localeCompare(b.date))[0]?.rate
  return (ars: number, date: string) => { const r = find(date) ?? first; return r ? ars / r : 0 }
}

// ───────────────────────── Campañas ─────────────────────────
/** Cada campaña "dura" desde su inicio hasta que empieza la siguiente (los gastos del invierno van a la campaña que se está vendiendo). */
export function campaignOfDate(db: DB, day: string): Campaign | undefined {
  const sorted = [...db.campaigns].sort((a, b) => a.startDate.localeCompare(b.startDate))
  let cur: Campaign | undefined
  for (const c of sorted) if (c.startDate <= day) cur = c
  return cur
}
export const adminShare = (db: DB) => Math.min(100, Math.max(0, db.settings.costing?.adminShare ?? 50)) / 100

// ───────────────────────── Costos ─────────────────────────
export type CostGroup = 'Directos' | 'Arrendamiento' | 'Canon de riego' | 'Indirectos'
export const COST_GROUPS: CostGroup[] = ['Directos', 'Arrendamiento', 'Canon de riego', 'Indirectos']
export interface CostItem { lotId: ID; group: CostGroup; category: string; date: string; ars: number }

/** Reparte un importe entre lotes en proporción a las hectáreas. */
function spread(lots: Lot[], ars: number, f: (lot: Lot, part: number) => void) {
  const ha = lots.reduce((s, l) => s + l.hectares, 0)
  if (!ha) return
  for (const l of lots) f(l, (ars * l.hectares) / ha)
}

/** Precio esperado por kilo (neto de gastos de venta) para un producto en una campaña, en pesos y dólares. */
export interface PriceInfo extends Money { source: 'ventas' | 'mercado' | 'promedio'; detail: string }
export function expectedPrice(db: DB, productId: ID, campaignId: ID | undefined, today: string): PriceInfo | undefined {
  const usdOf = usdConverter(db)
  const camp = db.campaigns.find((c) => c.id === campaignId)
  // 1) Lo que se vendió de esa cosecha: desde la primera cosecha de la campaña hasta la primera de la siguiente.
  if (camp) {
    const firstHarvest = (cid: ID) => db.harvests.filter((h) => db.lots.find((l) => l.id === h.lotId && l.campaignId === cid && l.productId === productId)).map((h) => h.date).sort()[0]
    const from = firstHarvest(camp.id)
    const next = db.campaigns.filter((c) => c.startDate > camp.startDate).sort((a, b) => a.startDate.localeCompare(b.startDate))[0]
    const to = (next && firstHarvest(next.id)) || today
    if (from) {
      let kg = 0, ars = 0, usd = 0
      for (const s of db.sales) {
        if (s.status === 'Anulada' || s.productId !== productId || s.activity !== 'Producción propia' || s.date < from || s.date >= to) continue
        const net = saleTotal(s) - (s.expenses || 0) * opRate(s)
        kg += s.kg; ars += net; usd += usdOf(net, s.date)
      }
      if (kg > 0) return { ars: ars / kg, usd: usd / kg, source: 'ventas', detail: `${Math.round(kg / 1000).toLocaleString('es-AR')} t vendidas de esta cosecha` }
    }
  }
  // 2) Precio de mercado: promedio de los últimos 12 meses, en dólares, pasado a pesos de hoy.
  const refs = priceRefs(db)
  const rate = rateFinder(db)
  const markets = [refs.local, ...new Set(db.marketPrices.filter((p) => p.productId === productId).map((p) => p.market))]
  for (const market of markets) {
    const list = db.marketPrices.filter((p) => matches(p, { productId, market }) && p.date > addDays(today, -365) && p.date <= today)
    const vals = list.map((p) => perKg(p, 'USD', rate)).filter((v): v is number => v !== undefined)
    if (!vals.length) continue
    const usd = vals.reduce((a, b) => a + b, 0) / vals.length
    return { usd, ars: usd * (latestRate(db, today) || 0), source: 'mercado', detail: `${market} · promedio de 12 meses` }
  }
  // 3) Promedio de todas las ventas propias de ese producto.
  let kg = 0, ars = 0, usd = 0
  for (const s of db.sales) {
    if (s.status === 'Anulada' || s.productId !== productId || s.activity !== 'Producción propia') continue
    const net = saleTotal(s) - (s.expenses || 0) * opRate(s)
    kg += s.kg; ars += net; usd += usdOf(net, s.date)
  }
  return kg ? { ars: ars / kg, usd: usd / kg, source: 'promedio', detail: 'promedio de todas las ventas' } : undefined
}

/** Todos los costos imputados a cada lote, con su fecha (para pasarlos a dólares). */
export function costItems(db: DB, today: string): CostItem[] {
  const out: CostItem[] = []
  const lotById = new Map(db.lots.map((l) => [l.id, l]))
  const push = (lotId: ID, group: CostGroup, category: string, date: string, ars: number) => { if (ars) out.push({ lotId, group, category, date, ars }) }
  const catName = new Map(db.categories.map((c) => [c.id, c.name]))
  const lotsOf = (campaignId: ID) => db.lots.filter((l) => l.campaignId === campaignId && l.hectares > 0)
  // Directos
  const skip = new Set(['crewJob', 'settlement', 'advance', 'lease', 'canon', 'sale', 'purchase', 'onAccount', 'load', 'herd', 'input', 'task'])
  for (const m of db.movements) {
    if (m.type !== 'egreso' || !m.lotId || !lotById.has(m.lotId) || isInternal(m) || (m.link && skip.has(m.link.kind))) continue
    push(m.lotId, 'Directos', catName.get(m.categoryId) ?? 'Otros', m.date, mvARS(m))
  }
  for (const j of db.crewJobs) if (j.lotId && lotById.has(j.lotId)) push(j.lotId, 'Directos', 'Mano de obra y cuadrillas', j.date, crewJobTotal(j))
  const kind = new Map(db.inputs.map((i) => [i.id, i.kind]))
  for (const m of db.inputMoves) if (m.qty < 0 && m.lotId && lotById.has(m.lotId)) push(m.lotId, 'Directos', INPUT_CATEGORY[kind.get(m.inputId) ?? 'Otro'], m.date, consumptionARS(db, m))
  for (const t of db.fieldTasks) if (t.mode === 'contratista' && lotById.has(t.lotId)) push(t.lotId, 'Directos', CONTRACTOR_CATEGORY, t.date, taskCost(db, t).contractor)
  for (const s of db.settlements) {
    const v = settlementSalaryPart(s)
    if (!v) continue
    if (s.lotId && lotById.has(s.lotId)) push(s.lotId, 'Directos', 'Sueldos y cargas sociales', s.date, v)
    else if (s.campaignId) spread(lotsOf(s.campaignId), v, (l, part) => push(l.id, 'Directos', 'Sueldos y cargas sociales', s.date, part))
  }
  // Arrendamientos que tomamos: lo pactado en el contrato, repartido entre los lotes sembrados en esa tierra.
  const usdNow = latestRate(db, today)
  for (const lease of db.leases) {
    if (lease.direction !== 'tomado') continue
    const own = lotsOf(lease.campaignId).filter((l) => l.plotId && lease.plotIds.includes(l.plotId))
    const lots = own.length ? own : lotsOf(lease.campaignId)
    if (lease.priceType === 'fijo') {
      for (const i of lease.installments) {
        const ars = lease.currency === 'USD' ? i.amount * (rateFinder(db)(i.dueDate) ?? usdNow) : i.amount
        spread(lots, ars, (l, part) => push(l.id, 'Arrendamiento', 'Arrendamiento', i.dueDate, part))
      }
    } else if (lease.kindProductId) {
      const price = expectedPrice(db, lease.kindProductId, lease.campaignId, today)?.ars ?? 0
      if (lease.priceType === 'especie') {
        for (const i of lease.installments) spread(lots, i.amount * (lease.kindUnitKg || 1) * price, (l, part) => push(l.id, 'Arrendamiento', 'Arrendamiento en especie', i.dueDate, part))
      } else {
        for (const l of lots) {
          const kgL = lotKg(db, l).kg
          push(l.id, 'Arrendamiento', 'Arrendamiento a porcentaje', lease.endDate || today, (kgL * (lease.percent ?? 0) / 100) * price)
        }
      }
    }
  }
  // Canon de riego: cada cuota va a la campaña de su vencimiento, repartida entre los lotes de ese campo (o de toda la campaña).
  const rights = new Map(db.waterRights.map((w) => [w.id, w]))
  for (const c of db.canonInstallments) {
    const camp = campaignOfDate(db, c.dueDate)
    const w = rights.get(c.waterRightId)
    if (!camp || !w) continue
    const all = lotsOf(camp.id)
    const inField = all.filter((l) => l.fieldId === w.fieldId)
    const ars = c.currency === 'USD' ? c.amount * (rateFinder(db)(c.dueDate) ?? usdNow) : c.amount
    spread(inField.length ? inField : all, ars, (l, part) => push(l.id, 'Canon de riego', 'Canon de riego', c.dueDate, part))
  }
  // Indirectos: gastos de producción sin lote (todo) y de administración (la parte configurada), por hectárea en su campaña.
  const share = adminShare(db)
  for (const m of db.movements) {
    if (m.type !== 'egreso' || m.lotId || m.link || isInternal(m) || m.date > today) continue
    const k = m.activity === 'Producción propia' ? 1 : m.activity === 'Administración' ? share : 0
    if (!k) continue
    const camp = campaignOfDate(db, m.date)
    if (camp) spread(lotsOf(camp.id), mvARS(m) * k, (l, part) => push(l.id, 'Indirectos', catName.get(m.categoryId) ?? 'Otros', m.date, part))
  }
  for (const s of db.settlements) {
    if (s.lotId || s.campaignId || s.date > today) continue
    const v = settlementSalaryPart(s) * share
    const camp = campaignOfDate(db, s.date)
    if (v && camp) spread(lotsOf(camp.id), v, (l, part) => push(l.id, 'Indirectos', 'Sueldos de administración', s.date, part))
  }
  return out
}

/** Kilos del lote: los cosechados o, si todavía no se cosechó, los esperados. */
export function lotKg(db: DB, lot: Lot) {
  const harvested = db.harvests.filter((h) => h.lotId === lot.id).reduce((s, h) => s + h.kg, 0)
  return harvested > 0 ? { kg: harvested, estimated: false } : { kg: lot.hectares * (lot.expectedYieldKgHa || 0), estimated: true }
}

export interface LotResult {
  lot: Lot; field: string; campaign: string; product: string; crop: string
  ha: number
  groups: Record<CostGroup, Money>
  byCategory: Map<string, number>
  cost: Money; costHa: Money; costKg: Money
  kg: number; estimated: boolean; yieldHa: number
  price?: PriceInfo
  revenue?: Money; margin?: Money; marginHa?: Money
  /** Rinde para cubrir los costos al precio esperado (kg/ha) y precio para cubrirlos con el rinde (por kg, en pesos). */
  breakevenYield?: number; breakevenPrice: number
}

/** Resultado de cada lote (de una campaña o de todas). */
export function lotResults(db: DB, today: string, campaignId?: ID): LotResult[] {
  const usdOf = usdConverter(db)
  const items = costItems(db, today)
  const idx = buildIndex(db)
  const byLot = new Map<ID, CostItem[]>()
  for (const it of items) byLot.set(it.lotId, [...(byLot.get(it.lotId) ?? []), it])
  const prices = new Map<string, PriceInfo | undefined>()
  return db.lots.filter((l) => !campaignId || l.campaignId === campaignId).map((lot) => {
    const groups = Object.fromEntries(COST_GROUPS.map((g) => [g, zero()])) as Record<CostGroup, Money>
    const byCategory = new Map<string, number>()
    const cost = zero()
    for (const it of byLot.get(lot.id) ?? []) {
      const m = { ars: it.ars, usd: usdOf(it.ars, it.date) }
      addTo(groups[it.group], m); addTo(cost, m)
      byCategory.set(it.category, (byCategory.get(it.category) ?? 0) + it.ars)
    }
    const { kg, estimated } = lotKg(db, lot)
    const pk = `${lot.productId}|${lot.campaignId}`
    if (!prices.has(pk)) prices.set(pk, expectedPrice(db, lot.productId, lot.campaignId, today))
    const price = prices.get(pk)
    const p = idx.byId.product.get(lot.productId)
    const ha = lot.hectares || 0
    const per = (m: Money, d: number): Money => (d ? { ars: m.ars / d, usd: m.usd / d } : zero())
    const revenue = price ? { ars: kg * price.ars, usd: kg * price.usd } : undefined
    const margin = revenue ? { ars: revenue.ars - cost.ars, usd: revenue.usd - cost.usd } : undefined
    return {
      lot, field: idx.byId.field.get(lot.fieldId)?.name ?? '—', campaign: idx.byId.campaign.get(lot.campaignId)?.name ?? '—', product: productLabel(p), crop: p?.name ?? '—',
      ha, groups, byCategory, cost, costHa: per(cost, ha), costKg: per(cost, kg), kg, estimated, yieldHa: ha ? kg / ha : 0,
      price, revenue, margin, marginHa: margin ? per(margin, ha) : undefined,
      breakevenYield: price && price.ars > 0 && ha ? cost.ars / ha / price.ars : undefined, breakevenPrice: kg ? cost.ars / kg : 0,
    }
  })
}

/**
 * Estadísticas por lote con el costo completo (directos + arrendamiento + canon + indirectos) y el
 * ingreso al precio esperado: los mismos números que Análisis, para Campañas, Campos y la historia del lote.
 */
export function fullLotStats(db: DB, idx: Index, today: string): LotStats[] {
  const full = new Map(lotResults(db, today).map((r) => [r.lot.id, r]))
  return lotStats(db, idx).map((s) => {
    const r = full.get(s.lot.id)
    if (!r) return s
    const cost = r.cost.ars
    const kg = s.harvestedKg || s.expectedKg
    const estRevenue = r.revenue?.ars ?? s.estRevenue
    return { ...s, costByCategory: r.byCategory, cost, costPerHa: s.lot.hectares ? cost / s.lot.hectares : 0, costPerKg: kg ? cost / kg : 0, estRevenue, margin: estRevenue - cost }
  })
}

export interface GroupResult {
  key: string; label: string; lots: LotResult[]; ha: number; kg: number; estimated: boolean
  groups: Record<CostGroup, Money>; cost: Money; costHa: Money; costKg: Money
  revenue?: Money; margin?: Money; marginHa?: Money; priced: boolean
}
/** Suma lotes por cultivo, por campo o por campaña. */
export function groupResults(rows: LotResult[], by: (r: LotResult) => { key: string; label: string }): GroupResult[] {
  const map = new Map<string, GroupResult>()
  for (const r of rows) {
    const k = by(r)
    if (!map.has(k.key)) map.set(k.key, { ...k, lots: [], ha: 0, kg: 0, estimated: false, groups: Object.fromEntries(COST_GROUPS.map((g) => [g, zero()])) as Record<CostGroup, Money>, cost: zero(), costHa: zero(), costKg: zero(), priced: true })
    const g = map.get(k.key)!
    g.lots.push(r); g.ha += r.ha; g.kg += r.kg; g.estimated ||= r.estimated
    for (const c of COST_GROUPS) addTo(g.groups[c], r.groups[c])
    addTo(g.cost, r.cost)
    if (r.revenue) { g.revenue ??= zero(); addTo(g.revenue, r.revenue) } else g.priced = false
  }
  for (const g of map.values()) {
    g.costHa = g.ha ? { ars: g.cost.ars / g.ha, usd: g.cost.usd / g.ha } : zero()
    g.costKg = g.kg ? { ars: g.cost.ars / g.kg, usd: g.cost.usd / g.kg } : zero()
    if (g.revenue && g.priced) { g.margin = { ars: g.revenue.ars - g.cost.ars, usd: g.revenue.usd - g.cost.usd }; g.marginHa = g.ha ? { ars: g.margin.ars / g.ha, usd: g.margin.usd / g.ha } : zero() }
    else { g.revenue = undefined }
  }
  return [...map.values()].sort((a, b) => b.ha - a.ha)
}

// ───────────────────────── Punto de equilibrio ─────────────────────────
/** Rinde (kg/ha) necesario para cubrir el costo por hectárea a un precio por kilo, descontando los gastos de venta por kilo. */
export function breakevenYield(costHa: number, price: number, salesCostKg = 0) {
  const net = price - salesCostKg
  return net > 0 ? costHa / net : Infinity
}
/** Precio por kilo necesario para cubrir el costo por hectárea con un rinde, más los gastos de venta por kilo. */
export function breakevenPrice(costHa: number, yieldHa: number, salesCostKg = 0) {
  return yieldHa > 0 ? costHa / yieldHa + salesCostKg : Infinity
}
/** Margen por hectárea para cada combinación de precio y rinde (tabla de sensibilidad). */
export function marginGrid(costHa: number, salesCostKg: number, prices: number[], yields: number[]) {
  return yields.map((y) => prices.map((p) => y * (p - salesCostKg) - costHa))
}
/** Cinco valores alrededor de uno (−20 %, −10 %, igual, +10 %, +20 %), redondeados. */
export function around(v: number, step = 0.1, round = 1) {
  return [-2, -1, 0, 1, 2].map((i) => Math.round((v * (1 + i * step)) / round) * round)
}

// ───────────────────────── Simuladores ─────────────────────────
/** "Si vendo X a $Y": ingreso, gastos, costo de lo vendido y margen. */
export function sellSim(x: { kg: number; pricePerKg: number; commissionPct: number; freightPerKg: number; costPerKg: number; refPerKg?: number }) {
  const gross = x.kg * x.pricePerKg
  const commission = (gross * x.commissionPct) / 100
  const freight = x.kg * x.freightPerKg
  const net = gross - commission - freight
  const cost = x.kg * x.costPerKg
  const margin = net - cost
  return { gross, commission, freight, net, cost, margin, marginPct: net ? margin / net : 0, netPerKg: x.kg ? net / x.kg : 0, vsRef: x.refPerKg ? x.pricePerKg / x.refPerKg - 1 : undefined }
}

export interface StoreInput {
  kg: number
  /** Precio de hoy en dólares por kilo. */
  usdKgNow: number
  /** Mes actual (1 a 12) e índice de estacionalidad de cada mes (100 = promedio). */
  month: number
  index: (number | null)[]
  /** Merma por mes de guardado (%), costo de guardar por kilo y por mes (US$) y tasa mensual en dólares (costo de oportunidad, %). */
  shrinkPctMonth: number
  storeUsdKgMonth: number
  ratePctMonth: number
}
/** "Si guardo y vendo en tal mes": para cada mes de los próximos 11, lo que se espera cobrar y si conviene contra vender hoy (en dólares). */
export function storeSim(x: StoreInput) {
  const now = x.kg * x.usdKgNow
  const base = x.index[x.month - 1]
  return Array.from({ length: 11 }, (_, i) => {
    const months = i + 1
    const month = ((x.month - 1 + months) % 12) + 1
    const idx = x.index[month - 1]
    if (!base || !idx) return { months, month, usdKg: undefined, kgLeft: 0, revenue: 0, storage: 0, financial: 0, gain: undefined, minUsdKg: undefined }
    const usdKg = x.usdKgNow * (idx / base)
    const kgLeft = Math.max(0, x.kg * (1 - (x.shrinkPctMonth / 100) * months))
    const revenue = kgLeft * usdKg
    const storage = x.kg * x.storeUsdKgMonth * months
    const financial = now * (Math.pow(1 + x.ratePctMonth / 100, months) - 1)
    const gain = revenue - storage - financial - now
    return { months, month, usdKg, kgLeft, revenue, storage, financial, gain, minUsdKg: kgLeft ? (now + storage + financial) / kgLeft : undefined }
  })
}
/** Datos para el simulador de guardado: precio de hoy y estacionalidad del mercado de referencia. */
export function storeSimDefaults(db: DB, productId: ID, today: string) {
  // El mercado de referencia de la zona si tiene historia suficiente; si no, el que más meses tenga.
  const refs = priceRefs(db)
  const used = sortMarkets(db.marketPrices.filter((p) => p.productId === productId).map((p) => p.market))
  let market = refs.local
  let s = seasonality(db, { productId, market })
  for (const m of [refs.consignment, ...used]) {
    if (s.enough) break
    const t = seasonality(db, { productId, market: m })
    if (t.covered > s.covered) { market = m; s = t }
  }
  const rate = rateFinder(db)
  const last = db.marketPrices.filter((p) => p.productId === productId && p.market === market && p.date <= today).sort((a, b) => b.date.localeCompare(a.date))[0]
  const usdKg = last ? perKg(last, 'USD', rate) : undefined
  return { market, season: s, usdKg, lastDate: last?.date }
}

// ───────────────────────── Flujo de caja proyectado ─────────────────────────
export type CashSource =
  | 'Ventas a cobrar' | 'Cheques en cartera' | 'Hacienda a cobrar' | 'Arrendamientos a cobrar'
  | 'Compras a pagar' | 'Cheques emitidos' | 'Jornales y liquidaciones' | 'Sueldos' | 'Canon de riego' | 'Arrendamientos' | 'Fletes' | 'Hacienda a pagar' | 'Gastos generales (estimado)'
export interface CashItem { date: string; dir: 'in' | 'out'; source: CashSource; label: string; ars: number; overdue: boolean }
export interface CashMonth { key: string; inflow: number; outflow: number; net: number; opening: number; closing: number; bySource: Map<CashSource, number> }

const ym = (d: string) => d.slice(0, 7)
function monthKeys(today: string, n: number) {
  const out: string[] = []
  const [y, m] = today.split('-').map(Number)
  for (let i = 0; i < n; i++) { const t = y * 12 + (m - 1) + i; out.push(`${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`) }
  return out
}

/**
 * Cobros y pagos que vienen: saldos de ventas y compras, cheques, canon, arrendamientos, sueldos, jornales,
 * fletes y hacienda. Lo vencido se cuenta hoy. Opcionalmente suma los gastos generales del promedio de los últimos tres meses.
 */
export function cashProjection(db: DB, today: string, months = 6, opts: { overhead?: boolean } = {}) {
  const idx: Index = buildIndex(db)
  const rate = latestRate(db, today) || 1
  const keys = monthKeys(today, months)
  const end = `${keys.at(-1)}-31`
  const items: CashItem[] = []
  const add = (date: string, dir: 'in' | 'out', source: CashSource, label: string, ars: number) => {
    if (!(ars > 0.5)) return
    const overdue = date < today
    const d = overdue ? today : date
    if (d > end) return
    items.push({ date: d, dir, source, label, ars, overdue })
  }
  const client = (id?: ID) => db.clients.find((c) => c.id === id)?.name
  const supplier = (id?: ID) => db.suppliers.find((c) => c.id === id)?.name
  for (const s of db.sales) add(s.dueDate || s.date, 'in', 'Ventas a cobrar', `${s.number} · ${client(s.clientId) ?? ''}`, saleBalance(s, idx))
  for (const p of db.purchases) add(p.dueDate || p.date, 'out', 'Compras a pagar', `${p.number} · ${supplier(p.supplierId) ?? ''}`, purchaseBalance(p, idx))
  for (const j of db.crewJobs) add(j.date, 'out', 'Jornales y liquidaciones', j.task, crewJobBalance(j, idx))
  for (const st of db.settlements) add(st.date, 'out', 'Jornales y liquidaciones', `Liquidación ${st.number}`, settlementBalance(st, idx))
  // Cheques: los recibidos se cobran el día de pago; los emitidos salen del banco cuando vencen.
  let issuedPending = 0
  for (const c of db.cheques) {
    const ars = arsOf(c.amount, c.currency, rate)
    if (c.direction === 'recibido' && (c.status === 'En cartera' || c.status === 'Depositado')) add(c.dueDate, 'in', 'Cheques en cartera', `${c.kind} N° ${c.number} · ${c.drawer}`, ars)
    if (c.direction === 'emitido' && c.status === 'Emitido') { issuedPending += ars; add(c.dueDate, 'out', 'Cheques emitidos', `${c.kind} N° ${c.number} · ${c.bank}`, ars) }
  }
  // Canon de riego pendiente.
  for (const c of db.canonInstallments) {
    const paid = db.movements.filter((m) => m.link?.kind === 'canon' && m.link.id === c.id).reduce((s, m) => s + inCurrency(m, c.currency), 0)
    const w = db.waterRights.find((x) => x.id === c.waterRightId)
    add(c.dueDate, 'out', 'Canon de riego', `${c.period} · ${db.fields.find((f) => f.id === w?.fieldId)?.name ?? ''}`, arsOf(Math.max(0, c.amount - paid), c.currency, rate))
  }
  // Arrendamientos en dinero: lo pagado cubre las cuotas más viejas.
  for (const l of db.leases) {
    if (l.priceType !== 'fijo') continue
    let paid = db.movements.filter((m) => m.link?.kind === 'lease' && m.link.id === l.id).reduce((s, m) => s + inCurrency(m, l.currency), 0)
    for (const i of [...l.installments].sort((a, b) => a.dueDate.localeCompare(b.dueDate))) {
      const left = Math.max(0, i.amount - paid)
      paid = Math.max(0, paid - i.amount)
      add(i.dueDate, l.direction === 'tomado' ? 'out' : 'in', l.direction === 'tomado' ? 'Arrendamientos' : 'Arrendamientos a cobrar', `${l.number} · ${l.partyName}`, arsOf(left, l.currency, rate))
    }
  }
  // Sueldos mensuales: el de cada mes se paga el 5 del mes siguiente (salvo que ya esté liquidado).
  for (const e of db.employees) {
    if (!e.active || e.pay !== 'mensual' || !e.salary) continue
    const prev = monthKeys(addDays(`${ym(today)}-01`, -95), 3)
    for (const k of [...prev, ...keys]) {
      if (e.startDate && k < ym(e.startDate)) continue
      const from = `${k}-01`, to = `${k}-31`
      if (db.settlements.some((s) => s.employeeId === e.id && s.salary > 0 && s.from <= to && s.to >= from)) continue
      const [y, m] = k.split('-').map(Number)
      const pay = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-05`
      add(pay, 'out', 'Sueldos', `${e.name} · sueldo de ${k.slice(5)}/${k.slice(0, 4)}`, e.salary)
    }
  }
  for (const h of db.herdMoves) if (h.kind === 'Venta' || h.kind === 'Compra') add(h.dueDate || h.date, h.kind === 'Venta' ? 'in' : 'out', h.kind === 'Venta' ? 'Hacienda a cobrar' : 'Hacienda a pagar', `${h.kind} ${h.number}`, arsOf(herdBalance(db, h), h.currency ?? 'ARS', h.fxRate || rate))
  for (const l of db.loads) add(addDays(l.date, 15), 'out', 'Fletes', `Flete ${l.number}`, arsOf(freightDue(db, l), l.freight.currency, l.freight.fxRate || rate))
  // Gastos generales: promedio mensual de los egresos sueltos (sin vínculo) de los últimos 3 meses.
  let overheadMonth = 0
  if (opts.overhead) {
    const from = addDays(today, -90)
    overheadMonth = db.movements.filter((m) => m.type === 'egreso' && !m.link && !isInternal(m) && m.date > from && m.date <= today).reduce((s, m) => s + mvARS(m), 0) / 3
    for (const k of keys) {
      const day = k === ym(today) ? today : `${k}-15`
      const part = k === ym(today) ? overheadMonth * Math.max(0, 1 - Number(today.slice(8, 10)) / 30) : overheadMonth
      add(day, 'out', 'Gastos generales (estimado)', 'Promedio de los últimos 3 meses', part)
    }
  }
  // Saldo inicial: cajas y bancos (sin la cartera de cheques, que se cuenta cuando vencen), más los cheques emitidos que todavía no se debitaron.
  const opening = db.accounts.filter((a) => a.kind !== 'Valores').reduce((s, a) => s + arsOf(accountBalance(db, a.id, today), a.currency, rate), 0) + issuedPending
  let bal = opening
  const out: CashMonth[] = keys.map((key) => {
    const its = items.filter((i) => ym(i.date) === key)
    const bySource = new Map<CashSource, number>()
    let inflow = 0, outflow = 0
    for (const i of its) { bySource.set(i.source, (bySource.get(i.source) ?? 0) + i.ars); if (i.dir === 'in') inflow += i.ars; else outflow += i.ars }
    const o = bal
    bal += inflow - outflow
    return { key, inflow, outflow, net: inflow - outflow, opening: o, closing: bal, bySource }
  })
  const low = out.reduce((m, x) => (x.closing < m.closing ? x : m), out[0])
  return {
    opening, months: out, items: items.sort((a, b) => a.date.localeCompare(b.date)), overheadMonth,
    overdueIn: items.filter((i) => i.overdue && i.dir === 'in').reduce((s, i) => s + i.ars, 0),
    overdueOut: items.filter((i) => i.overdue && i.dir === 'out').reduce((s, i) => s + i.ars, 0),
    low, negativeFrom: out.find((m) => m.closing < 0)?.key,
  }
}

// ───────────────────────── Establecimiento ─────────────────────────
/** Ingresos y egresos por actividad en un período (lo cobrado y pagado), en pesos y en dólares. */
export function activityPnL(db: DB, from: string, to: string) {
  const usdOf = usdConverter(db)
  const rows = new Map<string, { income: Money; expense: Money }>()
  for (const m of db.movements) {
    if (m.date < from || m.date > to || isInternal(m)) continue
    const r = rows.get(m.activity) ?? { income: zero(), expense: zero() }
    const ars = mvARS(m)
    addTo(m.type === 'ingreso' ? r.income : r.expense, { ars, usd: usdOf(ars, m.date) })
    rows.set(m.activity, r)
  }
  const list = [...rows].map(([activity, v]) => ({ activity, ...v, result: { ars: v.income.ars - v.expense.ars, usd: v.income.usd - v.expense.usd } })).sort((a, b) => b.income.ars + b.expense.ars - (a.income.ars + a.expense.ars))
  const total = list.reduce((t, r) => { addTo(t.income, r.income); addTo(t.expense, r.expense); return t }, { income: zero(), expense: zero() })
  return { rows: list, total: { ...total, result: { ars: total.income.ars - total.expense.ars, usd: total.income.usd - total.expense.usd } } }
}

/** Valor en la moneda elegida. */
export const pick = (m: Money | undefined, c: Currency) => (m ? (c === 'USD' ? m.usd : m.ars) : undefined)
export const monthsAhead = (today: string, k: string) => Math.round(diffDays(`${k}-15`, today) / 30.4)
