/**
 * Precios de mercado (cálculos puros). Los precios se cargan a mano, por fecha, mercado, producto,
 * calibre y unidad. Con ellos se arma el histórico, la estacionalidad (en dólares, para sacar la
 * inflación) y la comparación de cada venta contra el precio de referencia del día.
 */
import { CALIBERS, PRICE_MARKETS, type Currency, type DB, type ID, type MarketPrice, type PriceRefs, type Sale, type UnitKey } from '@/data/types'
import { productLabel, stockByProduct, stockLevels, opRate, type Alert } from '@/data/selectors'
import { convert, validateRate } from '@/lib/currency'
import { addDays, date, diffDays, tons, todayISO, plural } from '@/lib/format'
import { kgPerUnit, unitInfo, WEIGHT_UNITS } from '@/lib/units'
import { uid } from '@/lib/utils'

export class PriceError extends Error {}

/** Mercado contra el que se compara cada venta, según cómo se vendió. */
export const DEFAULT_REFS: PriceRefs = { local: 'Precio en zona', consignment: 'Mercado Central de Buenos Aires', export: 'Exportación (FOB)' }
export const priceRefs = (db: DB): PriceRefs => ({ ...DEFAULT_REFS, ...db.settings.priceRefs })

/** Porcentaje desde una fracción: 0,126 → "12,6 %", 0,35 → "35 %" (con un decimal sólo debajo del 10 %). */
export const fmtPct = (x: number) => `${(Math.abs(x) * 100).toLocaleString('es-AR', { maximumFractionDigits: Math.abs(x) < 0.1 ? 1 : 0 })} %`
/** Con signo: "+12 %", "−3,5 %", "0 %". */
export const signedPct = (x: number) => `${x >= 0.0005 ? '+' : x <= -0.0005 ? '−' : ''}${fmtPct(x)}`
export const MONTH_NAMES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export const MONTH_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** Busca el tipo de cambio vigente en una fecha (rápido: los tipos de cambio se ordenan una vez). */
export function rateFinder(db: DB) {
  const rates = [...db.fxRates].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
  return (day: string): number | undefined => {
    let lo = 0, hi = rates.length - 1, best = -1
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (rates[mid].date <= day) { best = mid; lo = mid + 1 } else hi = mid - 1 }
    return best >= 0 ? rates[best].rate : undefined
  }
}
type Finder = ReturnType<typeof rateFinder>

/** Precio por kg en la moneda pedida (con el tipo de cambio del precio o el del día). undefined si falta el tipo de cambio. */
export function perKg(p: MarketPrice, cur: Currency, rate: Finder): number | undefined {
  const k = p.price / (p.unitKg || 1)
  if (cur === p.currency) return k
  const r = p.fxRate || rate(p.date)
  return r ? convert(k, p.currency, cur, r) : undefined
}

/** Etiqueta de la unidad de un precio: "la bolsa de 25 kg", "el kg", "la tonelada". */
export function perUnitLabel(unit: UnitKey) {
  if (unit === 'kg') return 'kg'
  if (unit === 't') return 'tonelada'
  return unitInfo(unit).singular
}
const caliberRank = (c?: string) => { const i = CALIBERS.findIndex((x) => x.value === c); return i < 0 ? (c ? 50 : 99) : i }
export const sortCalibers = (list: (string | undefined)[]) => [...new Set(list.map((c) => c ?? ''))].sort((a, b) => caliberRank(a || undefined) - caliberRank(b || undefined) || a.localeCompare(b))
export function sortMarkets(list: string[]) {
  const rank = (m: string) => { const i = PRICE_MARKETS.indexOf(m); return i < 0 ? 50 : i }
  return [...new Set(list)].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
}
/** Mercados para elegir: los habituales y los que ya se usaron. */
export const marketOptions = (db: DB) => sortMarkets([...PRICE_MARKETS, ...db.marketPrices.map((p) => p.market)])

