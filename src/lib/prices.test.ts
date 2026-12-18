/** Fase 9: precios de mercado — carga, conversión de unidades y monedas, estacionalidad y ventas contra la referencia. */
import { describe, expect, it } from 'vitest'
import { createSeed } from '../data/seed'
import { migrateTo, type RawData } from '../data/migrations'
import type { DB, Sale } from '../data/types'
import { addDays } from './format'
import { mixupHint, perKg, unitMixup, priceAlerts, purchasePriceCheck, PriceError, priceSeries, priceStats, priceWarning, rateFinder, referenceFor, removePriceGroup, salesVsReference, savePriceGroup, seasonality, storeGain, type PriceGroupInput } from './prices'

const TODAY = '2026-12-10'
const demo = createSeed(TODAY)
const base = (): DB => Object.assign(structuredClone(demo), { marketPrices: [], fxRates: [{ id: 'fx', date: '2020-01-01', rate: 1000, source: 'test' }] })
const group = (x: Partial<PriceGroupInput>): PriceGroupInput => ({ date: '2026-12-01', market: 'Mercado Central de Buenos Aires', productId: 'p-val', unit: 'bolsa25', currency: 'ARS', rows: [{ caliber: 'Calibre 3', price: 12_500 }], ...x })
const err = (fn: () => unknown) => { try { fn(); return '' } catch (e) { expect(e).toBeInstanceOf(PriceError); return (e as Error).message } }
const sale = (d: DB, x: Partial<Sale>): Sale => {
  const s: Sale = { ...structuredClone(d.sales[0]), id: 's-test', number: 'V-9999', productId: 'p-val', kg: 10_000, pricePerKg: 500, currency: 'ARS', fxRate: undefined, saleType: 'Cuenta corriente', status: 'Entregada', packLines: undefined, consignment: undefined, date: '2026-12-01', ...x }
  d.sales.push(s)
  return s
}

describe('carga de precios', () => {
  it('guarda un día de un mercado con un renglón por calibre, y el peso de la bolsa sale de la configuración', () => {
    const d = base()
    const saved = savePriceGroup(d, group({ rows: [{ caliber: 'Calibre 3', price: 12_500, min: 11_000, max: 14_000 }, { caliber: 'Calibre 4', price: 13_500 }, { caliber: 'Calibre 5', price: '' }] }), TODAY)
    expect(saved).toHaveLength(2)
    expect(saved[0]).toMatchObject({ unitKg: 25, price: 12_500, min: 11_000, max: 14_000, currency: 'ARS' })
    expect(perKg(saved[0], 'ARS', rateFinder(d))).toBe(500)
    expect(perKg(saved[0], 'USD', rateFinder(d))).toBe(0.5)
  })

  it('valida fecha, mercado, unidad, precios, mínimos y máximos, calibres repetidos y tipo de cambio', () => {
    const d = base()
    expect(err(() => savePriceGroup(d, group({ date: '2026-12-11' }), TODAY))).toMatch(/posterior a hoy/)
    expect(err(() => savePriceGroup(d, group({ market: '  ' }), TODAY))).toBe('Elegí o escribí el mercado.')
    expect(err(() => savePriceGroup(d, group({ unit: 'cabeza' }), TODAY))).toMatch(/unidad/)
    expect(err(() => savePriceGroup(d, group({ rows: [{ caliber: 'Calibre 3', price: '' }] }), TODAY))).toBe('Cargá al menos un precio.')
    expect(err(() => savePriceGroup(d, group({ rows: [{ caliber: 'Calibre 3', price: 0, min: 100 }] }), TODAY))).toBe('Poné el precio del calibre 3: tiene que ser mayor a cero.')
    expect(err(() => savePriceGroup(d, group({ rows: [{ caliber: 'Calibre 3', price: 100, min: 120 }] }), TODAY))).toBe('El mínimo del calibre 3 no puede ser mayor que el precio.')
    expect(err(() => savePriceGroup(d, group({ rows: [{ price: 100, max: 90 }] }), TODAY))).toBe('El máximo no puede ser menor que el precio.')
    expect(err(() => savePriceGroup(d, group({ rows: [{ caliber: 'Mixta', price: 100 }, { caliber: 'Mixta', price: 110 }] }), TODAY))).toBe('Mixta está dos veces.')
    expect(err(() => savePriceGroup(d, group({ currency: 'USD', unit: 't', rows: [{ price: 330 }] }), TODAY))).toMatch(/tipo de cambio/i)
    expect(d.marketPrices).toHaveLength(0)
  })

  it('no duplica un día ya cargado; al editar reemplaza el grupo y conserva los renglones', () => {
    const d = base()
    const [p3] = savePriceGroup(d, group({}), TODAY)
    expect(err(() => savePriceGroup(d, group({}), TODAY))).toMatch(/Ya hay precios de Mercado Central de Buenos Aires del 01\/12\/2026/)
    const original = { date: '2026-12-01', market: 'Mercado Central de Buenos Aires', productId: 'p-val' }
    savePriceGroup(d, group({ original, date: '2026-12-02', rows: [{ id: p3.id, caliber: 'Calibre 3', price: 12_800 }, { caliber: 'Calibre 4', price: 13_900 }] }), TODAY)
    expect(d.marketPrices).toHaveLength(2)
    expect(d.marketPrices.find((p) => p.id === p3.id)).toMatchObject({ date: '2026-12-02', price: 12_800 })
    expect(removePriceGroup(d, { ...original, date: '2026-12-02' })).toBe(2)
    expect(d.marketPrices).toHaveLength(0)
  })

  it('avisa (sin bloquear) si un precio es más del doble o menos de la mitad del anterior', () => {
    const d = base()
    savePriceGroup(d, group({ date: '2026-11-24' }), TODAY)
    const k = { market: 'Mercado Central de Buenos Aires', productId: 'p-val', caliber: 'Calibre 3', date: '2026-12-01', unit: 'bolsa25' as const, currency: 'ARS' as const }
    expect(priceWarning(d, k, 13_000)).toBeUndefined()
    expect(priceWarning(d, k, 125_000)).toMatch(/más del doble del anterior \(\$\s12\.500 el 24\/11\/2026\)/)
    // En otra unidad compara por kilo: 500 $/kg en bolsa de 20 = 10.000.
    expect(priceWarning(d, { ...k, unit: 'bolsa20' }, 10_000)).toBeUndefined()
    // Unidad cruzada: el precio por kg cargado como bolsa, o el de la bolsa cargado como kg.
    expect(priceWarning(d, k, 500)).toMatch(/parece el precio por kg/i)
    expect(priceWarning(d, { ...k, unit: 'kg' }, 12_500)).toMatch(/parece el precio por bolsa de 25 kg/i)
  })
})

