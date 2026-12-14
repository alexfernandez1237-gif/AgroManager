/**
 * Detección de registros repetidos: cuando el guardado parece no haber andado (o se toca dos veces),
 * es fácil cargar la misma venta, compra o movimiento otra vez. Se avisa, no se bloquea.
 */
import type { DB, ID, Movement, Purchase, Sale } from '@/data/types'
import { diffDays } from '@/lib/format'

const near = (a: string, b: string, days: number) => Math.abs(diffDays(a, b)) <= days

/**
 * Venta del mismo cliente y producto, el mismo día, con los mismos kilos y precio. Dos camiones iguales
 * al mismo cliente pueden ser reales: por eso solo se avisa (y el aviso dice cuántas hay).
 */
export function duplicateSales(db: DB, s: { clientId: ID; productId: ID; kg: number; pricePerKg: number; date: string }): Sale[] {
  if (!(s.kg > 0) || !s.date) return []
  return db.sales.filter((x) => x.status !== 'Anulada' && x.clientId === s.clientId && x.productId === s.productId && Math.abs(x.kg - s.kg) < 0.5 && Math.abs(x.pricePerKg - s.pricePerKg) < 0.005 && x.date === s.date)
}

/** Compra al mismo proveedor y del mismo producto, con los mismos kilos, en el día o el anterior/siguiente. */
export function duplicatePurchase(db: DB, p: { supplierId: ID; productId: ID; kg: number; date: string }): Purchase | undefined {
  if (!(p.kg > 0) || !p.date) return
  return db.purchases.find((x) => x.supplierId === p.supplierId && x.productId === p.productId && Math.abs(x.kg - p.kg) < 0.5 && near(x.date, p.date, 1))
}

/** Movimiento del mismo tipo, cuenta e importe, el mismo día, y del mismo cliente/proveedor u operación si los tiene. */
export function duplicateMovement(db: DB, m: { type: Movement['type']; accountId: ID; amount: number; date: string; partyId?: ID; linkId?: ID }): Movement | undefined {
  if (!(m.amount > 0) || !m.date) return
  return db.movements.find((x) => x.type === m.type && x.accountId === m.accountId && Math.abs(x.amount - m.amount) < 0.005 && x.date === m.date && !x.reversal
    && (!m.partyId || !x.partyId || x.partyId === m.partyId) && (!m.linkId || !x.link || x.link.id === m.linkId))
}
