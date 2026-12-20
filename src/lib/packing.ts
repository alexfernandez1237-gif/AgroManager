/**
 * Galpón de empaque (cálculos puros).
 *
 * Una partida empacada registra lo que entró al galpón (origen, kilos), cómo se clasificó (calibre,
 * calidad, destino y envase), el descarte y la merma. El stock se mueve con ajustes ligados a la
 * partida: si la mercadería viene de otro lado (pila del campo, acopio), lo empacado pasa al galpón;
 * el descarte y la merma salen del stock. Las ventas dicen de qué partidas salieron (trazabilidad).
 */
import type { DB, Field, ID, Lot, PackAlloc, PackLine, PackMarket, PackOrigin, PackQuality, PackRun, Purchase, Sale, StockAdjustment, Supplier, UnitKey } from '@/data/types'
import { nextNo, productLabel, stockLevels, type Alert } from '@/data/selectors'
import { date, diffDays, kg as fmtKg } from '@/lib/format'
import { uid } from '@/lib/utils'

export class PackError extends Error {}

export const packedKg = (r: Pick<PackRun, 'lines'>) => r.lines.reduce((t, l) => t + l.kg, 0)
/** Merma: lo que entró y no se empacó ni se descartó (tierra, catáfilas, deshidratación). */
export const shrinkKg = (r: Pick<PackRun, 'lines' | 'kgIn' | 'discardKg'>) => Math.max(0, r.kgIn - packedKg(r) - r.discardKg)
/** Rendimiento de empaque: % aprovechable (empacado sobre lo que entró). */
export const packYield = (r: Pick<PackRun, 'lines' | 'kgIn'>) => (r.kgIn ? packedKg(r) / r.kgIn : 0)
export const lineLabel = (l: Pick<PackLine, 'caliber' | 'quality'>) => `${l.caliber}${l.quality === 'Segunda' ? ' · segunda' : ''}`
export const PACK_UNITS: { value: UnitKey; label: string }[] = [
  { value: 'bolsa20', label: 'Bolsa de 20 kg' },
  { value: 'bolsa25', label: 'Bolsa de 25 kg' },
  { value: 'bigbag', label: 'Big bag' },
  { value: 'kg', label: 'A granel (kg)' },
]
export const packUnitLabel = (u: UnitKey, n = 2) => {
  const s = n === 1
  return u === 'bolsa20' ? `bolsa${s ? '' : 's'} de 20 kg` : u === 'bolsa25' ? `bolsa${s ? '' : 's'} de 25 kg` : u === 'bigbag' ? `big bag${s ? '' : 's'}` : 'kg a granel'
}

export interface OriginInfo {
  kind: PackOrigin['kind']
  /** Resumen de una línea: "Lote propio · La Esperanza, Lote 1" o "Compra C-0061 · Hnos. Ferraro". */
  label: string
  producer: string
  renspa?: string
  place?: string
  lot?: Lot
  field?: Field
  campaign?: string
  purchase?: Purchase
  supplier?: Supplier
  /** Cosecha (lote propio) o compra: desde cuándo está la mercadería. */
  harvest?: { from: string; to: string }
}

export function originInfo(db: DB, o: PackOrigin): OriginInfo {
  if (o.kind === 'lot') {
    const lot = db.lots.find((l) => l.id === o.lotId)
    const field = db.fields.find((f) => f.id === lot?.fieldId)
    const hs = db.harvests.filter((h) => h.lotId === o.lotId).map((h) => h.date).sort()
    const campaign = db.campaigns.find((c) => c.id === lot?.campaignId)?.name
    const place = [field?.name, lot?.name].filter(Boolean).join(' · ')
    // Los lotes repiten nombre de una campaña a otra: si no es la que está en curso, se dice cuál.
    const camp = db.campaigns.find((c) => c.id === lot?.campaignId)
    const tag = camp && camp.status !== 'En curso' ? ` (${camp.name.replace(/^Campaña\s*/i, '')})` : ''
    return { kind: 'lot', label: `Lote propio · ${place || 'sin lote'}${tag}`, producer: db.settings.companyName, renspa: field?.renspa, place: [place, field?.location].filter(Boolean).join(' — '), lot, field, campaign, harvest: hs.length ? { from: hs[0], to: hs.at(-1)! } : undefined }
  }
  if (o.kind === 'purchase') {
    const purchase = db.purchases.find((p) => p.id === o.purchaseId)
    const supplier = db.suppliers.find((s) => s.id === purchase?.supplierId)
    return { kind: 'purchase', label: `Compra ${purchase?.number ?? '—'} · ${supplier?.name ?? ''}`, producer: supplier?.name ?? '—', renspa: purchase?.origin?.renspa, place: purchase?.origin?.place ?? supplier?.city, purchase, supplier }
  }
  return { kind: 'other', label: `Productor · ${o.producer}`, producer: o.producer, renspa: o.renspa, place: o.place }
}