describe('histórico y estacionalidad', () => {
  /** Tres años de precios semanales en pesos con inflación del 3 % mensual y un pico en octubre. */
  const seasonal = () => {
    const d = base()
    d.fxRates = []
    const peak = [0.8, 0.7, 0.75, 0.85, 0.9, 1, 1.05, 1.15, 1.2, 1.3, 1.2, 1.0]
    for (let w = 0; w < 156; w++) {
      const day = addDays('2024-01-03', w * 7)
      const months = w / 4.345
      const fx = Math.round(800 * Math.pow(1.03, months))
      if (w % 1 === 0) d.fxRates.push({ id: `fx${w}`, date: day, rate: fx, source: 't' })
      const usdKg = 0.3 * peak[Number(day.slice(5, 7)) - 1]
      d.marketPrices.push({ id: `p${w}`, date: day, market: 'Precio en zona', productId: 'p-val', unit: 'kg', unitKg: 1, price: Math.round(usdKg * fx), currency: 'ARS', createdAt: day })
    }
    return d
  }
  it('calcula la estacionalidad en dólares (saca la inflación) con la media móvil de 12 meses', () => {
    const s = seasonality(seasonal(), { productId: 'p-val', market: 'Precio en zona' })
    expect(s.method).toBe('media móvil')
    expect(s.enough).toBe(true)
    expect(s.best[0]).toBe(10)
    expect(s.worst[0]).toBe(2)
    const avg = s.months.reduce((a, m) => a + (m.index ?? 0), 0) / 12
    expect(avg).toBeCloseTo(100, 6)
    expect(s.months[9].index! / s.months[1].index!).toBeCloseTo(1.3 / 0.7, 1)
    expect(storeGain(s, 3, 10)).toBeCloseTo(1.3 / 0.75 - 1, 1)
  })
  it('con pocos meses usa el promedio simple y avisa si no alcanza', () => {
    const d = seasonal()
    d.marketPrices = d.marketPrices.filter((p) => p.date < '2024-06-01')
    const s = seasonality(d, { productId: 'p-val', market: 'Precio en zona' })
    expect(s.method).toBe('simple')
    expect(s.enough).toBe(false)
    expect(s.months[6].index).toBeNull()
  })
  it('serie por calibre en la unidad pedida y variación contra hace 30 días', () => {
    const d = base()
    savePriceGroup(d, group({ date: '2026-11-01', rows: [{ caliber: 'Calibre 3', price: 10_000 }, { caliber: 'Calibre 4', price: 11_000 }] }), TODAY)
    savePriceGroup(d, group({ date: '2026-12-01', rows: [{ caliber: 'Calibre 3', price: 12_500 }, { caliber: 'Calibre 4', price: 13_500 }] }), TODAY)
    const s = priceSeries(d, { productId: 'p-val' }, 'caliber', { currency: 'ARS', unitKg: 20 })
    expect(s.keys).toEqual(['Calibre 3', 'Calibre 4'])
    expect(s.rows.at(-1)).toEqual({ date: '2026-12-01', 'Calibre 3': 10_000, 'Calibre 4': 10_800 })
    const st = priceStats(d, { productId: 'p-val', caliber: 'Calibre 3' }, TODAY, 'ARS', 25)!
    expect(st.last).toBe(12_500)
    expect(st.change).toBeCloseTo(0.25, 6)
    expect(st.daysOld).toBe(9)
  })
})

