/** Fase 8: ganadería básica — existencias, validaciones, ventas con kilos y precio, indicadores y migración v12. */
import { describe, expect, it } from 'vitest'
import { createSeed } from '../data/seed'
import { migrateTo, type RawData } from '../data/migrations'
import type { DB } from '../data/types'
import { applyOnAccount, onAccountOf } from './commercial'
import { headsLabel, herdAlerts, herdBalance, HerdError, herdSettled, herdStats, herdStock, herdTotal, herdTotals, removeHerdMove, saveHerdMove, type HerdInput } from './herd'

const TODAY = '2026-12-10'
const demo = createSeed(TODAY)
const base = (): DB => Object.assign(structuredClone(demo), { herdMoves: [], movements: [] })
const mv = (x: Partial<HerdInput> & Pick<HerdInput, 'date' | 'kind' | 'category' | 'heads'>): HerdInput => ({ fieldId: 'f-esp', notes: '', ...x })
const err = (fn: () => unknown) => { try { fn(); return '' } catch (e) { expect(e).toBeInstanceOf(HerdError); return (e as Error).message } }

describe('rodeo', () => {
  it('existencias por campo y categoría con altas, bajas, traslados y cambios de categoría', () => {
    const d = base()
    saveHerdMove(d, mv({ date: '2026-01-01', kind: 'Existencia inicial', category: 'Vacas', heads: 100 }))
    saveHerdMove(d, mv({ date: '2026-01-01', kind: 'Existencia inicial', category: 'Terneros', heads: 40 }))
    saveHerdMove(d, mv({ date: '2026-03-01', kind: 'Cambio de categoría', category: 'Terneros', toCategory: 'Novillitos', heads: 38 }))
    saveHerdMove(d, mv({ date: '2026-03-05', kind: 'Traslado', category: 'Novillitos', toFieldId: 'f-tri', heads: 30 }))
    saveHerdMove(d, mv({ date: '2026-04-01', kind: 'Muerte', category: 'Vacas', heads: 2, cause: 'Parto' }))
    saveHerdMove(d, mv({ date: '2026-09-01', kind: 'Nacimiento', category: 'Terneras', heads: 45 }))
    const t = herdTotals(d)
    expect(t.total).toBe(98 + 2 + 8 + 30 + 45)
    expect(t.grid.get('f-esp')!.get('Novillitos')).toBe(8)
    expect(t.grid.get('f-tri')!.get('Novillitos')).toBe(30)
    expect(t.byCategory.get('Terneros')).toBe(2)
    // Hasta una fecha.
    expect(herdTotals(d, '2026-02-28').total).toBe(140)
    expect(d.herdMoves[0].number).toBe('H-0001')
  })

  it('nunca deja cabezas negativas, tampoco al editar o borrar algo anterior', () => {
    const d = base()
    const ini = saveHerdMove(d, mv({ date: '2026-01-01', kind: 'Existencia inicial', category: 'Vacas', heads: 10 }))
    expect(err(() => saveHerdMove(d, mv({ date: '2026-02-01', kind: 'Muerte', category: 'Vacas', heads: 11 })))).toBe('En La Esperanza hay 10 vacas al 01/02/2026: no alcanza para 11 vacas.')
    expect(err(() => saveHerdMove(d, mv({ date: '2025-12-01', kind: 'Muerte', category: 'Vacas', heads: 1 })))).toMatch(/hay 0 vacas/)
    saveHerdMove(d, mv({ date: '2026-02-01', kind: 'Muerte', category: 'Vacas', heads: 4 }))
    expect(err(() => saveHerdMove(d, { ...mv({ date: '2026-01-01', kind: 'Existencia inicial', category: 'Vacas', heads: 3 }), id: ini.id }))).toMatch(/faltarían vacas en La Esperanza/)
    expect(err(() => removeHerdMove(d, ini.id))).toMatch(/No se puede borrar/)
    expect(headsLabel(1, 'Vacas')).toBe('1 vaca')
    expect(headsLabel(1, 'Toros')).toBe('1 toro')
  })

  it('validaciones con mensajes claros', () => {
    const d = base()
    saveHerdMove(d, mv({ date: '2026-01-01', kind: 'Existencia inicial', category: 'Novillos', heads: 20 }))
    expect(err(() => saveHerdMove(d, mv({ date: '2026-02-01', kind: 'Nacimiento', category: 'Terneros', heads: 2.5 })))).toMatch(/número entero/)
    expect(err(() => saveHerdMove(d, mv({ date: '2026-02-01', kind: 'Traslado', category: 'Novillos', heads: 2, toFieldId: 'f-esp' })))).toMatch(/tiene que ser otro/)
    expect(err(() => saveHerdMove(d, mv({ date: '2026-02-01', kind: 'Cambio de categoría', category: 'Novillos', heads: 2 })))).toMatch(/categoría nueva/)
    expect(err(() => saveHerdMove(d, mv({ date: '2026-02-01', kind: 'Venta', category: 'Novillos', heads: 10, pricePerKg: 3000 })))).toMatch(/kilos/)
    expect(err(() => saveHerdMove(d, mv({ date: '2026-02-01', kind: 'Venta', category: 'Novillos', heads: 10, kg: 250, pricePerKg: 3000 })))).toMatch(/25 kg por cabeza no parece correcto/)
    expect(err(() => saveHerdMove(d, mv({ date: '2026-02-01', kind: 'Venta', category: 'Novillos', heads: 10, kg: 4300 })))).toMatch(/precio/)
    expect(err(() => saveHerdMove(d, mv({ date: '2026-02-01', kind: 'Venta', category: 'Novillos', heads: 10, kg: 4300, pricePerKg: 2, currency: 'USD' })))).toMatch(/tipo de cambio/)
    expect(err(() => saveHerdMove(d, mv({ date: '2026-02-01', kind: 'Venta', category: 'Novillos', heads: 10, kg: 4300, pricePerKg: 3000, commissionPct: 30 })))).toMatch(/comisión/)
  })

  it('editar una venta: los cobros siguen al cliente nuevo; si deja de ser venta, quedan a cuenta', () => {
    const d = base()
    saveHerdMove(d, mv({ date: '2026-01-01', kind: 'Existencia inicial', category: 'Novillos', heads: 20 }))
    const x = mv({ date: '2026-05-01', kind: 'Venta', category: 'Novillos', heads: 10, kg: 4_300, pricePerKg: 3_000, partyId: 'cl-fri' })
    const v = saveHerdMove(d, x)
    d.movements.push({ id: 'c1', number: 'M-1', type: 'ingreso', date: '2026-06-01', amount: 1_000_000, currency: 'ARS', categoryId: 'c-hac', activity: 'Ganadería', accountId: 'a-nac', method: 'Transferencia', description: '', receipt: '', notes: '', partyId: 'cl-fri', link: { kind: 'herd', id: v.id }, createdAt: '' })
    saveHerdMove(d, { ...x, id: v.id, partyId: 'cl-cgm' })
    expect(d.movements[0]).toMatchObject({ partyId: 'cl-cgm', link: { kind: 'herd', id: v.id } })
    saveHerdMove(d, { ...x, id: v.id, kind: 'Muerte', partyId: undefined, kg: undefined, pricePerKg: undefined })
    expect(d.movements[0]).toMatchObject({ partyId: 'cl-cgm', link: { kind: 'onAccount', id: 'cl-cgm' } })
  })

  it('venta: total con comisión, cobrado y saldo; compra suma la comisión', () => {
    const d = base()
    saveHerdMove(d, mv({ date: '2026-01-01', kind: 'Existencia inicial', category: 'Novillos', heads: 20 }))
    const v = saveHerdMove(d, mv({ date: '2026-05-01', kind: 'Venta', category: 'Novillos', heads: 10, kg: 4_300, pricePerKg: 3_000, commissionPct: 4, partyId: 'cl-fri', dueDate: '2026-06-01' }))
    expect(herdTotal(v)).toBe(12_384_000) // 12.900.000 − 4 %
    d.movements.push({ id: 'c1', number: 'M-1', type: 'ingreso', date: '2026-06-01', amount: 10_000_000, currency: 'ARS', categoryId: 'c-hac', activity: 'Ganadería', accountId: 'a-nac', method: 'Transferencia', description: '', receipt: '', notes: '', link: { kind: 'herd', id: v.id }, createdAt: '' })
    expect(herdSettled(d, v)).toBe(10_000_000)
    expect(herdBalance(d, v)).toBe(2_384_000)
    expect(herdAlerts(d, TODAY).find((a) => a.id === 'herd-Venta')?.amount).toBe(2_384_000)
    const c = saveHerdMove(d, mv({ date: '2026-05-02', kind: 'Compra', category: 'Toros', heads: 1, kg: 750, pricePerKg: 4_000, commissionPct: 2 }))
    expect(herdTotal(c)).toBe(3_060_000)
    // Borrar la venta deja el cobro a cuenta del cliente; sin cliente, como movimiento suelto.
    removeHerdMove(d, v.id)
    expect(d.movements[0]).toMatchObject({ link: { kind: 'onAccount', id: 'cl-fri' }, partyId: 'cl-fri' })
    // ese saldo a favor se imputa a otra venta de hacienda del mismo cliente; lo que sobra sigue a cuenta
    const v2 = saveHerdMove(d, mv({ date: '2026-06-10', kind: 'Venta', category: 'Novillos', heads: 5, kg: 2_000, pricePerKg: 3_000, partyId: 'cl-fri' }))
    expect(applyOnAccount(d, 'c1', v2.id)).toEqual({ applied: 6_000_000, rest: 4_000_000 })
    expect(herdBalance(d, v2)).toBe(0)
    expect(onAccountOf(d, 'cl-fri').map((x) => x.amount)).toEqual([4_000_000])
    d.movements.push({ ...d.movements[0], id: 'p1', type: 'egreso', amount: 1_000_000, link: { kind: 'herd', id: c.id }, partyId: undefined })
    removeHerdMove(d, c.id)
    expect(d.movements.find((x) => x.id === 'p1')!.link).toBeUndefined()
  })

  it('indicadores del período: nacimientos, mortandad, kilos y precio promedio', () => {
    const d = base()
    saveHerdMove(d, mv({ date: '2025-12-01', kind: 'Existencia inicial', category: 'Vacas', heads: 100 }))
    saveHerdMove(d, mv({ date: '2026-09-01', kind: 'Nacimiento', category: 'Terneros', heads: 50 }))
    saveHerdMove(d, mv({ date: '2026-10-01', kind: 'Muerte', category: 'Terneros', heads: 3 }))
    saveHerdMove(d, mv({ date: '2026-11-01', kind: 'Venta', category: 'Vacas', heads: 10, kg: 4_500, pricePerKg: 2_000, commissionPct: 4 }))
    const s = herdStats(d, '2026-01-01', '2026-12-31')
    expect(s.births).toBe(50)
    expect(s.deaths).toBe(3)
    expect(s.mortality).toBeCloseTo(3 / 150)
    expect(s.salesKg).toBe(4_500)
    expect(s.perHead).toBe(450)
    expect(s.perKg).toBe(2_000)
    expect(s.salesARS).toBe(8_640_000)
  })
})

describe('demo y migración v12', () => {
  it('la demo trae un rodeo coherente, con ventas cobradas y una a cobrar', () => {
    const t = herdTotals(demo)
    expect(t.total).toBeGreaterThan(200)
    for (const n of herdStock(demo).values()) expect(n).toBeGreaterThanOrEqual(0)
    const sales = demo.herdMoves.filter((m) => m.kind === 'Venta')
    expect(sales.length).toBe(3)
    expect(sales.filter((m) => herdBalance(demo, m) > 0)).toHaveLength(1)
    expect(demo.settings.businessRoles).toContain('ganadero')
  })

  it('bajar a v11 quita la hacienda y deja los cobros como movimientos de "Otros productos"', () => {
    const down = migrateTo(structuredClone(demo) as unknown as RawData, 11).data
    expect(down.herdMoves).toBeUndefined()
    const movs = down.movements as { link?: { kind: string }; activity: string }[]
    expect(movs).toHaveLength(demo.movements.length)
    expect(movs.some((m) => m.link?.kind === 'herd' || m.activity === 'Ganadería')).toBe(false)
    expect(migrateTo(down, 12).data.herdMoves).toEqual([])
  })
})
