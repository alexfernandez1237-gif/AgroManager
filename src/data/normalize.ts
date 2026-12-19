/**
 * Normalización: completa valores por defecto sin borrar los datos ni los
 * cambios que el usuario haya hecho. Cada paso es idempotente.
 */
import type { DB, Field, Lot } from './types.ts'

const DEFAULT_LOCATION = { lat: -39.505, lng: -62.685, label: 'Pedro Luro, Villarino (Bs. As.)' }

// Centros de ejemplo (ficticios) para los campos de la demo.
const DEMO_CENTERS: Record<string, [number, number]> = {
  'f-esp': [-39.478, -62.712],
  'f-tri': [-39.262, -62.598],
  'f-sjv': [-39.392, -62.632],
}

const M_PER_DEG_LAT = 111_320
const mPerDegLng = (lat: number) => 111_320 * Math.cos((lat * Math.PI) / 180)

/** Rectángulo de un campo (de forma aproximada) a partir de su superficie. */
export function fieldBox(f: Field): { n: number; s: number; w: number; e: number } | null {
  if (!f.center) return null
  const [lat, lng] = f.center
  const heightM = Math.sqrt(f.hectares * 10_000 / 1.25) // proporción 1.25 : 1
  const widthM = heightM * 1.25
  const dLat = heightM / 2 / M_PER_DEG_LAT
  const dLng = widthM / 2 / mPerDegLng(lat)
  return { n: lat + dLat, s: lat - dLat, w: lng - dLng, e: lng + dLng }
}

/** Genera contornos rectangulares de ejemplo para los lotes de un campo (franjas según superficie). */
export function stripLots(f: Field, lots: Lot[]): Map<string, [number, number][]> {
  const out = new Map<string, [number, number][]>()
  const box = fieldBox(f)
  if (!box) return out
  const byCampaign = new Map<string, Lot[]>()
  for (const l of lots) byCampaign.set(l.campaignId, [...(byCampaign.get(l.campaignId) ?? []), l])
  for (const group of byCampaign.values()) {
    let x = box.w
    const width = box.e - box.w
    for (const l of group) {
      const w = (l.hectares / f.hectares) * width
      out.set(l.id, [[box.n, x], [box.n, x + w], [box.s, x + w], [box.s, x]])
      x += w
    }
  }
  return out
}

/** Ajustes idempotentes que se aplican siempre después de las migraciones versionadas. */
export function normalize(db: DB): DB {
  const next = { ...db, settings: { ...db.settings } }
  if (!next.settings.location) next.settings.location = DEFAULT_LOCATION
  // Los precios de referencia de ejemplo ya no se usan: se borran de los datos guardados.
  if ('refPrices' in next.settings) delete (next.settings as Record<string, unknown>).refPrices
  if (!next.settings.fiscal) next.settings.fiscal = { ivaCondition: 'Responsable Inscripto', ptoVta: 1, iibb: '', startDate: '' }
  if (!next.invoices) next.invoices = []
  // Alícuota sugerida para frutas y hortalizas frescas: 10,5 % (verificar con el contador)
  next.products = db.products.map((p) => (p.ivaRate !== undefined ? p : { ...p, ivaRate: 10.5 }))
  // Condición IVA de ejemplo para la demo: sociedades (CUIT 30-) como RI, personas (20-) como monotributo
  const demo = (x: DB['clients'][number]) => (x.ivaCondition || !/^(cl|pr)-/.test(x.id) ? x : { ...x, ivaCondition: x.cuit.startsWith('30') ? 'Responsable Inscripto' as const : 'Monotributo' as const })
  next.clients = db.clients.map(demo)
  next.suppliers = db.suppliers.map(demo)
  next.fields = db.fields.map((f) => (f.center || !DEMO_CENTERS[f.id] ? f : { ...f, center: DEMO_CENTERS[f.id] }))
  // Contornos de ejemplo sólo para lotes de la demo que todavía no tienen uno
  const lots = [...db.lots]
  for (const f of next.fields) {
    const own = lots.filter((l) => l.fieldId === f.id && l.id.startsWith('lt-'))
    if (!own.some((l) => !l.coords)) continue
    const geo = stripLots(f, own)
    for (let i = 0; i < lots.length; i++) if (!lots[i].coords && geo.has(lots[i].id)) lots[i] = { ...lots[i], coords: geo.get(lots[i].id) }
  }
  next.lots = lots
  renameDemo(next)
  uniqueIds(next)
  return next
}

