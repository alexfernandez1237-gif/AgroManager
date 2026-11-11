/**
 * Migraciones livianas: completan campos nuevos sin borrar los datos ni los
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

export function migrate(db: DB): DB {
  const next = { ...db, settings: { ...db.settings } }
  if (!next.settings.location) next.settings.location = DEFAULT_LOCATION
  if (!next.settings.refPrices) {
    // Ejemplos para mostrar la función: reemplazar por una fuente real (p. ej. Mercado Central).
    const ex = (productId: string, price: number, daysAgo: number) => {
      const d = new Date(); d.setDate(d.getDate() - daysAgo)
      return { id: `rp-${productId}-${daysAgo}`, productId, price, date: d.toISOString().slice(0, 10), source: 'Ejemplo — reemplazar por fuente real' }
    }
    next.settings.refPrices = [ex('p-val', 520, 3), ex('p-mor', 660, 3), ex('p-pap', 450, 6)]
  }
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
  return next
}
