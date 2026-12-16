/** Fase 10: costos por lote, márgenes en pesos y dólares, punto de equilibrio, simuladores y flujo de caja proyectado. */
import { describe, expect, it } from 'vitest'
import { createSeed } from '../data/seed'
import { buildIndex } from '../data/selectors'
import { lotStats } from '../data/production'
import { migrateTo, type RawData } from '../data/migrations'
import type { DB, Lot, Movement, Sale } from '../data/types'
import { activityPnL, around, breakevenPrice, breakevenYield, campaignOfDate, cashProjection, costItems, fullLotStats, groupResults, lotResults, marginGrid, sellSim, storeSim } from './analysis'

const TODAY = '2026-12-10'
const demo = createSeed(TODAY)

/** Un establecimiento chico: dos lotes de 10 y 30 ha en una campaña, dólar a 1.000 y después a 1.250. */
function base(): DB {
  const d = structuredClone(demo)
  Object.assign(d, {
    movements: [], sales: [], purchases: [], harvests: [], crewJobs: [], settlements: [], inputMoves: [], fieldTasks: [], cheques: [], employees: [], herdMoves: [], loads: [],
    marketPrices: [], leases: [], canonInstallments: [], waterRights: [], invoices: [], adjustments: [], packRuns: [],
    fxRates: [{ id: 'fx1', date: '2020-01-01', rate: 1000, source: 't' }, { id: 'fx2', date: '2026-06-01', rate: 1250, source: 't' }],
    campaigns: [{ id: 'c1', name: 'Campaña 25/26', startDate: '2025-08-01', endDate: '2026-04-30', status: 'Finalizada' }, { id: 'c2', name: 'Campaña 26/27', startDate: '2026-08-01', endDate: '2027-04-30', status: 'En curso' }],
    accounts: [{ id: 'a1', name: 'Banco', kind: 'Banco', openingBalance: 1_000_000, currency: 'ARS' }, { id: 'a2', name: 'Cartera', kind: 'Valores', openingBalance: 0, currency: 'ARS' }],
  })
  const lot = (id: string, plotId: string, ha: number): Lot => ({ ...structuredClone(demo.lots[0]), id, plotId, fieldId: 'f-esp', campaignId: 'c1', hectares: ha, productId: 'p-val', expectedYieldKgHa: 50_000, name: id })
  d.lots = [lot('A', 'pl-a', 10), lot('B', 'pl-b', 30)]
  d.settings.costing = { adminShare: 50 }
  return d
}
const mv = (x: Partial<Movement>): Movement => ({ id: `m${Math.random()}`, number: 'M-1', type: 'egreso', date: '2025-10-01', amount: 0, categoryId: 'c-x', activity: 'Producción propia', accountId: 'a1', method: 'Transferencia', description: '', receipt: '', notes: '', createdAt: '', currency: 'ARS', ...x })
const sale = (d: DB, x: Partial<Sale>): Sale => {
  const s: Sale = { ...structuredClone(demo.sales[0]), id: `s${d.sales.length}`, number: `V-${d.sales.length}`, productId: 'p-val', activity: 'Producción propia', status: 'Entregada', saleType: 'Cuenta corriente', currency: 'ARS', fxRate: undefined, expenses: 0, consignment: undefined, packLines: undefined, ...x }
  d.sales.push(s)
  return s
}