// ───────────────────────── Carga por día y mercado ─────────────────────────
/** Los precios se cargan en grupo: un día, un mercado y un producto, con un renglón por calibre. */
export interface PriceGroupKey { date: string; market: string; productId: ID }
export const sameGroup = (p: PriceGroupKey, k: PriceGroupKey) => p.date === k.date && p.market === k.market && p.productId === k.productId
export function priceGroups(db: DB) {
  const map = new Map<string, { key: PriceGroupKey; prices: MarketPrice[] }>()
  for (const p of db.marketPrices) {
    const k = `${p.date}|${p.market}|${p.productId}`
    if (!map.has(k)) map.set(k, { key: { date: p.date, market: p.market, productId: p.productId }, prices: [] })
    map.get(k)!.prices.push(p)
  }
  const groups = [...map.values()]
  for (const g of groups) g.prices.sort((a, b) => caliberRank(a.caliber) - caliberRank(b.caliber))
  const rank = new Map(sortMarkets(groups.map((g) => g.key.market)).map((m, i) => [m, i]))
  return groups.sort((a, b) => b.key.date.localeCompare(a.key.date) || rank.get(a.key.market)! - rank.get(b.key.market)! || a.key.productId.localeCompare(b.key.productId))
}
export const groupPrices = (db: DB, k: PriceGroupKey) => db.marketPrices.filter((p) => sameGroup(p, k)).sort((a, b) => caliberRank(a.caliber) - caliberRank(b.caliber))

export interface PriceRowInput { id?: ID; caliber?: string; price: number | ''; min?: number | ''; max?: number | '' }
export interface PriceGroupInput {
  /** Al editar: el grupo original (si cambia la fecha, el mercado o el producto, se mueve). */
  original?: PriceGroupKey
  date: string; market: string; productId: ID; unit: UnitKey; currency: Currency; fxRate?: number; source?: string; notes?: string
  rows: PriceRowInput[]
}
const filled = (v: number | '' | undefined) => v !== '' && v !== undefined && v !== null
/** " del calibre 3", " de \"Mixta\"" o nada (para armar los mensajes). */
const ofCal = (c?: string) => (!c ? '' : c.startsWith('Calibre') ? ` del ${c.toLowerCase()}` : ` de "${c}"`)