/** Kilos de cada renglón empacado que ya salieron en ventas (no anuladas). */
export function lineSold(db: DB, excludeSaleId?: ID) {
  const m = new Map<ID, number>()
  for (const s of db.sales) {
    if (s.status === 'Anulada' || s.id === excludeSaleId) continue
    for (const a of s.packLines ?? []) m.set(a.lineId, (m.get(a.lineId) ?? 0) + a.kg)
  }
  return m
}

export interface OpenLine { run: PackRun; line: PackLine; sold: number; remaining: number }
/** Renglones empacados con mercadería sin vender, de la más vieja a la más nueva. */
export function openLines(db: DB, opts: { productId?: ID; locationId?: ID; excludeSaleId?: ID; includeIds?: Set<ID> } = {}): OpenLine[] {
  const sold = lineSold(db, opts.excludeSaleId)
  const out: OpenLine[] = []
  for (const run of [...db.packRuns].sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number))) {
    if (opts.productId && run.productId !== opts.productId) continue
    if (opts.locationId && run.locationId !== opts.locationId) continue
    for (const line of run.lines) {
      const s = sold.get(line.id) ?? 0
      const remaining = line.kg - s
      if (remaining > 0.5 || opts.includeIds?.has(line.id)) out.push({ run, line, sold: s, remaining: Math.max(0, remaining) })
    }
  }
  return out
}

/** Reparte los kilos de una venta entre los renglones elegidos, en orden (el más viejo primero). */
export function allocate(lines: OpenLine[], kgToAllocate: number): PackAlloc[] {
  const out: PackAlloc[] = []
  let left = kgToAllocate
  for (const l of lines) {
    if (left <= 0.5) break
    const take = Math.min(l.remaining, left)
    if (take > 0.5) { out.push({ lineId: l.line.id, kg: Math.round(take * 100) / 100 }); left -= take }
  }
  return out
}

/** Propuesta automática: primero los renglones del mismo destino (interno o exportación), del más viejo al más nuevo. */
export function suggestLines(lines: OpenLine[], kgToAllocate: number, market?: PackMarket): OpenLine[] {
  const ordered = market ? [...lines.filter((l) => l.line.market === market), ...lines.filter((l) => l.line.market !== market)] : lines
  const picked: OpenLine[] = []
  let left = kgToAllocate
  for (const l of ordered) {
    if (left <= 0.5) break
    picked.push(l)
    left -= l.remaining
  }
  return picked
}

export interface PackLineInput { id?: ID; caliber: string; quality: PackQuality; market: PackMarket; unit: UnitKey; unitKg: number; units: number }
export interface PackInput {
  id?: ID
  date: string
  productId: ID
  fromLocationId: ID
  locationId: ID
  kgIn: number
  origin: PackOrigin
  lines: PackLineInput[]
  discardKg: number
  notes: string
}
const lineKg = (l: Pick<PackLineInput, 'unit' | 'unitKg' | 'units'>) => Math.round((l.unit === 'kg' ? l.units : l.units * l.unitKg) * 100) / 100

