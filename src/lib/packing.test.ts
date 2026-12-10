/** Fase 6: galpón de empaque — rendimiento, descarte y merma, stock, trazabilidad y migración v10. */
import { describe, expect, it } from 'vitest'
import { createSeed } from '../data/seed'
import { stockLevels } from '../data/selectors'
import { migrateTo, type RawData } from '../data/migrations'
import type { DB, Purchase, Sale } from '../data/types'
import { allocate, lineSold, openLines, originInfo, packAlerts, packedKg, packStats, packYield, PackError, removePackRun, runSales, savePackRun, shrinkKg, suggestLines, traceSale, type PackInput } from './packing'

const TODAY = '2026-12-10'
const demo = createSeed(TODAY)

function base(): DB {
  const d = structuredClone(demo)
  Object.assign(d, { movements: [], purchases: [], sales: [], adjustments: [], harvests: [], packRuns: [], invoices: [], cheques: [] })
  // 30.000 kg de cebolla en el galpón de acopio, comprados a Ferraro con RENSPA
  d.purchases.push({ id: 'p1', number: 'C-0001', date: '2026-11-01', supplierId: 'pr-fer', productId: 'p-val', locationId: 'l-aco', kg: 30_000, pricePerKg: 300, freight: 0, extraCosts: 0, dueDate: '2026-12-01', notes: '', createdAt: '', currency: 'ARS', unit: 'kg', unitKg: 1, origin: { renspa: '06.876.0.01234/00', place: 'Chacra Los Álamos' } } as Purchase)
  return d
}
const input = (x: Partial<PackInput> = {}): PackInput => ({
  date: '2026-11-05', productId: 'p-val', fromLocationId: 'l-aco', locationId: 'l-emp', kgIn: 10_000, origin: { kind: 'purchase', purchaseId: 'p1' },
  lines: [
    { caliber: 'Calibre 3', quality: 'Primera', market: 'Exportación', unit: 'bolsa25', unitKg: 25, units: 200 }, // 5.000 kg
    { caliber: 'Calibre 2', quality: 'Primera', market: 'Mercado interno', unit: 'bolsa20', unitKg: 20, units: 150 }, // 3.000 kg
  ],
  discardKg: 1_200, notes: '', ...x,
})
const sale = (x: Partial<Sale> = {}): Sale => ({
  id: 's1', number: 'V-0001', date: '2026-11-08', clientId: 'cl-bra', productId: 'p-val', locationId: 'l-emp', kg: 4_000, pricePerKg: 0.5, expenses: 0,
  activity: 'Reventa de cebolla', status: 'Entregada', dueDate: '2026-11-30', notes: '', createdAt: '', currency: 'USD', fxRate: 1000, unit: 'bolsa25', unitKg: 25, saleType: 'Exportación', ...x,
})
const at = (d: DB, loc: string) => Math.round(stockLevels(d).get(`p-val|${loc}`) ?? 0)

describe('rendimiento de empaque', () => {
  it('empacado, descarte, merma y % aprovechable', () => {
    const d = base()
    const r = savePackRun(d, input())
    expect(r.number).toBe('E-0001')
    expect(packedKg(r)).toBe(8_000)
    expect(shrinkKg(r)).toBe(800) // 10.000 − 8.000 − 1.200
    expect(packYield(r)).toBeCloseTo(0.8)
  })
  it('mueve el stock: lo empacado pasa al galpón; descarte y merma salen del origen', () => {
    const d = base()
    savePackRun(d, input())
    expect(at(d, 'l-aco')).toBe(20_000)
    expect(at(d, 'l-emp')).toBe(8_000)
    expect(d.adjustments.filter((a) => a.ref?.kind === 'pack').map((a) => a.kind).sort()).toEqual(['descarte', 'merma', 'traslado', 'traslado'])
  })
  it('si se empaca en el mismo galpón, sólo bajan el descarte y la merma', () => {
    const d = base()
    savePackRun(d, input({ fromLocationId: 'l-aco', locationId: 'l-aco' }))
    expect(at(d, 'l-aco')).toBe(28_000)
  })
  it('al editar se regeneran los movimientos (no se duplican)', () => {
    const d = base()
    const r = savePackRun(d, input())
    savePackRun(d, { ...input({ discardKg: 2_000 }), id: r.id, lines: r.lines.map((l) => ({ ...l })) })
    expect(d.packRuns).toHaveLength(1)
    expect(at(d, 'l-aco')).toBe(20_000)
    expect(shrinkKg(d.packRuns[0])).toBe(0)
  })
})

describe('validaciones', () => {
  it('no se puede empacar más de lo que entró ni más de lo que hay', () => {
    const d = base()
    expect(() => savePackRun(d, input({ discardKg: 3_000 }))).toThrow(/supera lo que entró/)
    expect(() => savePackRun(d, input({ kgIn: 40_000 }))).toThrow(/no alcanza/)
    expect(() => savePackRun(d, input({ lines: [] }))).toThrow(/al menos un calibre/)
    expect(() => savePackRun(d, input({ locationId: 'nada' }))).toThrow(/galpón/)
    expect(() => savePackRun(d, input({ date: '2026-10-01' }))).toThrow(/anterior a la compra/)
    expect(() => savePackRun(d, input({ origin: { kind: 'other', producer: ' ' } }))).toThrow(PackError)
    expect(() => savePackRun(d, input({ origin: { kind: 'lot', lotId: 'lt-4' } }))).toThrow(/es de/) // zapallo
  })
  it('lo ya vendido de un renglón no se puede achicar ni borrar', () => {
    const d = base()
    const r = savePackRun(d, input())
    d.sales.push(sale({ packLines: [{ lineId: r.lines[0].id, kg: 4_000 }] }))
    const lines = r.lines.map((l) => ({ ...l }))
    expect(() => savePackRun(d, { ...input(), id: r.id, lines: [{ ...lines[0], units: 100 }, lines[1]] })).toThrow(/ya se vendieron/)
    expect(() => savePackRun(d, { ...input(), id: r.id, lines: [lines[1]] })).toThrow(/no se puede borrar/)
  })
})