/** Guarda los precios de un día, mercado y producto (reemplaza lo que había cargado para ese grupo). */
export function savePriceGroup(d: DB, x: PriceGroupInput, today = todayISO()): MarketPrice[] {
  if (!x.date) throw new PriceError('Poné la fecha.')
  if (x.date > today) throw new PriceError('La fecha no puede ser posterior a hoy: los precios se cargan cuando se publican.')
  const market = x.market.trim().replace(/\s+/g, ' ')
  if (!market) throw new PriceError('Elegí o escribí el mercado.')
  if (!d.products.some((p) => p.id === x.productId)) throw new PriceError('Elegí el producto.')
  const unitKg = x.unit && x.unit !== 'cabeza' ? kgPerUnit(x.unit, d.settings.units) : null
  if (!unitKg || unitKg <= 0) throw new PriceError('Elegí la unidad del precio (bolsa, kg o tonelada).')
  if (x.currency === 'USD') { const e = validateRate(x.fxRate); if (e) throw new PriceError(e) }
  const rows = x.rows.filter((r) => filled(r.price) || filled(r.min) || filled(r.max))
  if (!rows.length) throw new PriceError('Cargá al menos un precio.')
  const seen = new Set<string>()
  for (const r of rows) {
    const c = r.caliber?.trim() || ''
    if (seen.has(c)) throw new PriceError(c ? `${c} está dos veces.` : 'Hay dos precios sin calibre.')
    seen.add(c)
    if (!filled(r.price) || !(Number(r.price) > 0)) throw new PriceError(`Poné el precio${ofCal(c)}: tiene que ser mayor a cero.`)
    for (const [k, v] of [['mínimo', r.min], ['máximo', r.max]] as const) if (filled(v) && !(Number(v) > 0)) throw new PriceError(`El ${k}${ofCal(c)} tiene que ser mayor a cero.`)
    if (filled(r.min) && Number(r.min) > Number(r.price)) throw new PriceError(`El mínimo${ofCal(c)} no puede ser mayor que el precio.`)
    if (filled(r.max) && Number(r.max) < Number(r.price)) throw new PriceError(`El máximo${ofCal(c)} no puede ser menor que el precio.`)
  }
  const key = { date: x.date, market, productId: x.productId }
  const moved = !x.original || !sameGroup(key, x.original)
  if (moved && d.marketPrices.some((p) => sameGroup(p, key))) {
    throw new PriceError(`Ya hay precios de ${market} del ${date(x.date)} para ${productLabel(d.products.find((p) => p.id === x.productId))}: abrilos desde la lista para editarlos.`)
  }
  const before = x.original ? d.marketPrices.filter((p) => sameGroup(p, x.original!)) : []
  const now = new Date().toISOString()
  const saved: MarketPrice[] = rows.map((r) => {
    const prev = r.id ? before.find((p) => p.id === r.id) : undefined
    return {
      id: prev?.id ?? uid(), date: x.date, market, productId: x.productId, caliber: r.caliber?.trim() || undefined,
      unit: x.unit, unitKg, price: Number(r.price), min: filled(r.min) ? Number(r.min) : undefined, max: filled(r.max) ? Number(r.max) : undefined,
      currency: x.currency, fxRate: x.currency === 'USD' ? x.fxRate : undefined, source: x.source?.trim() || undefined, notes: x.notes?.trim() || undefined,
      createdAt: prev?.createdAt ?? now,
    }
  })
  d.marketPrices = [...d.marketPrices.filter((p) => !(x.original && sameGroup(p, x.original))), ...saved]
  return saved
}

export function removePriceGroup(d: DB, k: PriceGroupKey) {
  const n = d.marketPrices.length
  d.marketPrices = d.marketPrices.filter((p) => !sameGroup(p, k))
  return n - d.marketPrices.length
}

/** Último precio anterior del mismo mercado, producto y calibre (para proponer y para avisar errores de tipeo). */
export function lastPrice(db: DB, k: { market: string; productId: ID; caliber?: string; before: string }) {
  let best: MarketPrice | undefined
  for (const p of db.marketPrices) {
    if (p.market !== k.market || p.productId !== k.productId || (p.caliber ?? '') !== (k.caliber ?? '') || p.date >= k.before) continue
    if (!best || p.date > best.date) best = p
  }
  return best
}

/** Aviso (no bloquea) si un precio es más del doble o menos de la mitad del anterior: suele ser un error de tipeo. */
export function priceWarning(db: DB, k: { market: string; productId: ID; caliber?: string; date: string; unit: UnitKey; currency: Currency; fxRate?: number }, price: number): string | undefined {
  if (!(price > 0) || !k.date) return
  const prev = lastPrice(db, { ...k, before: k.date })
  const w = kgPerUnit(k.unit, db.settings.units)
  if (!prev || !w) return
  const rate = rateFinder(db)
  const prevKg = perKg(prev, k.currency, (day) => (k.currency === 'USD' && k.fxRate && day === k.date ? k.fxRate : rate(day)))
  if (!prevKg) return
  const ratio = price / w / prevKg
  if (ratio <= 2 && ratio >= 0.5) return
  const prevUnit = prevKg * w
  const fmt = (n: number) => (k.currency === 'USD' ? `US$\u00a0${n.toLocaleString('es-AR', { maximumFractionDigits: 2 })}` : `$\u00a0${Math.round(n).toLocaleString('es-AR')}`)
  // Si la diferencia es justo el peso de otra unidad, casi seguro se cargó el precio de esa unidad.
  const other = unitMixup(db, ratio, k.unit)
  const base = `Es ${ratio > 2 ? 'más del doble' : 'menos de la mitad'} del anterior (${fmt(prevUnit)} el ${date(prev.date)}).`
  return other ? `${base} Parece el precio por ${perUnitLabel(other)}: revisá la unidad.` : `${base} Revisá si está bien.`
}