/**
 * Cada registro tiene que tener un id propio (la sincronización y el registro de actividad trabajan por id).
 * Versiones anteriores de la demo repetían algunos ids de precios de mercado: a la segunda aparición se le pone otro.
 */
export function uniqueIds(db: DB): DB {
  const rec = db as unknown as Record<string, unknown>
  for (const [k, v] of Object.entries(rec)) {
    if (!Array.isArray(v) || !v.length || typeof (v[0] as { id?: unknown })?.id !== 'string') continue
    const seen = new Set<string>()
    let fixed: { id: string }[] | null = null
    v.forEach((r: { id: string }, i) => {
      if (!seen.has(r.id)) { seen.add(r.id); return }
      let n = 2
      while (seen.has(`${r.id}-${n}`)) n++
      seen.add(`${r.id}-${n}`)
      fixed ??= [...v]
      fixed[i] = { ...r, id: `${r.id}-${n}` }
    })
    if (fixed) rec[k] = fixed
  }
  return db
}

/**
 * Completa moneda y unidad que falten en registros nuevos (red de seguridad para
 * formularios): un movimiento siempre está en la moneda de su cuenta.
 */
export function fillDefaults(d: DB): void {
  const cur = new Map(d.accounts.map((a) => [a.id, a.currency]))
  for (const m of d.movements) {
    const c = cur.get(m.accountId) ?? 'ARS'
    if (m.currency !== c) m.currency = c
  }
  for (const x of [...d.sales, ...d.purchases]) {
    if (!x.currency) x.currency = 'ARS'
    if (!x.unit) { x.unit = 'kg'; x.unitKg = 1 }
  }
}

/** La demo es de Cebollas Tiziano: carga Alex Fernandez y el dueño, Cristian Blanco, mira. Actualiza la demo guardada con nombres anteriores. */
function renameDemo(db: DB) {
  if (db.settings.companyName === 'Agropecuaria Los Álamos (demo)') db.settings.companyName = 'Cebollas Tiziano'
  if (db.settings.companyName !== 'Cebollas Tiziano') return
  // Los nombres de la demo ya no llevan "(demo)": el dueño los lee en su resumen.
  const plain = (n: string) => n.replace(/ \(demo\)$/, '')
  if (db.waterRights.some((w) => w.consortium === 'Consorcio de riego del valle (demo)')) db.waterRights = db.waterRights.map((w) => (w.consortium === 'Consorcio de riego del valle (demo)' ? { ...w, consortium: 'CORFO Río Colorado' } : w))
  if (db.suppliers.some((x) => x.id === 'pr-ctr' && x.name.endsWith(' (demo)'))) db.suppliers = db.suppliers.map((x) => (x.id === 'pr-ctr' ? { ...x, name: plain(x.name) } : x))
  if (db.clients.some((x) => x.id === 'cl-bra' && x.name.endsWith(' (demo)'))) db.clients = db.clients.map((x) => (x.id === 'cl-bra' ? { ...x, name: plain(x.name) } : x))
  const byId: Record<string, { name: string; email: string; from: string[] }> = {
    'u-1': { name: 'Alex Fernandez', email: 'alex@tiziano-demo.com.ar', from: ['Martín Ferreyra', 'Cristian Blanco'] },
    'u-5': { name: 'Cristian Blanco (dueño)', email: 'cristian@tiziano-demo.com.ar', from: ['Ricardo Ferreyra (dueño)', 'Ricardo Ferreyra (contador)'] },
  }
  const renamed = new Map<string, string>()
  db.users = db.users.map((u) => {
    const to = byId[u.id]
    if (!to || !to.from.includes(u.name) || !/demo/.test(u.email)) return /agro-demo/.test(u.email) ? { ...u, email: u.email.replace('agro-demo', 'tiziano-demo') } : u
    renamed.set(u.name, to.name)
    return { ...u, name: to.name, email: to.email }
  })
  // Textos viejos de la actividad de la demo.
  if (db.changeLog?.some((c) => c.summary?.endsWith(' nueva y movimiento nuevo'))) db.changeLog = db.changeLog.map((c) => (c.summary?.endsWith(' nueva y movimiento nuevo') ? { ...c, summary: c.summary.replace(' nueva y movimiento nuevo', ' nueva, con su cobro') } : c))
  if (renamed.size && db.changeLog) db.changeLog = db.changeLog.map((c) => (renamed.has(c.userName) ? { ...c, userName: renamed.get(c.userName)! } : c))
}
