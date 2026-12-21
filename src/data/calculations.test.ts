/**
 * Tests de los cálculos que ya existían (stock, saldos, costos por lote, períodos de reportes),
 * para que las próximas fases no los rompan.
 */
import { describe, expect, it } from 'vitest'
import { createSeed } from './seed'
import { buildIndex, crewJobTotal, latestRate, payStatus, purchaseBalance, purchaseTotal, saleBalance, saleTotal, stockByProduct, stockLevels, stockMoves, totalCash, upcomingDues } from './selectors'
import { lotStats } from './production'
import { reportRange } from '../lib/report'
import { parseDateAR, parseNumber } from '../lib/csv'
import type { DB } from './types'

const TODAY = '2026-12-09'
const demo = createSeed(TODAY)

const T = { currency: 'ARS' as const, unit: 'kg' as const, unitKg: 1 }
const M = { currency: 'ARS' as const }

/** Base vacía con los maestros de la demo, para armar casos chicos con números exactos. */
function empty(): DB {
  const d = structuredClone(demo)
  Object.assign(d, { movements: [], purchases: [], sales: [], adjustments: [], harvests: [], crewJobs: [], invoices: [], settlements: [] })
  return d
}

describe('stock', () => {
  it('cosecha + compras − ventas ± ajustes, por producto y ubicación', () => {
    const d = empty()
    d.harvests.push({ id: 'h1', date: '2026-03-01', lotId: d.lots[0].id, productId: 'p-val', locationId: 'l-emp', kg: 50_000, notes: '' })
    d.purchases.push({ ...T, id: 'c1', number: 'C-1', date: '2026-03-02', supplierId: 'pr-fer', productId: 'p-val', locationId: 'l-emp', kg: 10_000, pricePerKg: 300, freight: 0, extraCosts: 0, dueDate: '2026-04-01', notes: '', createdAt: '' })
    d.sales.push({ ...T, id: 'v1', number: 'V-1', date: '2026-03-03', clientId: 'cl-sur', productId: 'p-val', locationId: 'l-emp', kg: 24_000, pricePerKg: 450, expenses: 0, activity: 'Producción propia', status: 'Entregada', dueDate: '2026-04-01', notes: '', createdAt: '' })
    d.sales.push({ ...T, id: 'v2', number: 'V-2', date: '2026-03-03', clientId: 'cl-sur', productId: 'p-val', locationId: 'l-emp', kg: 5_000, pricePerKg: 450, expenses: 0, activity: 'Producción propia', status: 'Anulada', dueDate: '2026-04-01', notes: '', createdAt: '' })
    d.adjustments.push({ id: 'a1', date: '2026-03-04', productId: 'p-val', locationId: 'l-emp', kg: -1_000, reason: 'merma' })
    expect(stockLevels(d).get('p-val|l-emp')).toBe(35_000) // la venta anulada no descuenta
    expect(stockLevels(d, { asOf: '2026-03-02' }).get('p-val|l-emp')).toBe(60_000)
    expect(stockByProduct(stockLevels(d)).get('p-val')).toBe(35_000)
  })

  it('la demo nunca queda con stock negativo', () => {
    for (const v of stockLevels(demo).values()) expect(v).toBeGreaterThanOrEqual(-0.001)
  })
})

