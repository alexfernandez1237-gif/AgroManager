/**
 * Logística (cálculos puros): cargas o viajes con camión, chofer, transportista, ruta, mercadería,
 * flete y documentación. Los papeles (remito, DTV-e, certificado de origen y fitosanitario) se cargan
 * a mano con su número y un adjunto: no hay conexión con SENASA. Antes de despachar se avisa qué falta.
 */
import { FREIGHT_PAYERS, LOAD_DOCS, type Currency, type DB, type FreightPayer, type ID, type Load, type LoadDoc, type LoadDocKey, type Sale, type UnitKey } from '@/data/types'
import { arsOf, latestRate, nextNo, type Alert } from '@/data/selectors'
import { convert, formatMoney, validateRate } from '@/lib/currency'
import { addDays, date, diffDays, plural } from '@/lib/format'
import { uid } from '@/lib/utils'
import { releaseLinks } from '@/lib/onaccount'

export class LoadError extends Error {
  missing?: LoadDocKey[]
  constructor(message: string, missing?: LoadDocKey[]) { super(message); this.missing = missing }
}

export const docLabel = (k: LoadDocKey) => LOAD_DOCS.find((d) => d.key === k)?.label ?? k
export const payerLabel = (p: FreightPayer) => FREIGHT_PAYERS.find((x) => x.value === p)?.label ?? p
/** "AB 123 CD" (Mercosur) o "ABC 123" (anterior). Devuelve la patente normalizada o undefined si no es válida. */
export function normPlate(raw: string): string | undefined {
  const s = raw.toUpperCase().replace(/[\s.-]/g, '')
  if (/^[A-Z]{2}\d{3}[A-Z]{2}$/.test(s)) return `${s.slice(0, 2)} ${s.slice(2, 5)} ${s.slice(5)}`
  if (/^[A-Z]{3}\d{3}$/.test(s)) return `${s.slice(0, 3)} ${s.slice(3)}`
  return undefined
}