describe('trazabilidad', () => {
  it('la venta sabe de qué partida, calibre y productor (con RENSPA) salió', () => {
    const d = base()
    const r = savePackRun(d, input())
    d.sales.push(sale({ packLines: [{ lineId: r.lines[0].id, kg: 4_000 }] }))
    const t = traceSale(d, d.sales[0])
    expect(t).toHaveLength(1)
    expect(t[0].run.number).toBe('E-0001')
    expect(t[0].line.caliber).toBe('Calibre 3')
    expect(t[0].origin).toMatchObject({ producer: 'Hnos. Ferraro — Productores', renspa: '06.876.0.01234/00', place: 'Chacra Los Álamos' })
    expect(runSales(d, r).map((x) => [x.sale.number, x.kg])).toEqual([['V-0001', 4_000]])
  })
  it('lote propio: RENSPA del establecimiento y fechas de cosecha', () => {
    const o = originInfo(demo, { kind: 'lot', lotId: 'lt-3' })
    expect(o.kind).toBe('lot')
    expect(o.renspa).toBeTruthy()
    expect(o.harvest!.from <= o.harvest!.to).toBe(true)
    expect(o.producer).toBe(demo.settings.companyName)
  })
  it('lo que queda sin vender y la propuesta automática por destino (el más viejo primero)', () => {
    const d = base()
    const r = savePackRun(d, input())
    d.sales.push(sale({ packLines: [{ lineId: r.lines[0].id, kg: 4_000 }] }))
    expect(lineSold(d).get(r.lines[0].id)).toBe(4_000)
    const open = openLines(d, { productId: 'p-val', locationId: 'l-emp' })
    expect(open.map((l) => [l.line.caliber, l.remaining])).toEqual([['Calibre 3', 1_000], ['Calibre 2', 3_000]])
    const picked = suggestLines(open, 2_500, 'Exportación')
    expect(allocate(picked, 2_500)).toEqual([{ lineId: r.lines[0].id, kg: 1_000 }, { lineId: r.lines[1].id, kg: 1_500 }])
    // al editar la venta, sus propios kilos vuelven a estar disponibles
    expect(openLines(d, { excludeSaleId: 's1' })[0].remaining).toBe(5_000)
  })
  it('borrar la partida devuelve el stock y desvincula las ventas', () => {
    const d = base()
    const r = savePackRun(d, input())
    d.sales.push(sale({ packLines: [{ lineId: r.lines[0].id, kg: 4_000 }] }))
    removePackRun(d, r.id)
    expect(d.packRuns).toHaveLength(0)
    expect(d.sales[0].packLines).toBeUndefined()
    expect(at(d, 'l-aco')).toBe(30_000)
  })
})

describe('resumen, avisos y migración v10', () => {
  it('totales por calibre, destino y productor', () => {
    const d = base()
    savePackRun(d, input())
    savePackRun(d, input({ date: '2026-11-06', kgIn: 5_000, discardKg: 500, lines: [{ caliber: 'Calibre 3', quality: 'Primera', market: 'Exportación', unit: 'bolsa25', unitKg: 25, units: 160 }] }))
    const s = packStats(d, d.packRuns)
    expect(s.kgIn).toBe(15_000)
    expect(s.packed).toBe(12_000)
    expect(s.byCaliber.get('Calibre 3')).toBe(9_000)
    expect(s.byMarket.get('Exportación')).toBe(9_000)
    expect(s.byOrigin).toEqual([{ label: 'Hnos. Ferraro — Productores', kgIn: 15_000, packed: 12_000, runs: 2 }])
  })
  it('avisa las partidas viejas sin vender', () => {
    const d = base()
    savePackRun(d, input())
    expect(packAlerts(d, '2026-11-20')).toHaveLength(0)
    expect(packAlerts(d, TODAY)[0].title).toBe('1 partida empacada hace más de 20 días sin vender')
  })
  it('bajar a v9 conserva el stock y quita partidas y vínculos', () => {
    const d = base()
    const r = savePackRun(d, input())
    d.sales.push(sale({ packLines: [{ lineId: r.lines[0].id, kg: 4_000 }] }))
    const before = stockLevels(d)
    const v9 = migrateTo(d as unknown as RawData, 9).data as unknown as DB
    expect(v9.packRuns).toBeUndefined()
    expect(v9.sales[0].packLines).toBeUndefined()
    expect(v9.adjustments.some((a) => a.ref)).toBe(false)
    expect(stockLevels({ ...v9, packRuns: [] })).toEqual(before)
  })
  it('la demo trae partidas de lotes propios y de productores, con ventas vinculadas', () => {
    expect(demo.packRuns.length).toBeGreaterThan(4)
    expect(demo.packRuns.some((r) => r.origin.kind === 'lot')).toBe(true)
    expect(demo.packRuns.some((r) => r.origin.kind === 'purchase')).toBe(true)
    expect(demo.sales.some((s) => s.packLines?.length)).toBe(true)
    // ningún renglón vendido de más
    const sold = lineSold(demo)
    for (const r of demo.packRuns) for (const l of r.lines) expect(sold.get(l.id) ?? 0).toBeLessThanOrEqual(l.kg + 0.5)
    // el stock nunca queda negativo
    for (const [, v] of stockLevels(demo)) expect(v).toBeGreaterThan(-1)
  })
})