describe('ventas contra la referencia', () => {
  it('compara con el precio del día del calibre vendido, o el último de la semana anterior', () => {
    const d = base()
    savePriceGroup(d, group({ market: 'Precio en zona', unit: 'kg', date: '2026-11-28', rows: [{ caliber: 'Calibre 3', price: 480 }, { caliber: 'Calibre 4', price: 520 }] }), TODAY)
    const s = sale(d, { pricePerKg: 500, kg: 10_000 })
    const r = referenceFor(d, s)!
    expect(r).toMatchObject({ market: 'Precio en zona', date: '2026-11-28', averaged: true, perKg: 500, diff: 0, amountARS: 0 })
    // Con la partida de empaque se sabe el calibre: compara contra ese.
    const line = d.packRuns[0].lines[0]
    line.caliber = 'Calibre 4'
    s.packLines = [{ lineId: line.id, kg: 10_000 }]
    const r4 = referenceFor(d, s)!
    expect(r4.caliber).toBe('Calibre 4')
    expect(r4.diff).toBeCloseTo(500 / 520 - 1, 6)
    expect(r4.amountARS).toBe(-200_000)
    // Más de una semana sin precios: no hay referencia.
    expect(referenceFor(d, { ...s, date: '2026-12-08' })).toBeUndefined()
  })
  it('las consignaciones se comparan con el mercado concentrador y las exportaciones con el FOB en dólares', () => {
    const d = base()
    savePriceGroup(d, group({ rows: [{ caliber: 'Calibre 3', price: 15_000 }] }), TODAY)
    savePriceGroup(d, group({ market: 'Exportación (FOB)', unit: 't', currency: 'USD', fxRate: 1_400, rows: [{ caliber: 'Calibre 4', price: 400 }] }), TODAY)
    const c = sale(d, { saleType: 'Consignación', pricePerKg: 570 })
    expect(referenceFor(d, c)).toMatchObject({ market: 'Mercado Central de Buenos Aires', perKg: 600 })
    expect(referenceFor(d, c)!.diff).toBeCloseTo(-0.05, 6)
    const e = sale(d, { id: 's-exp', saleType: 'Exportación', currency: 'USD', fxRate: 1_400, pricePerKg: 0.42 })
    const re = referenceFor(d, e)!
    expect(re.market).toBe('Exportación (FOB)')
    expect(re.perKg).toBeCloseTo(0.4, 6)
    expect(re.amountARS).toBe(Math.round(10_000 * 0.02 * 1_400))
    // El mercado de referencia se puede cambiar.
    d.settings.priceRefs = { local: 'Precio en zona', consignment: 'Mercado de Bahía Blanca', export: 'Exportación (FOB)' }
    expect(referenceFor(d, c)).toBeUndefined()
  })
  it('resume el período ponderado por kilos', () => {
    const d = base()
    d.sales = []
    savePriceGroup(d, group({ market: 'Precio en zona', unit: 'kg', rows: [{ price: 500 }] }), TODAY)
    sale(d, { id: 'a', kg: 30_000, pricePerKg: 550 })
    sale(d, { id: 'b', kg: 10_000, pricePerKg: 450 })
    sale(d, { id: 'c', productId: 'p-ajo', kg: 1_000, pricePerKg: 3_000 })
    const v = salesVsReference(d, '2026-12-01', '2026-12-31')
    expect(v.withRef).toBe(2)
    expect(v.without).toBe(1)
    expect(v.diff).toBeCloseTo((30_000 * 550 + 10_000 * 450) / (40_000 * 500) - 1, 6)
    expect(v.amountARS).toBe(1_500_000 - 500_000)
    expect([v.above, v.below]).toEqual([1, 1])
  })
})

