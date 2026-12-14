import { describe, expect, it } from 'vitest'
import { createSeed } from '../data/seed'
import { duplicateMovement, duplicatePurchase, duplicateSales } from './duplicates'
import { addDays } from './format'

const db = createSeed('2026-12-10')

describe('registros repetidos', () => {
  it('encuentra ventas iguales del mismo día', () => {
    const s = db.sales.find((x) => x.status !== 'Anulada')!
    expect(duplicateSales(db, s).map((x) => x.id)).toContain(s.id)
    expect(duplicateSales(db, { ...s, date: addDays(s.date, 1) }).map((x) => x.id)).not.toContain(s.id)
    expect(duplicateSales(db, { ...s, pricePerKg: s.pricePerKg + 1 }).map((x) => x.id)).not.toContain(s.id)
  })
  it('encuentra una compra igual', () => {
    const p = db.purchases[0]
    expect(duplicatePurchase(db, p)?.id).toBe(db.purchases.find((x) => x.supplierId === p.supplierId && x.productId === p.productId && x.kg === p.kg && Math.abs(new Date(x.date).getTime() - new Date(p.date).getTime()) <= 86_400_000)!.id)
    expect(duplicatePurchase(db, { ...p, supplierId: 'otro' })).toBeUndefined()
  })
  it('encuentra un movimiento igual del mismo día', () => {
    const m = db.movements.find((x) => !x.reversal && x.amount > 0)!
    expect(duplicateMovement(db, { ...m, linkId: m.link?.id })).toBeDefined()
    expect(duplicateMovement(db, { ...m, date: addDays(m.date, 1), amount: m.amount + 1 })).toBeUndefined()
    expect(duplicateMovement(db, { ...m, amount: 0 })).toBeUndefined()
  })
})