/**
 * Si un precio cargado es `ratio` veces el esperado y ese número coincide (±25 %) con el peso de otra unidad
 * dividido el de la elegida, devuelve esa otra unidad: casi seguro se cargó el precio de esa unidad.
 */
export function unitMixup(db: DB, ratio: number, unit: UnitKey): UnitKey | undefined {
  const w = kgPerUnit(unit, db.settings.units)
  if (!w || !(ratio > 0)) return
  let best: { key: UnitKey; off: number } | undefined
  for (const u of WEIGHT_UNITS) {
    const w2 = u.key === unit ? null : kgPerUnit(u.key, db.settings.units)
    if (!w2) continue
    const off = Math.abs(ratio / (w2 / w) - 1)
    if (off < 0.25 && (!best || off < best.off)) best = { key: u.key, off }
  }
  return best?.key
}

/** Frase para sumar a un aviso de precio cuando parece un error de unidad ('' si no). */
export const mixupHint = (db: DB, ratio: number, unit: UnitKey) => {
  const u = unitMixup(db, ratio, unit)
  return u ? ` Parece el precio por ${perUnitLabel(u)}: revisá la unidad.` : ''
}

// ───────────────────────── Histórico ─────────────────────────
export interface PriceFilter { productId: ID; market?: string; caliber?: string }
export const matches = (p: MarketPrice, f: PriceFilter) => p.productId === f.productId && (!f.market || p.market === f.market) && (f.caliber === undefined || (p.caliber ?? '') === f.caliber)

/** Valor de un día: promedio de los precios que coinciden, en la moneda y unidad pedidas. */
function dayValues(db: DB, f: PriceFilter, cur: Currency, rate: Finder) {
  const byDay = new Map<string, number[]>()
  for (const p of db.marketPrices) {
    if (!matches(p, f)) continue
    const v = perKg(p, cur, rate)
    if (v === undefined) continue
    byDay.set(p.date, [...(byDay.get(p.date) ?? []), v])
  }
  return new Map([...byDay].map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length]))
}

/**
 * Serie histórica para el gráfico: una fila por fecha, con una columna por calibre (o por mercado).
 * Los valores están en la moneda pedida y por la unidad pedida (p. ej. pesos por bolsa de 25).
 */
export function priceSeries(db: DB, f: PriceFilter, by: 'caliber' | 'market', o: { from?: string; to?: string; currency: Currency; unitKg: number }) {
  const rate = rateFinder(db)
  const cells = new Map<string, Map<string, number[]>>()
  const keys = new Set<string>()
  for (const p of db.marketPrices) {
    if (!matches(p, f) || (o.from && p.date < o.from) || (o.to && p.date > o.to)) continue
    const v = perKg(p, o.currency, rate)
    if (v === undefined) continue
    const k = by === 'caliber' ? p.caliber || 'Sin calibre' : p.market
    keys.add(k)
    if (!cells.has(p.date)) cells.set(p.date, new Map())
    const row = cells.get(p.date)!
    row.set(k, [...(row.get(k) ?? []), v * o.unitKg])
  }
  const order = by === 'caliber' ? sortCalibers([...keys].map((k) => (k === 'Sin calibre' ? undefined : k))).map((k) => k || 'Sin calibre') : sortMarkets([...keys])
  const rows = [...cells].sort((a, b) => a[0].localeCompare(b[0])).map(([day, row]) => {
    const r: Record<string, number | string> = { date: day }
    for (const [k, v] of row) r[k] = v.reduce((a, b) => a + b, 0) / v.length
    return r
  })
  return { rows, keys: order }
}