describe('costos por lote', () => {
  it('suma directos, arrendamiento, canon e indirectos prorrateados por hectárea', () => {
    const d = base()
    d.movements.push(mv({ lotId: 'A', amount: 2_000_000 }))                                         // directo del lote A
    d.movements.push(mv({ amount: 4_000_000 }))                                                      // gasto de producción sin lote → 1 y 3 millones
    d.movements.push(mv({ amount: 8_000_000, activity: 'Administración' }))                          // administración al 50 % → 4 millones
    d.movements.push(mv({ amount: 9_000_000, activity: 'Reventa de cebolla' }))                      // otra actividad: no va
    d.movements.push(mv({ amount: 5_000_000, link: { kind: 'canon', id: 'x' } }))                    // el pago del canon no se cuenta dos veces
    d.leases.push({ id: 'L', number: 'ARR-1', direction: 'tomado', partyName: 'Dueño', plotIds: ['pl-b'], campaignId: 'c1', startDate: '2025-08-01', endDate: '2026-04-30', priceType: 'fijo', currency: 'USD', installments: [{ id: 'i1', dueDate: '2025-09-01', amount: 3_000, note: '' }], notes: '' })
    d.waterRights.push({ id: 'w', fieldId: 'f-esp', consortium: 'C', rightHa: 40, notes: '' })
    d.canonInstallments.push({ id: 'cn', waterRightId: 'w', period: 'T1', dueDate: '2025-11-01', amount: 800_000, currency: 'ARS' })
    const items = costItems(d, TODAY)
    const of = (lot: string, g: string) => items.filter((i) => i.lotId === lot && i.group === g).reduce((s, i) => s + i.ars, 0)
    expect(of('A', 'Directos')).toBe(2_000_000)
    expect(of('A', 'Indirectos')).toBe(1_000_000 + 1_000_000)
    expect(of('B', 'Indirectos')).toBe(3_000_000 + 3_000_000)
    expect(of('B', 'Arrendamiento')).toBe(3_000_000)
    expect(of('A', 'Arrendamiento')).toBe(0)
    expect(of('A', 'Canon de riego')).toBe(200_000)
    expect(of('B', 'Canon de riego')).toBe(600_000)
  })

  it('costo por ha y por kg, margen en pesos y en dólares, y punto de equilibrio del lote', () => {
    const d = base()
    d.movements.push(mv({ lotId: 'A', amount: 10_000_000, date: '2025-10-01' }))                      // a 1.000 → US$ 10.000
    d.harvests.push({ ...structuredClone(demo.harvests[0]), id: 'h', lotId: 'A', productId: 'p-val', kg: 400_000, date: '2026-03-01' })
    sale(d, { date: '2026-07-01', kg: 100_000, pricePerKg: 50, expenses: 500_000 })                    // neto 4,5 M → $ 45/kg; a 1.250 → US$ 0,036/kg
    const [a] = lotResults(d, TODAY, 'c1')
    expect(a.cost).toEqual({ ars: 10_000_000, usd: 10_000 })
    expect(a.costHa.ars).toBe(1_000_000)
    expect(a.yieldHa).toBe(40_000)
    expect(a.costKg.ars).toBe(25)
    expect(a.estimated).toBe(false)
    expect(a.price).toMatchObject({ ars: 45, source: 'ventas' })
    expect(a.price!.usd).toBeCloseTo(0.036, 6)
    expect(a.margin!.ars).toBe(400_000 * 45 - 10_000_000)
    expect(a.margin!.usd).toBeCloseTo(400_000 * 0.036 - 10_000, 6)
    expect(a.breakevenYield).toBeCloseTo(1_000_000 / 45, 6)
    expect(a.breakevenPrice).toBe(25)
    // Sin cosecha se usa el rinde esperado.
    const b = lotResults(d, TODAY, 'c1')[1]
    expect(b).toMatchObject({ kg: 1_500_000, estimated: true })
    // Por cultivo.
    const [g] = groupResults(lotResults(d, TODAY, 'c1'), (r) => ({ key: r.crop, label: r.crop }))
    expect(g.ha).toBe(40)
    expect(g.kg).toBe(1_900_000)
    expect(g.margin!.ars).toBe(1_900_000 * 45 - 10_000_000)
  })

  it('cada gasto va a la campaña que estaba corriendo (hasta que empieza la siguiente)', () => {
    const d = base()
    expect(campaignOfDate(d, '2025-07-31')).toBeUndefined()
    expect(campaignOfDate(d, '2026-06-15')!.id).toBe('c1')
    expect(campaignOfDate(d, '2026-08-01')!.id).toBe('c2')
  })
})

describe('punto de equilibrio y simuladores', () => {
  it('rinde necesario a un precio y precio necesario a un rinde, con gastos de venta por kilo', () => {
    expect(breakevenYield(8_000_000, 300)).toBeCloseTo(26_666.67, 1)
    expect(breakevenYield(8_000_000, 300, 50)).toBe(32_000)
    expect(breakevenYield(8_000_000, 40, 50)).toBe(Infinity)
    expect(breakevenPrice(8_000_000, 40_000)).toBe(200)
    expect(breakevenPrice(8_000_000, 40_000, 30)).toBe(230)
    expect(marginGrid(8_000_000, 0, [200, 300], [40_000, 50_000])).toEqual([[0, 4_000_000], [2_000_000, 7_000_000]])
    expect(around(300, 0.1, 10)).toEqual([240, 270, 300, 330, 360])
  })
  it('si vendo X a $Y: comisión, flete, costo y margen', () => {
    const r = sellSim({ kg: 25_000, pricePerKg: 400, commissionPct: 10, freightPerKg: 20, costPerKg: 150, refPerKg: 380 })
    expect(r).toMatchObject({ gross: 10_000_000, commission: 1_000_000, freight: 500_000, net: 8_500_000, cost: 3_750_000, margin: 4_750_000, netPerKg: 340 })
    expect(r.vsRef).toBeCloseTo(400 / 380 - 1, 6)
  })
  it('si guardo: precio esperado por la estacionalidad, merma, costo de guardar y costo financiero', () => {
    const idx = [80, 70, 70, 80, 90, 100, 110, 120, 130, 140, 120, 90]
    const rows = storeSim({ kg: 100_000, usdKgNow: 0.2, month: 3, index: idx, shrinkPctMonth: 1, storeUsdKgMonth: 0.002, ratePctMonth: 1 })
    const oct = rows.find((r) => r.month === 10)!
    expect(oct.months).toBe(7)
    expect(oct.usdKg).toBeCloseTo(0.4, 6)
    expect(oct.kgLeft).toBe(93_000)
    expect(oct.storage).toBeCloseTo(1_400, 6)
    expect(oct.financial).toBeCloseTo(20_000 * (1.01 ** 7 - 1), 6)
    expect(oct.gain).toBeCloseTo(93_000 * 0.4 - 1_400 - oct.financial - 20_000, 6)
    expect(oct.minUsdKg).toBeCloseTo((20_000 + 1_400 + oct.financial) / 93_000, 6)
    // En octubre, guardar un mes más (noviembre es más barato) no conviene.
    expect(storeSim({ kg: 100_000, usdKgNow: 0.4, month: 10, index: idx, shrinkPctMonth: 1, storeUsdKgMonth: 0.002, ratePctMonth: 1 })[0].gain!).toBeLessThan(0)
  })
})