const listOf = (a: string[]) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} y ${a.at(-1)}` : a[0] ?? '')
const salesOf = (db: DB, l: Pick<Load, 'saleIds'>) => l.saleIds.map((id) => db.sales.find((s) => s.id === id)).filter((s): s is Sale => !!s)

/** Exportación: alguna venta de la carga es de exportación, o se marcó a mano. */
export const isExportLoad = (db: DB, l: Pick<Load, 'saleIds' | 'export'>) => !!l.export || salesOf(db, l).some((s) => s.saleType === 'Exportación')
/** Papeles que pide la carga: remito y DTV-e siempre; certificado de origen y fitosanitario si es exportación. */
export const requiredDocs = (db: DB, l: Pick<Load, 'saleIds' | 'export'>): LoadDocKey[] => LOAD_DOCS.filter((d) => !d.exportOnly || isExportLoad(db, l)).map((d) => d.key)
export const missingDocs = (db: DB, l: Pick<Load, 'saleIds' | 'export' | 'docs'>): LoadDocKey[] => requiredDocs(db, l).filter((k) => !l.docs[k]?.number?.trim())

/** La carga activa (no anulada) en la que viaja una venta. */
export const loadOfSale = (db: DB, saleId: ID, excludeLoadId?: ID) => db.loads.find((l) => l.status !== 'Anulada' && l.id !== excludeLoadId && l.saleIds.includes(saleId))

/** Ventas que se pueden sumar a una carga: no anuladas, sin otra carga, pendientes de entrega o de los últimos 30 días. */
export function salesForLoad(db: DB, today: string, opts: { locationId?: ID; excludeLoadId?: ID; includeIds?: ID[] } = {}) {
  const inOther = new Set(db.loads.filter((l) => l.status !== 'Anulada' && l.id !== opts.excludeLoadId).flatMap((l) => l.saleIds))
  return db.sales
    .filter((s) => opts.includeIds?.includes(s.id) || (s.status !== 'Anulada' && !inOther.has(s.id) && (!opts.locationId || s.locationId === opts.locationId) && (s.status === 'Pendiente de entrega' || s.date >= addDays(today, -30))))
    .sort((a, b) => Number(b.status === 'Pendiente de entrega') - Number(a.status === 'Pendiente de entrega') || b.date.localeCompare(a.date))
}

/** Número de remito propuesto: el de la primera venta (el mismo que imprime el remito de la venta). */
export const suggestRemito = (db: DB, saleIds: ID[]) => { const s = salesOf(db, { saleIds })[0]; return s ? s.number.replace('V-', 'R-') : '' }

/** Flete en su moneda y en pesos. */
export const freightARS = (l: Pick<Load, 'freight'>) => (l.freight.currency === 'USD' ? l.freight.amount * (l.freight.fxRate || 0) : l.freight.amount)
/** Pagado del flete (egresos vinculados a la carga), en la moneda del flete. */
export function freightPaid(db: DB, l: Load) {
  let t = 0
  for (const m of db.movements) {
    if (m.link?.kind !== 'load' || m.link.id !== l.id || m.type !== 'egreso') continue
    const rate = m.fxRate || l.freight.fxRate || 0
    t += m.currency === l.freight.currency ? m.amount : rate ? convert(m.amount, m.currency, l.freight.currency, rate) : 0
  }
  return t
}
/** Flete a pagar por nosotros que todavía no se pagó (en la moneda del flete). */
export const freightDue = (db: DB, l: Load) => (l.status !== 'Anulada' && l.freight.payer === 'Nosotros' && !l.freight.inSale ? Math.max(0, l.freight.amount - freightPaid(db, l)) : 0)

export interface LoadInput {
  id?: ID
  date: string
  carrierId?: ID
  carrier?: string
  driver: string
  driverDni?: string
  truck: string
  trailer?: string
  originLocationId?: ID
  origin: string
  destination: string
  saleIds: ID[]
  /** Kilos: si hay ventas, los de las ventas. */
  kg: number
  units?: number
  unit?: UnitKey
  freight: { amount: number; currency: Currency; fxRate?: number; payer: FreightPayer; inSale?: boolean }
  docs: Partial<Record<LoadDocKey, LoadDoc>>
  export?: boolean
  notes: string
}

/** Valida y guarda una carga (nueva o editada). Lanza LoadError con un mensaje para el usuario. */
export function saveLoad(d: DB, x: LoadInput): Load {
  const ex = x.id ? d.loads.find((l) => l.id === x.id) : undefined
  if (x.id && !ex) throw new LoadError('La carga ya no existe.')
  if (!x.date) throw new LoadError('Poné la fecha de la carga.')
  if (!x.origin.trim()) throw new LoadError('Poné de dónde sale la carga.')
  if (!x.destination.trim()) throw new LoadError('Poné el destino de la carga.')
  const truck = x.truck.trim() ? normPlate(x.truck) : ''
  if (truck === undefined) throw new LoadError(`La patente del camión "${x.truck.trim()}" no es válida. Usá el formato AB 123 CD o ABC 123.`)
  const trailer = x.trailer?.trim() ? normPlate(x.trailer) : ''
  if (trailer === undefined) throw new LoadError(`La patente del acoplado "${x.trailer!.trim()}" no es válida. Usá el formato AB 123 CD o ABC 123.`)
  const dni = x.driverDni?.replace(/\D/g, '') ?? ''
  if (dni && (dni.length < 7 || dni.length > 8)) throw new LoadError('El DNI del chofer tiene que tener 7 u 8 números.')
  for (const sid of x.saleIds) {
    const s = d.sales.find((v) => v.id === sid)
    if (!s) throw new LoadError('Una de las ventas de la carga ya no existe.')
    if (s.status === 'Anulada') throw new LoadError(`La venta ${s.number} está anulada: sacala de la carga.`)
    const other = loadOfSale(d, sid, x.id)
    if (other) throw new LoadError(`La venta ${s.number} ya va en la carga ${other.number}.`)
  }
  const sales = salesOf(d, x)
  const kgV = sales.length ? sales.reduce((t, s) => t + s.kg, 0) : x.kg
  if (!(kgV > 0)) throw new LoadError('Poné cuántos kilos lleva la carga, o elegí las ventas que viajan.')
  if (x.freight.amount < 0) throw new LoadError('El flete no puede ser negativo.')
  if (x.freight.currency === 'USD' && x.freight.amount > 0) {
    const e = validateRate(x.freight.fxRate)
    if (e) throw new LoadError(`Flete en dólares: ${e}`)
  }
  if (x.carrierId && !d.suppliers.some((s) => s.id === x.carrierId)) throw new LoadError('El transportista elegido ya no existe.')
  const docs: Load['docs'] = {}
  for (const k of Object.keys(x.docs) as LoadDocKey[]) {
    const v = x.docs[k]
    if (v?.number?.trim()) docs[k] = { number: v.number.trim(), date: v.date || undefined }
  }
  const data = {
    date: x.date, carrierId: x.carrierId || undefined, carrier: x.carrierId ? undefined : x.carrier?.trim() || undefined,
    driver: x.driver.trim(), driverDni: dni || undefined, truck, trailer: trailer || undefined,
    originLocationId: x.originLocationId || undefined, origin: x.origin.trim(), destination: x.destination.trim(),
    saleIds: [...new Set(x.saleIds)], kg: Math.round(kgV * 100) / 100, units: x.units || undefined, unit: x.units ? x.unit : undefined,
    freight: { amount: x.freight.amount, currency: x.freight.currency, fxRate: x.freight.currency === 'USD' ? x.freight.fxRate : undefined, payer: x.freight.payer, inSale: x.freight.payer === 'Nosotros' && x.freight.inSale ? true : undefined },
    docs, export: x.export || undefined, notes: x.notes.trim(),
  }
  if (ex) {
    // Una carga despachada no puede quedar sin camión ni chofer.
    if (ex.status !== 'Programada' && ex.status !== 'Anulada' && (!data.truck || !data.driver)) throw new LoadError('La carga ya salió: no se puede borrar el chofer ni la patente.')
    // Lo ya pagado del flete: el importe no puede quedar por debajo, ni el flete dejar de ser nuestro.
    const paid = freightPaid(d, ex)
    if (paid > 0.5) {
      const fm = (n: number) => formatMoney(n, ex.freight.currency)
      if (data.freight.payer !== 'Nosotros' || data.freight.inSale) throw new LoadError(`Al transportista ya se le pagaron ${fm(paid)} de este flete: no puede pasar a pagarlo otro.`)
      if (data.freight.currency === ex.freight.currency && data.freight.amount < paid - 1) throw new LoadError(`El flete no puede ser menor a lo ya pagado (${fm(paid)}).`)
    }
    // Si cambia el transportista, los pagos del flete pasan al nuevo.
    if (data.carrierId !== ex.carrierId) for (const m of d.movements) if (m.link?.kind === 'load' && m.link.id === ex.id) m.partyId = data.carrierId
    Object.assign(ex, data)
    return ex
  }
  const l: Load = { id: uid('ld-'), number: nextNo(d.loads, 'CG-', 4), status: 'Programada', createdAt: new Date().toISOString(), ...data }
  d.loads.push(l)
  return l
}

/**
 * Despacha la carga. Sin chofer o patente no sale. Si faltan papeles, avisa (LoadError con `missing`)
 * salvo que se confirme igual con `force`.
 */
export function dispatchLoad(d: DB, id: ID, when: string, force = false) {
  const l = d.loads.find((x) => x.id === id)
  if (!l) throw new LoadError('La carga ya no existe.')
  if (l.status !== 'Programada') throw new LoadError(`La carga ${l.number} ya está ${l.status.toLowerCase()}.`)
  const lack = [!l.driver && 'el chofer', !l.truck && 'la patente del camión'].filter(Boolean) as string[]
  if (lack.length) throw new LoadError(`Para despachar la carga falta ${listOf(lack)}.`)
  const miss = missingDocs(d, l)
  if (miss.length && !force) throw new LoadError(`Falta${miss.length > 1 ? 'n' : ''} ${listOf(miss.map(docLabel))}.`, miss)
  if (when < l.date) throw new LoadError('La fecha de despacho no puede ser anterior a la de la carga.')
  l.status = 'Despachada'
  l.dispatchedAt = when
  return l
}

/** Marca la carga como entregada: las ventas pendientes de entrega pasan a entregadas. */
export function deliverLoad(d: DB, id: ID, when: string) {
  const l = d.loads.find((x) => x.id === id)
  if (!l) throw new LoadError('La carga ya no existe.')
  if (l.status !== 'Despachada') throw new LoadError('Primero despachá la carga.')
  if (when < (l.dispatchedAt ?? l.date)) throw new LoadError('La fecha de entrega no puede ser anterior al despacho.')
  l.status = 'Entregada'
  l.deliveredAt = when
  for (const s of d.sales) if (l.saleIds.includes(s.id) && s.status === 'Pendiente de entrega') s.status = 'Entregada'
  return l
}

/** Vuelve un paso atrás (entregada → despachada → programada), por si se marcó por error. */
export function undoLoadStatus(d: DB, id: ID) {
  const l = d.loads.find((x) => x.id === id)
  if (!l) return
  if (l.status === 'Entregada') { l.status = 'Despachada'; delete l.deliveredAt }
  else if (l.status === 'Despachada') { l.status = 'Programada'; delete l.dispatchedAt }
  else if (l.status === 'Anulada') l.status = l.deliveredAt ? 'Entregada' : l.dispatchedAt ? 'Despachada' : 'Programada'
}

export function cancelLoad(d: DB, id: ID) {
  const l = d.loads.find((x) => x.id === id)
  if (l) l.status = 'Anulada'
}

/** Borra la carga. Los pagos del flete quedan como anticipo al transportista (o sueltos, si no está cargado). */
export function removeLoad(d: DB, id: ID) {
  const l = d.loads.find((x) => x.id === id)
  d.loads = d.loads.filter((x) => x.id !== id)
  releaseLinks(d, 'load', id, l?.carrierId)
}

/** Totales de un conjunto de cargas. */
export function loadStats(db: DB, loads: Load[]) {
  const live = loads.filter((l) => l.status !== 'Anulada')
  const ours = live.filter((l) => l.freight.payer === 'Nosotros')
  return {
    count: live.length,
    kg: live.reduce((t, l) => t + l.kg, 0),
    freightARS: ours.reduce((t, l) => t + freightARS(l), 0),
    perKg: (() => { const k = ours.reduce((t, l) => t + l.kg, 0); return k ? ours.reduce((t, l) => t + freightARS(l), 0) / k : 0 })(),
    missing: live.filter((l) => missingDocs(db, l).length > 0).length,
    exports: live.filter((l) => isExportLoad(db, l)).length,
  }
}

/** Avisos: cargas que salieron sin papeles, cargas de hoy o mañana con papeles faltantes, cargas atrasadas y fletes a pagar. */
export function logisticsAlerts(db: DB, today: string): Alert[] {
  const out: Alert[] = []
  const gone = db.loads.filter((l) => (l.status === 'Despachada' || l.status === 'Entregada') && diffDays(today, l.dispatchedAt ?? l.date) <= 60 && missingDocs(db, l).length)
  if (gone.length) {
    const l = gone[0]
    out.push({ id: 'load-gone', severity: 'critical', kind: 'logistica', to: '/logistica',
      title: gone.length === 1 ? `La carga ${l.number} salió sin ${listOf(missingDocs(db, l).map(docLabel))}` : `${plural(gone.length, 'carga', 'cargas')} despachadas con papeles faltantes`,
      detail: gone.length === 1 ? `${date(l.dispatchedAt ?? l.date)} · ${l.destination}. Cargá el número y el adjunto.` : gone.slice(0, 3).map((x) => x.number).join(', ') + (gone.length > 3 ? '…' : '') })
  }
  const soon = db.loads.filter((l) => l.status === 'Programada' && l.date <= addDays(today, 1) && missingDocs(db, l).length)
  for (const l of soon.slice(0, 3)) {
    out.push({ id: `load-docs-${l.id}`, severity: 'warning', kind: 'logistica', to: '/logistica',
      title: `Carga ${l.number} ${l.date < today ? `del ${date(l.date)}` : l.date === today ? 'de hoy' : 'de mañana'}: faltan papeles`,
      detail: `${listOf(missingDocs(db, l).map(docLabel))} · ${l.destination}` })
  }
  const late = db.loads.filter((l) => l.status === 'Programada' && l.date < today && !missingDocs(db, l).length)
  if (late.length) out.push({ id: 'load-late', severity: 'info', kind: 'logistica', to: '/logistica', title: `${late.length} carga${late.length > 1 ? 's' : ''} programada${late.length > 1 ? 's' : ''} sin despachar`, detail: `${late.slice(0, 3).map((l) => `${l.number} (${date(l.date)})`).join(', ')}. Si ya salió, marcala como despachada.` })
  const due = db.loads.map((l) => ({ l, due: freightDue(db, l) })).filter((x) => x.due > 0.5 && x.l.status !== 'Programada')
  if (due.length) {
    const ars = due.reduce((t, x) => t + arsOf(x.due, x.l.freight.currency, x.l.freight.fxRate || latestRate(db, today)), 0)
    out.push({ id: 'load-freight', severity: 'info', kind: 'logistica', to: '/logistica', amount: ars, title: `Fletes a pagar: ${formatMoney(ars, 'ARS')}`, detail: `${due.length} carga${due.length > 1 ? 's' : ''}: ${due.slice(0, 3).map((x) => x.l.number).join(', ')}${due.length > 3 ? '…' : ''}` })
  }
  return out
}