/** Último precio, variación contra hace 30 días y contra el promedio de 12 meses. */
export function priceStats(db: DB, f: PriceFilter, today: string, cur: Currency, unitKg: number) {
  const days = dayValues(db, f, cur, rateFinder(db))
  const sorted = [...days.keys()].filter((d) => d <= today).sort()
  if (!sorted.length) return undefined
  const lastDay = sorted.at(-1)!
  const last = days.get(lastDay)! * unitKg
  const ref30 = [...sorted].reverse().find((d) => d <= addDays(lastDay, -30))
  const prev = ref30 ? days.get(ref30)! * unitKg : undefined
  const year = sorted.filter((d) => d > addDays(lastDay, -365))
  const avg = year.reduce((a, d) => a + days.get(d)!, 0) / year.length * unitKg
  const min = Math.min(...year.map((d) => days.get(d)!)) * unitKg
  const max = Math.max(...year.map((d) => days.get(d)!)) * unitKg
  return { lastDay, last, prevDay: ref30, prev, change: prev ? last / prev - 1 : undefined, avg, vsAvg: last / avg - 1, min, max, n: sorted.length, daysOld: diffDays(today, lastDay) }
}

// ───────────────────────── Estacionalidad ─────────────────────────
export interface SeasonMonth { month: number; index: number | null; usdKg: number | null; years: number }
/**
 * Estacionalidad mensual: cuánto vale cada mes contra el promedio del año (100 = promedio).
 * Se calcula en dólares por kg para sacar la inflación. Con dos años o más de datos usa el método
 * de la media móvil centrada de 12 meses (saca también la tendencia); con menos, compara cada mes
 * contra el promedio de todos los meses cargados.
 */