describe('flujo de caja proyectado', () => {
  it('cobros y pagos por mes, con lo vencido hoy, cheques y sueldos', () => {
    const d = base()
    sale(d, { date: '2026-11-01', dueDate: '2027-01-20', kg: 10_000, pricePerKg: 100 })              // a cobrar en enero: 1 M
    sale(d, { date: '2026-10-01', dueDate: '2026-11-01', kg: 5_000, pricePerKg: 100 })               // vencida: 500 mil hoy
    d.cheques.push({ id: 'ch1', direction: 'recibido', kind: 'Cheque', number: '1', bank: 'B', drawer: 'X', amount: 300_000, currency: 'ARS', issueDate: '2026-11-01', dueDate: '2027-02-10', status: 'En cartera', history: [], notes: '' })
    d.cheques.push({ id: 'ch2', direction: 'emitido', kind: 'Echeq', number: '2', bank: 'B', drawer: 'Nos', amount: 200_000, currency: 'ARS', issueDate: '2026-11-01', dueDate: '2027-01-05', status: 'Emitido', history: [], notes: '' })
    d.employees.push({ id: 'e1', name: 'Encargado', cuil: '', phone: '', position: 'Encargado', pay: 'mensual', salary: 400_000, startDate: '2026-12-01', active: true, notes: '' })
    const p = cashProjection(d, TODAY, 3)
    expect(p.opening).toBe(1_000_000 + 200_000)
    expect(p.overdueIn).toBe(500_000)
    const [dic, ene, feb] = p.months
    expect(dic).toMatchObject({ key: '2026-12', inflow: 500_000, outflow: 0, closing: 1_700_000 })
    expect(ene).toMatchObject({ inflow: 1_000_000, outflow: 200_000 + 400_000 })
    expect(feb).toMatchObject({ inflow: 300_000, outflow: 400_000 })
    expect(feb.closing).toBe(1_200_000 + 500_000 + 400_000 - 100_000)
    expect(p.negativeFrom).toBeUndefined()
  })
  it('avisa desde qué mes la caja quedaría en rojo', () => {
    const d = base()
    d.employees.push({ id: 'e1', name: 'Encargado', cuil: '', phone: '', position: '', pay: 'mensual', salary: 600_000, startDate: '2026-12-01', active: true, notes: '' })
    expect(cashProjection(d, TODAY, 4).negativeFrom).toBe('2027-02')
  })
})

describe('establecimiento y datos', () => {
  it('ingresos y egresos por actividad en pesos y dólares', () => {
    const d = base()
    d.movements.push(mv({ type: 'ingreso', amount: 5_000_000, date: '2026-07-01' }), mv({ amount: 1_000_000, date: '2025-10-01', activity: 'Administración' }))
    const r = activityPnL(d, '2025-01-01', '2026-12-31')
    expect(r.total.result).toEqual({ ars: 4_000_000, usd: 4_000 - 1_000 })
  })
  it('la migración v14 agrega el prorrateo de administración y se puede deshacer', () => {
    const { data: v13 } = migrateTo(structuredClone(demo) as unknown as RawData, 13)
    expect('costing' in (v13.settings as object)).toBe(false)
    const { data: v14 } = migrateTo(v13, 14)
    expect((v14.settings as DB['settings']).costing).toEqual({ adminShare: 50 })
    expect(lotResults(demo, TODAY).length).toBe(demo.lots.length)
  })
})

describe('costo completo por lote', () => {
  it('Campañas y Campos suman lo mismo que Análisis, con arrendamiento y canon', () => {
    const idx = buildIndex(demo)
    const full = fullLotStats(demo, idx, TODAY)
    const res = lotResults(demo, TODAY)
    expect(full.reduce((s, l) => s + l.cost, 0)).toBeCloseTo(res.reduce((s, r) => s + r.cost.ars, 0), 2)
    const direct = lotStats(demo, idx).reduce((s, l) => s + l.cost, 0)
    expect(full.reduce((s, l) => s + l.cost, 0)).toBeGreaterThan(direct)
    for (const l of full) expect(l.margin).toBeCloseTo(l.estRevenue - l.cost, 2)
  })
})