describe('avisos y datos', () => {
  it('avisa si los precios están viejos y si conviene vender con stock', () => {
    const d = base()
    expect(priceAlerts(d, TODAY)).toEqual([])
    for (let w = 0; w < 52; w++) savePriceGroup(d, group({ market: 'Precio en zona', unit: 'kg', date: addDays('2026-12-05', -7 * w), rows: [{ price: w === 0 ? 700 : 500 }] }), TODAY)
    const a = priceAlerts(d, TODAY)
    expect(a.map((x) => x.id)).toContain('price-high-p-val')
    expect(priceAlerts(d, '2026-12-10').find((x) => x.id === 'price-high-p-val')!.title).toMatch(/39 % arriba del promedio del año/)
    expect(priceAlerts(d, '2026-12-05').map((x) => x.id)).not.toContain('price-stale')
    expect(priceAlerts(d, '2026-12-10').map((x) => x.id)).toEqual(['price-high-p-val'])
    expect(priceAlerts(d, '2026-12-20').map((x) => x.id)).toEqual(['price-stale'])
  })
  it('la demo trae dos años y medio de precios y la migración v13 es reversible', () => {
    expect(demo.marketPrices.length).toBeGreaterThan(500)
    expect(seasonality(demo, { productId: 'p-val', market: 'Precio en zona' }).method).toBe('media móvil')
    const v13 = { ...structuredClone(demo), settings: { ...demo.settings, priceRefs: { local: 'X', consignment: 'Y', export: 'Z' } } } as unknown as RawData
    const { data: v12 } = migrateTo(v13, 12)
    expect(v12.version).toBe(12)
    expect('marketPrices' in v12).toBe(false)
    expect('priceRefs' in (v12.settings as object)).toBe(false)
    const { data: up } = migrateTo(v12, 13)
    expect(up.marketPrices).toEqual([])
  })
})

describe('purchasePriceCheck', () => {
  const T = '2026-12-09'
  const d = createSeed(T)
  const ref = referenceFor(d, { id: '', number: '', createdAt: '', status: 'Entregada', productId: 'p-val', date: T, pricePerKg: 1, currency: 'ARS', kg: 1 } as unknown as Sale, 15)!
  it('avisa un costo por kg absurdamente bajo (precio por bin cargado como si fuera por kg)', () => {
    const r = purchasePriceCheck(d, { productId: 'p-val', date: T, pricePerKg: 0.6, currency: 'ARS', kg: 1000 })
    expect(r?.source).toBe('mercado')
    expect(r!.ratio).toBeLessThan(1 / 3)
  })
  it('no molesta con un precio razonable (aunque esté por debajo del mercado)', () => {
    expect(purchasePriceCheck(d, { productId: 'p-val', date: T, pricePerKg: ref.perKg * 0.6, currency: 'ARS', kg: 1000 })).toBeUndefined()
  })
  it('sin referencia de mercado compara con las últimas compras', () => {
    const e = structuredClone(d); e.marketPrices = []
    const med = e.purchases.filter((p) => p.productId === 'p-val').length
    const r = purchasePriceCheck(e, { productId: 'p-val', date: T, pricePerKg: 100_000, currency: 'ARS', kg: 1 })
    if (med) expect(r?.source).toBe('compras')
    else expect(r).toBeUndefined()
  })
})

describe('error de unidad', () => {
  it('reconoce el precio por kg cargado como bolsa y viceversa', () => {
    const d = base()
    expect(unitMixup(d, 1 / 25, 'bolsa25')).toBe('kg')
    expect(unitMixup(d, 25, 'kg')).toBe('bolsa25')
    expect(unitMixup(d, 1000, 'kg')).toBe('t')
    expect(unitMixup(d, 1.6, 'kg')).toBeUndefined()
    expect(unitMixup(d, 0, 'kg')).toBeUndefined()
    expect(mixupHint(d, 1 / 25, 'bolsa25')).toContain('por kg')
    expect(mixupHint(d, 3, 'kg')).toBe('')
  })
})