export function seasonality(db: DB, f: PriceFilter) {
  const rate = rateFinder(db)
  const byMonth = new Map<string, number[]>()
  for (const p of db.marketPrices) {
    if (!matches(p, f)) continue
    const v = perKg(p, 'USD', rate)
    if (v === undefined) continue
    const k = p.date.slice(0, 7)
    byMonth.set(k, [...(byMonth.get(k) ?? []), v])
  }
  const monthly = new Map([...byMonth].map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length]))
  const keys = [...monthly.keys()].sort()
  const shift = (k: string, n: number) => { const [y, m] = k.split('-').map(Number); const t = y * 12 + (m - 1) + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}` }
  const ratios: number[][] = Array.from({ length: 12 }, () => [])
  for (const k of keys) {
    const win: number[] = []
    for (let i = -6; i <= 6; i++) { const v = monthly.get(shift(k, i)); if (v === undefined) break; win.push(v) }
    if (win.length < 13) continue
    const cma = (win[0] / 2 + win.slice(1, 12).reduce((a, b) => a + b, 0) + win[12] / 2) / 12
    ratios[Number(k.slice(5)) - 1].push(monthly.get(k)! / cma)
  }
  const full = ratios.every((r) => r.length > 0)
  let idx: (number | null)[]
  if (full) {
    const raw = ratios.map((r) => r.reduce((a, b) => a + b, 0) / r.length)
    const mean = raw.reduce((a, b) => a + b, 0) / 12
    idx = raw.map((r) => (r / mean) * 100)
  } else {
    const all = [...monthly.values()]
    const mean = all.length ? all.reduce((a, b) => a + b, 0) / all.length : 0
    idx = Array.from({ length: 12 }, (_, m) => {
      const vals = keys.filter((k) => Number(k.slice(5)) === m + 1).map((k) => monthly.get(k)!)
      return vals.length && mean ? (vals.reduce((a, b) => a + b, 0) / vals.length / mean) * 100 : null
    })
  }
  const months: SeasonMonth[] = idx.map((index, m) => {
    const vals = keys.filter((k) => Number(k.slice(5)) === m + 1).map((k) => monthly.get(k)!)
    return { month: m + 1, index, usdKg: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null, years: vals.length }
  })
  const withIdx = months.filter((m) => m.index !== null) as (SeasonMonth & { index: number })[]
  const ranked = [...withIdx].sort((a, b) => b.index - a.index)
  const covered = withIdx.length
  return {
    months, method: full ? ('media móvil' as const) : ('simple' as const), monthsLoaded: keys.length, covered,
    enough: covered >= 8,
    best: ranked.slice(0, 3).map((m) => m.month), worst: ranked.slice(-3).reverse().map((m) => m.month),
    high: ranked[0], low: ranked.at(-1),
  }
}
export type Season = ReturnType<typeof seasonality>
/** Cuánto más (o menos) vale, en promedio, vender en el mes `to` que en el mes `from` (en dólares). */
export function storeGain(s: Season, from: number, to: number) {
  const a = s.months[from - 1]?.index, b = s.months[to - 1]?.index
  return a && b ? b / a - 1 : undefined
}

// ───────────────────────── Ventas contra la referencia ─────────────────────────
/** Calibres de la mercadería vendida (según las partidas de empaque). */
export function saleCalibers(db: DB, s: Sale) {
  if (!s.packLines?.length) return []
  const cal = new Map<ID, string>()
  for (const r of db.packRuns) for (const l of r.lines) cal.set(l.id, l.caliber)
  return [...new Set(s.packLines.map((a) => cal.get(a.lineId)).filter(Boolean) as string[])]
}
/** Contra qué mercado se compara la venta: exportación, consignación o venta en zona. */
export function refMarketFor(db: DB, s: Sale) {
  const r = priceRefs(db)
  return s.saleType === 'Exportación' ? r.export : s.saleType === 'Consignación' ? r.consignment : r.local
}
export interface SaleRef {
  market: string; date: string; caliber?: string; averaged: boolean
  /** Precio de referencia por kg, en la moneda de la venta. */
  perKg: number
  /** Diferencia del precio obtenido contra la referencia (0,05 = 5 % arriba). */
  diff: number
  /** Diferencia en pesos sobre los kilos de la venta. */
  amountARS: number
  prices: MarketPrice[]
}
/** Precio de referencia del día de la venta (o el último de la semana anterior) en el mercado que corresponde. */
export function referenceFor(db: DB, s: Sale, maxDays = 7, rate: Finder = rateFinder(db)): SaleRef | undefined {
  if (!(s.pricePerKg > 0) || s.status === 'Anulada') return
  const refs = priceRefs(db)
  const markets = [...new Set([refMarketFor(db, s), refs.local])]
  const from = addDays(s.date, -maxDays)
  const cals = saleCalibers(db, s)
  for (const market of markets) {
    const cand = db.marketPrices.filter((p) => p.productId === s.productId && p.market === market && p.date <= s.date && p.date >= from)
    if (!cand.length) continue
    const day = cand.reduce((m, p) => (p.date > m ? p.date : m), '')
    const ofDay = cand.filter((p) => p.date === day)
    const exact = cals.length === 1 ? ofDay.filter((p) => p.caliber === cals[0]) : []
    const use = exact.length ? exact : ofDay
    const vals = use.map((p) => perKg(p, s.currency, rate)).filter((v): v is number => v !== undefined)
    if (!vals.length) continue
    const ref = vals.reduce((a, b) => a + b, 0) / vals.length
    return {
      market, date: day, caliber: exact.length ? cals[0] : use.length === 1 ? use[0].caliber : undefined, averaged: !exact.length && use.length > 1,
      perKg: ref, diff: s.pricePerKg / ref - 1, amountARS: Math.round(s.kg * (s.pricePerKg - ref) * opRate(s)), prices: use,
    }
  }
  return undefined
}

/** Todas las ventas de un período con su referencia, y el resumen ponderado por kilos. */
export function salesVsReference(db: DB, from: string, to: string, productId?: ID) {
  const rate = rateFinder(db)
  const rows = db.sales
    .filter((s) => s.status !== 'Anulada' && s.date >= from && s.date <= to && (!productId || s.productId === productId))
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((s) => ({ sale: s, ref: referenceFor(db, s, 7, rate) }))
  const withRef = rows.filter((r) => r.ref)
  let got = 0, refd = 0
  for (const { sale, ref } of withRef) { got += sale.kg * sale.pricePerKg * opRate(sale); refd += sale.kg * ref!.perKg * opRate(sale) }
  return {
    rows, withRef: withRef.length, without: rows.length - withRef.length,
    diff: refd ? got / refd - 1 : undefined,
    amountARS: withRef.reduce((a, r) => a + r.ref!.amountARS, 0),
    above: withRef.filter((r) => r.ref!.diff >= 0.03).length, below: withRef.filter((r) => r.ref!.diff <= -0.03).length,
  }
}

// ───────────────────────── Avisos ─────────────────────────
export function priceAlerts(db: DB, today: string): Alert[] {
  if (!db.marketPrices?.length) return []
  const out: Alert[] = []
  const last = db.marketPrices.reduce((m, p) => (p.date > m ? p.date : m), '')
  const old = diffDays(today, last)
  if (old > 10) out.push({ id: 'price-stale', severity: 'info', kind: 'precio', title: `Hace ${plural(old, 'día', 'días')} que no cargás precios de mercado`, detail: `El último es del ${date(last)}. Sin precios al día no se pueden comparar las ventas.`, to: '/precios' })
  // Buen momento para vender: el precio de la zona está bastante arriba del promedio del año y hay stock.
  const refs = priceRefs(db)
  const stock = stockByProduct(stockLevels(db, { asOf: today }))
  for (const p of db.products) {
    const kgs = stock.get(p.id) ?? 0
    if (kgs < 10_000) continue
    const st = priceStats(db, { productId: p.id, market: refs.local }, today, 'USD', 1)
    if (!st || st.daysOld > 10 || st.n < 8 || st.vsAvg < 0.15) continue
    out.push({ id: `price-high-${p.id}`, severity: 'info', kind: 'precio', title: `${productLabel(p)}: el precio está ${Math.round(st.vsAvg * 100)} % arriba del promedio del año`, detail: `${refs.local} · tenés ${tons(kgs)} en stock`, to: '/precios' })
  }
  return out
}

/** Contra qué se comparó un precio de compra. */
export interface PurchaseRef { perKg: number; ratio: number; source: 'mercado' | 'compras'; date?: string }

/**
 * Control de un precio de compra (por kg, en la moneda de la compra): primero contra la referencia
 * del mercado; si no hay, contra la mediana de las últimas 5 compras del producto en esa moneda.
 * Devuelve la referencia solo si el precio está 3 veces arriba o abajo (típico error de unidad).
 */
export function purchasePriceCheck(db: DB, p: { productId: ID; date: string; pricePerKg: number; currency: Currency; kg: number }, excludeId?: ID): PurchaseRef | undefined {
  if (!(p.pricePerKg > 0)) return
  const m = referenceFor(db, { ...p, id: '', number: '', createdAt: '', status: 'Entregada', clientId: '', locationId: '', expenses: 0, dueDate: p.date, notes: '', unit: 'kg', unitKg: 1 } as unknown as Sale, 15)
  let ref: PurchaseRef | undefined
  if (m) ref = { perKg: m.perKg, ratio: p.pricePerKg / m.perKg, source: 'mercado', date: m.date }
  else {
    const past = db.purchases.filter((x) => x.id !== excludeId && x.productId === p.productId && (x.currency ?? 'ARS') === p.currency && x.pricePerKg > 0 && x.date <= p.date)
      .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5).map((x) => x.pricePerKg).sort((a, b) => a - b)
    if (past.length) { const med = past[Math.floor(past.length / 2)]; ref = { perKg: med, ratio: p.pricePerKg / med, source: 'compras' } }
  }
  return ref && (ref.ratio >= 3 || ref.ratio <= 1 / 3) ? ref : undefined
}
