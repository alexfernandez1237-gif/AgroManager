import type { DB, ID, Lot } from './types'
import { crewJobTotal, mvARS, saleTotal, type Index } from './selectors'
import { fieldworkCostsByLot } from '@/lib/fieldwork'
import { laborCostsByLot } from '@/lib/labor'

export interface LotStats {
  lot: Lot
  fieldName: string
  campaignName: string
  productName: string
  costByCategory: Map<string, number>
  cost: number
  costPerHa: number
  harvestedKg: number
  yieldKgHa: number
  expectedKg: number
  costPerKg: number
  estRevenue: number
  margin: number
}

/** Precio promedio de venta de producción propia por producto (ponderado por kg). */
export function ownAvgPrice(db: DB) {
  const m = new Map<ID, { kg: number; amount: number }>()
  for (const s of db.sales) {
    if (s.status === 'Anulada' || s.activity !== 'Producción propia') continue
    const x = m.get(s.productId) ?? { kg: 0, amount: 0 }
    x.kg += s.kg
    x.amount += saleTotal(s)
    m.set(s.productId, x)
  }
  return new Map([...m.entries()].map(([k, v]) => [k, v.kg ? v.amount / v.kg : 0]))
}

export function lotStats(db: DB, idx: Index): LotStats[] {
  const prices = ownAvgPrice(db)
  const costs = new Map<ID, Map<string, number>>()
  const add = (lotId: ID, cat: string, v: number) => {
    const m = costs.get(lotId) ?? new Map<string, number>()
    m.set(cat, (m.get(cat) ?? 0) + v)
    costs.set(lotId, m)
  }
  // Gastos imputados al lote (excluye pagos de jornales: se toman devengados abajo)
  for (const mv of db.movements) {
    if (!mv.lotId || mv.type !== 'egreso' || mv.link?.kind === 'crewJob' || mv.link?.kind === 'settlement' || mv.link?.kind === 'advance') continue
    add(mv.lotId, idx.byId.category.get(mv.categoryId)?.name ?? 'Otros', mvARS(mv))
  }
  for (const j of db.crewJobs) if (j.lotId) add(j.lotId, 'Mano de obra y cuadrillas', crewJobTotal(j))
  // Labores de contratistas e insumos usados (desde la versión 7)
  for (const [lotId, cats] of fieldworkCostsByLot(db)) for (const [cat, v] of cats) add(lotId, cat, v)
  // Sueldos liquidados imputados a un lote o prorrateados en la campaña (desde la versión 8)
  for (const [lotId, cats] of laborCostsByLot(db)) for (const [cat, v] of cats) add(lotId, cat, v)
  const harvested = new Map<ID, number>()
  for (const h of db.harvests) harvested.set(h.lotId, (harvested.get(h.lotId) ?? 0) + h.kg)

  return db.lots.map((lot) => {
    const byCat = costs.get(lot.id) ?? new Map()
    const cost = [...byCat.values()].reduce((s, v) => s + v, 0)
    const hk = harvested.get(lot.id) ?? 0
    const expectedKg = lot.hectares * lot.expectedYieldKgHa
    const p = idx.byId.product.get(lot.productId)
    const estRevenue = (hk || expectedKg) * (prices.get(lot.productId) ?? 0)
    return {
      lot,
      fieldName: idx.byId.field.get(lot.fieldId)?.name ?? '—',
      campaignName: idx.byId.campaign.get(lot.campaignId)?.name ?? '—',
      productName: p ? `${p.name} ${p.variety}` : '—',
      costByCategory: byCat,
      cost,
      costPerHa: lot.hectares ? cost / lot.hectares : 0,
      harvestedKg: hk,
      yieldKgHa: lot.hectares ? hk / lot.hectares : 0,
      expectedKg,
      costPerKg: hk ? cost / hk : expectedKg ? cost / expectedKg : 0,
      estRevenue,
      margin: estRevenue - cost,
    }
  })
}