describe('cuentas corrientes', () => {
  it('saldo de una venta = total − cobros vinculados', () => {
    const d = empty()
    d.sales.push({ ...T, id: 'v1', number: 'V-1', date: '2026-03-03', clientId: 'cl-sur', productId: 'p-val', locationId: 'l-emp', kg: 10_000, pricePerKg: 450, expenses: 0, activity: 'Producción propia', status: 'Entregada', dueDate: '2026-04-01', notes: '', createdAt: '' })
    d.movements.push({ ...M, id: 'm1', number: 'M-1', type: 'ingreso', date: '2026-03-10', amount: 1_000_000, categoryId: 'c-vcb', activity: 'Producción propia', accountId: 'a-nac', method: 'Transferencia', description: '', receipt: '', notes: '', link: { kind: 'sale', id: 'v1' }, createdAt: '' })
    expect(saleTotal(d.sales[0])).toBe(4_500_000)
    expect(saleBalance(d.sales[0], buildIndex(d))).toBe(3_500_000)
    expect(saleBalance(d.sales[0], buildIndex(d, '2026-03-05'))).toBe(4_500_000) // antes del cobro
  })

  it('menos de un peso de saldo es redondeo: la venta queda cancelada (no es un vencimiento de $ 0)', () => {
    const d = empty()
    d.sales.push({ ...T, id: 'v1', number: 'V-1', date: '2026-03-03', clientId: 'cl-sur', productId: 'p-val', locationId: 'l-emp', kg: 10_000, pricePerKg: 450, expenses: 0, activity: 'Producción propia', status: 'Entregada', dueDate: '2026-04-01', notes: '', createdAt: '' })
    d.movements.push({ ...M, id: 'm1', number: 'M-1', type: 'ingreso', date: '2026-03-10', amount: 4_499_999.6, categoryId: 'c-vcb', activity: 'Producción propia', accountId: 'a-nac', method: 'Transferencia', description: '', receipt: '', notes: '', link: { kind: 'sale', id: 'v1' }, createdAt: '' })
    expect(saleBalance(d.sales[0], buildIndex(d))).toBe(0)
    expect(upcomingDues(d, buildIndex(d), '2026-12-01').filter((x) => x.kind === 'cobro')).toEqual([])
  })

  it('en toda la demo, "Pagado" coincide con saldo cero (ventas y compras)', () => {
    const today = '2026-12-16'
    const demo = createSeed(today), idx = buildIndex(demo)
    for (const s of demo.sales.filter((x) => x.status !== 'Anulada'))
      expect([s.number, payStatus(saleTotal(s), idx.collected.get(s.id) ?? 0, s.dueDate, today) === 'Pagado']).toEqual([s.number, saleBalance(s, idx) === 0])
    for (const p of demo.purchases)
      expect([p.number, payStatus(purchaseTotal(p), idx.paid.get(p.id) ?? 0, p.dueDate, today) === 'Pagado']).toEqual([p.number, purchaseBalance(p, idx) === 0])
  })

  it('el saldo de una compra incluye flete y gastos', () => {
    const d = empty()
    d.purchases.push({ ...T, id: 'c1', number: 'C-1', date: '2026-03-02', supplierId: 'pr-fer', productId: 'p-val', locationId: 'l-emp', kg: 10_000, pricePerKg: 300, freight: 200_000, extraCosts: 50_000, dueDate: '2026-04-01', notes: '', createdAt: '' })
    expect(purchaseBalance(d.purchases[0], buildIndex(d))).toBe(3_250_000)
  })

  it('caja = saldo inicial + ingresos − egresos', () => {
    const d = empty()
    // Las cuentas en dólares se valúan al último tipo de cambio cargado.
    const opening = d.accounts.reduce((s, a) => s + a.openingBalance * (a.currency === 'USD' ? latestRate(d) : 1), 0)
    expect(d.accounts.some((a) => a.currency === 'USD')).toBe(true)
    d.movements.push({ ...M, id: 'm1', number: 'M-1', type: 'egreso', date: '2026-03-10', amount: 250_000, categoryId: 'c-com', activity: 'Producción propia', accountId: 'a-caja', method: 'Efectivo', description: '', receipt: '', notes: '', createdAt: '' })
    expect(totalCash(d)).toBe(opening - 250_000)
  })
})

describe('costo por lote', () => {
  it('suma gastos imputados y jornales devengados (sin contar el pago del jornal dos veces)', () => {
    const d = empty()
    const lot = d.lots[0]
    d.movements.push({ ...M, id: 'm1', number: 'M-1', type: 'egreso', date: '2026-03-10', amount: 800_000, categoryId: 'c-sem', activity: 'Producción propia', accountId: 'a-nac', method: 'Transferencia', description: '', receipt: '', notes: '', lotId: lot.id, createdAt: '' })
    d.crewJobs.push({ id: 'j1', date: '2026-03-11', crewId: d.crews[0].id, lotId: lot.id, task: 'Carpida', workers: 10, days: 2, rate: 30_000, notes: '' })
    d.movements.push({ ...M, id: 'm2', number: 'M-2', type: 'egreso', date: '2026-03-12', amount: 600_000, categoryId: 'c-cua', activity: 'Cuadrillas', accountId: 'a-caja', method: 'Efectivo', description: '', receipt: '', notes: '', lotId: lot.id, link: { kind: 'crewJob', id: 'j1' }, createdAt: '' })
    const s = lotStats(d, buildIndex(d)).find((x) => x.lot.id === lot.id)!
    expect(crewJobTotal(d.crewJobs[0])).toBe(600_000)
    expect(s.cost).toBe(1_400_000)
    expect(s.costPerHa).toBeCloseTo(1_400_000 / lot.hectares, 6)
  })
})

