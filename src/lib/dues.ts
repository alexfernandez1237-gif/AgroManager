/**
 * Vencimientos completos: los de selectors (ventas, compras, personal, arrendamientos, canon)
 * más hacienda y fletes, que viven en sus propios módulos.
 */
import { arsOf, latestRate, upcomingDues, type Due, type Index } from '@/data/selectors'
import type { DB } from '@/data/types'
import { addDays } from '@/lib/format'
import { herdBalance } from '@/lib/herd'
import { freightDue } from '@/lib/logistics'

/** Días que se dan para pagar un flete desde la fecha de la carga (igual que en la proyección de caja). */
export const FREIGHT_DAYS = 15

export function allDues(db: DB, idx: Index, today: string): Due[] {
  const out = upcomingDues(db, idx, today)
  const rate = latestRate(db, today)
  for (const m of db.herdMoves) {
    if (m.kind !== 'Venta' && m.kind !== 'Compra') continue
    const b = herdBalance(db, m)
    if (b <= 0.5) continue
    const sale = m.kind === 'Venta'
    const party = m.partyId ? (sale ? idx.byId.client.get(m.partyId) ?? idx.byId.supplier.get(m.partyId) : idx.byId.supplier.get(m.partyId) ?? idx.byId.client.get(m.partyId)) : undefined
    const dueDate = m.dueDate || m.date
    out.push({ id: `h-${m.id}`, kind: sale ? 'cobro' : 'pago', refId: m.id, number: m.number, party: party?.name ?? '—', partyId: m.partyId, dueDate, balance: arsOf(b, m.currency ?? 'ARS', m.fxRate || rate), overdue: dueDate < today, what: sale ? 'Venta de hacienda' : 'Compra de hacienda', to: '/produccion/ganaderia' })
  }
  for (const l of db.loads) {
    if (l.status === 'Programada') continue
    const b = freightDue(db, l)
    if (b <= 0.5) continue
    const dueDate = addDays(l.date, FREIGHT_DAYS)
    out.push({ id: `f-${l.id}`, kind: 'pago', refId: l.id, number: l.number, party: (l.carrierId && idx.byId.supplier.get(l.carrierId)?.name) || l.carrier || 'Transportista', partyId: l.carrierId, dueDate, balance: arsOf(b, l.freight.currency, l.freight.fxRate || rate), overdue: dueDate < today, what: 'Flete de la carga', to: '/logistica' })
  }
  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate))
}