/** Guarda una partida (nueva o editada) y regenera sus movimientos de stock. Valida todo antes de tocar nada. */
export function savePackRun(d: DB, x: PackInput): PackRun {
  const existing = x.id ? d.packRuns.find((r) => r.id === x.id) : undefined
  if (x.id && !existing) throw new PackError('No se encontró la partida.')
  const product = d.products.find((p) => p.id === x.productId)
  if (!product) throw new PackError('Elegí el producto.')
  if (!x.date) throw new PackError('Poné la fecha del empaque.')
  const from = d.locations.find((l) => l.id === x.fromLocationId)
  const to = d.locations.find((l) => l.id === x.locationId)
  if (!from) throw new PackError('Elegí de dónde sale la mercadería.')
  if (!to || to.kind === 'Campo') throw new PackError('Elegí el galpón donde se empaca.')
  if (!(x.kgIn > 0)) throw new PackError('Ingresá los kilos que entraron al galpón.')
  if (x.discardKg < 0) throw new PackError('El descarte no puede ser negativo.')
  const lines = x.lines.filter((l) => l.units > 0)
  if (!lines.length) throw new PackError('Cargá al menos un calibre empacado con su cantidad.')
  if (lines.some((l) => !l.caliber)) throw new PackError('Elegí el calibre de cada renglón.')
  const packed = lines.reduce((t, l) => t + lineKg(l), 0)
  if (packed + x.discardKg > x.kgIn + 0.5) throw new PackError(`Lo empacado (${fmtKg(packed)}) más el descarte (${fmtKg(x.discardKg)}) supera lo que entró (${fmtKg(x.kgIn)}). Revisá las cantidades.`)

  // Origen
  const o = x.origin
  if (o.kind === 'lot') {
    const lot = d.lots.find((l) => l.id === o.lotId)
    if (!lot) throw new PackError('Elegí el lote de origen.')
    if (lot.productId !== x.productId) throw new PackError(`El lote ${lot.name} es de ${productLabel(d.products.find((p) => p.id === lot.productId))}, no de ${productLabel(product)}.`)
  } else if (o.kind === 'purchase') {
    const p = d.purchases.find((y) => y.id === o.purchaseId)
    if (!p) throw new PackError('Elegí la compra de origen.')
    if (p.productId !== x.productId) throw new PackError(`La compra ${p.number} es de ${productLabel(d.products.find((y) => y.id === p.productId))}.`)
    if (x.date < p.date) throw new PackError(`El empaque no puede ser anterior a la compra (${date(p.date)}).`)
  } else if (!o.producer.trim()) throw new PackError('Poné el nombre del productor.')

  // Lo ya vendido de cada renglón no se puede achicar ni borrar.
  if (existing) {
    const sold = lineSold(d)
    for (const old of existing.lines) {
      const s = sold.get(old.id) ?? 0
      if (s <= 0.5) continue
      const now = lines.find((l) => l.id === old.id)
      if (!now) throw new PackError(`Del ${lineLabel(old)} ya se vendieron ${fmtKg(s)}: no se puede borrar ese renglón.`)
      if (lineKg(now) < s - 0.5) throw new PackError(`Del ${lineLabel(old)} ya se vendieron ${fmtKg(s)}: no puede quedar en menos.`)
    }
  }

  // Stock disponible donde estaba la mercadería (sin contar esta misma partida).
  const others: DB = { ...d, adjustments: d.adjustments.filter((a) => !(a.ref?.kind === 'pack' && a.ref.id === existing?.id)) }
  const available = stockLevels(others).get(`${x.productId}|${x.fromLocationId}`) ?? 0
  if (x.kgIn > available + 0.5) throw new PackError(`En ${from.name} hay ${fmtKg(Math.max(0, available))} de ${productLabel(product)}: no alcanza para ${fmtKg(x.kgIn)}.`)

  const run: PackRun = {
    id: existing?.id ?? uid('pk-'),
    number: existing?.number ?? nextNo(d.packRuns, 'E-', 4),
    date: x.date, productId: x.productId, fromLocationId: x.fromLocationId, locationId: x.locationId, kgIn: Math.round(x.kgIn * 100) / 100, origin: o,
    lines: lines.map((l) => ({ id: l.id ?? uid('pl-'), caliber: l.caliber, quality: l.quality, market: l.market, unit: l.unit, unitKg: l.unit === 'kg' ? 1 : l.unitKg, units: l.units, kg: lineKg(l) })),
    discardKg: Math.round(x.discardKg * 100) / 100, notes: x.notes.trim(), createdAt: existing?.createdAt ?? new Date().toISOString(),
  }
  d.adjustments = d.adjustments.filter((a) => !(a.ref?.kind === 'pack' && a.ref.id === run.id))
  d.adjustments.push(...packAdjustments(d, run))
  if (existing) Object.assign(existing, run)
  else d.packRuns.push(run)
  return run
}

/** Movimientos de stock de una partida: traslado de lo empacado al galpón, descarte y merma. */
function packAdjustments(d: DB, r: PackRun): StockAdjustment[] {
  const out: StockAdjustment[] = []
  const ref = { kind: 'pack' as const, id: r.id }
  const base = { date: r.date, productId: r.productId, ref }
  const packed = packedKg(r)
  if (r.fromLocationId !== r.locationId && packed > 0) {
    const transferId = uid('tf-')
    const fromName = d.locations.find((l) => l.id === r.fromLocationId)?.name ?? ''
    const toName = d.locations.find((l) => l.id === r.locationId)?.name ?? ''
    out.push({ ...base, id: uid('aj-'), locationId: r.fromLocationId, kg: -packed, reason: `Empaque ${r.number}: a ${toName}`, kind: 'traslado', transferId })
    out.push({ ...base, id: uid('aj-'), locationId: r.locationId, kg: packed, reason: `Empaque ${r.number}: empacado desde ${fromName}`, kind: 'traslado', transferId })
  }
  if (r.discardKg > 0) out.push({ ...base, id: uid('aj-'), locationId: r.fromLocationId, kg: -r.discardKg, reason: `Empaque ${r.number}: descarte`, kind: 'descarte' })
  const shrink = shrinkKg(r)
  if (shrink > 0.5) out.push({ ...base, id: uid('aj-'), locationId: r.fromLocationId, kg: -shrink, reason: `Empaque ${r.number}: merma (tierra, catáfilas, deshidratación)`, kind: 'merma' })
  return out
}