describe('períodos de los reportes', () => {
  it('semana de lunes a domingo, cortada en hoy', () => {
    const r = reportRange('semana', 0, TODAY) // miércoles 9/12/2026
    expect(r).toMatchObject({ from: '2026-12-07', to: '2026-12-09', partial: true })
    expect(reportRange('semana', 1, TODAY)).toMatchObject({ from: '2026-11-30', to: '2026-12-06', partial: false })
  })
  it('mes y año', () => {
    expect(reportRange('mes', 1, TODAY)).toMatchObject({ from: '2026-11-01', to: '2026-11-30', label: 'Noviembre 2026' })
    expect(reportRange('anio', 0, TODAY)).toMatchObject({ from: '2026-01-01', to: TODAY })
  })
})

describe('lectura de planillas', () => {
  it('números en formato argentino e internacional', () => {
    expect(parseNumber('1.234.567,89')).toBe(1234567.89)
    expect(parseNumber('$ -185.500,50')).toBe(-185500.5)
    expect(parseNumber('1,234,567')).toBe(1234567)
    expect(parseNumber('12,5')).toBe(12.5)
    expect(parseNumber('1234567.89')).toBe(1234567.89)
    expect(parseNumber('1.250.000')).toBe(1250000)
    expect(parseNumber('(1.500)')).toBe(-1500)
  })
  it('fechas', () => {
    expect(parseDateAR('05/11/2026')).toBe('2026-11-05')
    expect(parseDateAR('5-11-26')).toBe('2026-11-05')
    expect(parseDateAR('31/02/2026')).toBeNull()
  })
})

describe('agenda: arrendamientos y canon', () => {
  it('incluye cuotas impagas de arrendamiento (los pagos cubren las más viejas) y de canon', async () => {
    const { createSeed } = await import('./seed')
    const d = createSeed('2026-12-16')
    d.leases = [{ id: 'ar1', number: 'ARR-9', direction: 'tomado', partyName: 'Dueño', plotIds: [], campaignId: 'x', startDate: '2026-01-01', endDate: '2026-12-31', priceType: 'fijo', currency: 'ARS', notes: '',
      installments: [{ id: 'i1', dueDate: '2026-03-01', amount: 100, note: 'Cuota 1' }, { id: 'i2', dueDate: '2026-12-20', amount: 100, note: 'Cuota 2' }] }]
    d.canonInstallments = [{ id: 'cn1', waterRightId: 'w', period: '2026-11', dueDate: '2026-12-01', amount: 50, currency: 'ARS' }]
    d.movements = [{ id: 'm1', number: 'M-1', type: 'egreso', date: '2026-03-01', amount: 100, currency: 'ARS', categoryId: '', activity: 'Producción propia', accountId: 'a', method: 'Transferencia', description: '', receipt: '', notes: '', link: { kind: 'lease', id: 'ar1' }, createdAt: '' }] as typeof d.movements
    d.sales = []; d.purchases = []; d.crewJobs = []; d.settlements = []
    const dues = upcomingDues(d, buildIndex(d), '2026-12-16')
    expect(dues.map((x) => [x.kind, x.dueDate, x.balance, x.overdue])).toEqual([['canon', '2026-12-01', 50, true], ['arrendamiento', '2026-12-20', 100, false]])
  })
})

describe('agenda: arrendamiento cedido', () => {
  it('sus cuotas son cobros que llevan a Arrendamientos', async () => {
    const { createSeed } = await import('./seed')
    const d = createSeed('2026-12-16')
    d.leases = [{ id: 'ar2', number: 'ARR-8', direction: 'cedido', partyName: 'Inquilino', plotIds: [], campaignId: 'x', startDate: '2026-01-01', endDate: '2026-12-31', priceType: 'fijo', currency: 'ARS', notes: '',
      installments: [{ id: 'j1', dueDate: '2026-12-20', amount: 300, note: '' }] }]
    d.sales = []; d.purchases = []; d.crewJobs = []; d.settlements = []; d.canonInstallments = []
    const [x] = upcomingDues(d, buildIndex(d), '2026-12-16')
    expect(x).toMatchObject({ kind: 'cobro', what: 'Arrendamiento', balance: 300, to: '/produccion/arrendamientos?pagar=ar2' })
  })
})

describe('movimientos de stock', () => {
  it('los traslados son internos y se compensan', () => {
    const db = createSeed('2026-12-20')
    const moves = stockMoves(db, buildIndex(db)).filter((m) => m.internal)
    expect(moves.length).toBeGreaterThan(0)
    const net = moves.reduce((t, m) => t + (m.direction === 'Entrada' ? m.kg : -m.kg), 0)
    expect(Math.abs(net)).toBeLessThan(1)
  })
})