/** Borra la partida, sus movimientos de stock y los vínculos de las ventas (las ventas quedan). */
export function removePackRun(d: DB, id: ID) {
  const run = d.packRuns.find((r) => r.id === id)
  if (!run) return
  const ids = new Set(run.lines.map((l) => l.id))
  d.packRuns = d.packRuns.filter((r) => r.id !== id)
  d.adjustments = d.adjustments.filter((a) => !(a.ref?.kind === 'pack' && a.ref.id === id))
  for (const s of d.sales) if (s.packLines?.some((a) => ids.has(a.lineId))) {
    s.packLines = s.packLines.filter((a) => !ids.has(a.lineId))
    if (!s.packLines.length) delete s.packLines
  }
}

const lineIndex = (db: DB) => {
  const m = new Map<ID, { run: PackRun; line: PackLine }>()
  for (const run of db.packRuns) for (const line of run.lines) m.set(line.id, { run, line })
  return m
}

/** De dónde salió una venta: partida, calibre, kilos y origen (productor, RENSPA, lote). */
export function traceSale(db: DB, s: Sale) {
  const idx = lineIndex(db)
  return (s.packLines ?? []).flatMap((a) => {
    const x = idx.get(a.lineId)
    return x ? [{ ...x, kg: a.kg, origin: originInfo(db, x.run.origin) }] : []
  })
}

/** A quién se vendió lo de una partida. */
export function runSales(db: DB, run: PackRun) {
  const ids = new Map(run.lines.map((l) => [l.id, l]))
  const out: { sale: Sale; line: PackLine; kg: number }[] = []
  for (const s of db.sales) {
    if (s.status === 'Anulada') continue
    for (const a of s.packLines ?? []) { const line = ids.get(a.lineId); if (line) out.push({ sale: s, line, kg: a.kg }) }
  }
  return out.sort((a, b) => a.sale.date.localeCompare(b.sale.date))
}

/** Totales de un conjunto de partidas: rendimiento, descarte, merma, por calibre, destino y origen. */
export function packStats(db: DB, runs: PackRun[]) {
  const kgIn = runs.reduce((t, r) => t + r.kgIn, 0)
  const packed = runs.reduce((t, r) => t + packedKg(r), 0)
  const discard = runs.reduce((t, r) => t + r.discardKg, 0)
  const shrink = runs.reduce((t, r) => t + shrinkKg(r), 0)
  const byCaliber = new Map<string, number>()
  const byMarket = new Map<PackMarket, number>()
  const byOrigin = new Map<string, { label: string; kgIn: number; packed: number; runs: number }>()
  for (const r of runs) {
    for (const l of r.lines) {
      const k = lineLabel(l)
      byCaliber.set(k, (byCaliber.get(k) ?? 0) + l.kg)
      byMarket.set(l.market, (byMarket.get(l.market) ?? 0) + l.kg)
    }
    const o = originInfo(db, r.origin)
    // Por productor (las compras de un mismo productor van juntas); los lotes propios, por lote.
    const key = o.kind === 'lot' ? `lot:${r.origin.kind === 'lot' ? r.origin.lotId : ''}` : `prod:${o.producer}`
    const label = o.kind === 'lot' ? o.label : o.producer
    const g = byOrigin.get(key) ?? { label, kgIn: 0, packed: 0, runs: 0 }
    g.kgIn += r.kgIn; g.packed += packedKg(r); g.runs++
    byOrigin.set(key, g)
  }
  return { kgIn, packed, discard, shrink, yield: kgIn ? packed / kgIn : 0, byCaliber, byMarket, byOrigin: [...byOrigin.values()].sort((a, b) => b.kgIn - a.kgIn) }
}

/** Avisos: partidas empacadas hace más de 20 días con mercadería sin vender. */
export function packAlerts(db: DB, today: string): Alert[] {
  const old = new Map<ID, { run: PackRun; kg: number }>()
  for (const l of openLines(db)) {
    if (diffDays(today, l.run.date) <= 20) continue
    const x = old.get(l.run.id) ?? { run: l.run, kg: 0 }
    x.kg += l.remaining
    old.set(l.run.id, x)
  }
  if (!old.size) return []
  const list = [...old.values()]
  const kgs = list.reduce((t, x) => t + x.kg, 0)
  return [{ id: 'pack-old', severity: 'info', kind: 'stock', title: `${list.length} partida${list.length > 1 ? 's' : ''} empacada${list.length > 1 ? 's' : ''} hace más de 20 días sin vender`, detail: `${fmtKg(kgs)} en ${list.map((x) => x.run.number).slice(0, 3).join(', ')}${list.length > 3 ? '…' : ''}. Si ya salieron, vinculalas a la venta.`, to: '/produccion/empaque' }]
}
