/** Fase 1: monedas por operación, cuentas en dólares, cheques y reportes en ARS/USD. */
import { describe, expect, it } from 'vitest'
import { createSeed } from './seed'
import { accountBalance, balanceInOpCurrency, buildIndex, flows, latestRate, mvARS, saleBalance, saleTotal, settledARS, totalCash } from './selectors'
import { buildReport, converter } from '../lib/report'
import { chequeSummary, depositCheque, markDebited, rejectCheque } from '../lib/cheques'
import type { DB, Movement, Sale } from './types'

const TODAY = '2026-12-09'
function base(): DB {
  const d = structuredClone(createSeed(TODAY))
  Object.assign(d, { movements: [], purchases: [], sales: [], adjustments: [], harvests: [], crewJobs: [], invoices: [], cheques: [] })
  d.fxRates = [{ id: 'f1', date: '2026-01-01', rate: 1000, source: 'test' }, { id: 'f2', date: '2026-06-01', rate: 1200, source: 'test' }]
  return d
}
const sale = (x: Partial<Sale>): Sale => ({ id: 'v1', number: 'V-1', date: '2026-01-10', clientId: 'cl-atl', productId: 'p-val', locationId: 'l-emp', kg: 10_000, pricePerKg: 0.5, expenses: 0, activity: 'Producción propia', status: 'Entregada', dueDate: '2026-02-10', notes: '', createdAt: '', currency: 'USD', fxRate: 1000, unit: 'bolsa25', unitKg: 25, ...x })
const mov = (x: Partial<Movement>): Movement => ({ id: 'm1', number: 'M-1', type: 'ingreso', date: '2026-06-05', amount: 0, categoryId: 'c-vcb', activity: 'Producción propia', accountId: 'a-nac', method: 'Transferencia', description: '', receipt: '', notes: '', createdAt: '', currency: 'ARS', ...x })

describe('operaciones en dólares', () => {
  it('una venta en USD vale en pesos al tipo de cambio de la operación', () => {
    const s = sale({})
    expect(saleTotal(s)).toBe(5_000_000) // US$ 5.000 × 1.000
  })

  it('cobrar en pesos a otro tipo de cambio baja la deuda en dólares', () => {
    const d = base()
    d.sales.push(sale({}))
    // Se cobran $ 3.600.000 cuando el dólar está a 1.200 → US$ 3.000
    d.movements.push(mov({ amount: 3_600_000, fxRate: 1200, link: { kind: 'sale', id: 'v1' } }))
    const idx = buildIndex(d)
    expect(settledARS(d.movements[0], d.sales[0])).toBe(3_000_000) // US$ 3.000 al tipo de la operación
    expect(balanceInOpCurrency(saleBalance(d.sales[0], idx), d.sales[0])).toBe(2_000) // quedan US$ 2.000
  })

  it('cobrar en una cuenta en dólares cancela directo en dólares', () => {
    const d = base()
    d.sales.push(sale({}))
    d.movements.push(mov({ accountId: 'a-usd', currency: 'USD', amount: 5_000, fxRate: 1200, link: { kind: 'sale', id: 'v1' } }))
    expect(saleBalance(d.sales[0], buildIndex(d))).toBe(0)
    expect(mvARS(d.movements[0])).toBe(6_000_000) // en el flujo de caja cuenta a 1.200
  })

  it('las cuentas en dólares llevan su saldo en dólares y el total se valúa al último tipo de cambio', () => {
    const d = base()
    const usd = d.accounts.find((a) => a.currency === 'USD')!
    d.movements.push(mov({ accountId: usd.id, currency: 'USD', amount: 500, fxRate: 1200 }))
    expect(accountBalance(d, usd.id)).toBe(usd.openingBalance + 500)
    const ars = d.accounts.filter((a) => a.currency === 'ARS').reduce((s, a) => s + a.openingBalance, 0)
    expect(latestRate(d)).toBe(1200)
    expect(totalCash(d)).toBe(ars + (usd.openingBalance + 500) * 1200)
  })

  it('una transferencia entre pesos y dólares (compra de dólares) no es ingreso ni egreso', () => {
    const d = base()
    d.movements.push(mov({ id: 't1', type: 'egreso', accountId: 'a-nac', amount: 1_200_000, transferId: 'tr' }))
    d.movements.push(mov({ id: 't2', type: 'ingreso', accountId: 'a-usd', currency: 'USD', amount: 1_000, fxRate: 1200, transferId: 'tr' }))
    expect(flows(d, { from: '2026-01-01', to: '2026-12-31' })).toEqual({ income: 0, expense: 0 })
  })
})

describe('reportes en dólares', () => {
  it('cada importe se pasa a dólares con el tipo de cambio de su fecha', () => {
    const d = base()
    d.movements.push(mov({ id: 'a', date: '2026-02-01', amount: 1_000_000 })) // a 1.000 → US$ 1.000
    d.movements.push(mov({ id: 'b', date: '2026-07-01', amount: 1_200_000 })) // a 1.200 → US$ 1.000
    const conv = converter(d, 'USD')
    expect(flows(d, { from: '2026-01-01', to: '2026-12-31' }, conv).income).toBeCloseTo(2_000, 6)
    const r = buildReport(d, 'anio', 0, TODAY, 'USD')
    expect(r.currency).toBe('USD')
    expect(r.income).toBeCloseTo(2_000, 6)
    expect(buildReport(d, 'anio', 0, TODAY, 'ARS').income).toBe(2_200_000)
  })
})

describe('cheques', () => {
  function withCheque(status: 'En cartera' | 'Emitido' = 'En cartera') {
    const d = base()
    d.sales.push(sale({ currency: 'ARS', fxRate: undefined, pricePerKg: 500 })) // $ 5.000.000
    const received = status === 'En cartera'
    d.movements.push(mov({ id: 'cob', accountId: received ? 'a-cartera' : 'a-nac', type: received ? 'ingreso' : 'egreso', amount: 2_000_000, method: 'Echeq', link: received ? { kind: 'sale', id: 'v1' } : undefined }))
    d.cheques.push({ id: 'ch1', direction: received ? 'recibido' : 'emitido', kind: 'Echeq', number: '123', bank: 'BNA', drawer: 'Cliente', amount: 2_000_000, currency: 'ARS', issueDate: '2026-06-05', dueDate: '2026-07-05', status, movementId: 'cob', history: [], notes: '' })
    return d
  }

  it('cobrar con e-cheq baja la deuda y deja la plata en la cartera', () => {
    const d = withCheque()
    expect(saleBalance(d.sales[0], buildIndex(d))).toBe(3_000_000)
    expect(accountBalance(d, 'a-cartera')).toBe(2_000_000)
    expect(chequeSummary(d.cheques, '2026-07-05').toDeposit).toHaveLength(1)
  })

  it('no se puede depositar antes de la fecha de pago', () => {
    const d = withCheque()
    expect(() => depositCheque(d, 'ch1', 'a-nac', '2026-07-01')).toThrow(/Todavía no/)
  })

  it('depositar pasa la plata de la cartera al banco sin contarla como ingreso', () => {
    const d = withCheque()
    const nac = accountBalance(d, 'a-nac')
    depositCheque(d, 'ch1', 'a-nac', '2026-07-06')
    expect(accountBalance(d, 'a-cartera')).toBe(0)
    expect(accountBalance(d, 'a-nac')).toBe(nac + 2_000_000)
    expect(d.cheques[0].status).toBe('Acreditado')
    expect(flows(d, { from: '2026-07-06', to: '2026-07-06' })).toEqual({ income: 0, expense: 0 })
  })

  it('si lo rechazan, sale del banco y la deuda del cliente vuelve', () => {
    const d = withCheque()
    depositCheque(d, 'ch1', 'a-nac', '2026-07-06')
    const nac = accountBalance(d, 'a-nac')
    rejectCheque(d, 'ch1', '2026-07-08', 'Sin fondos')
    expect(d.cheques[0].status).toBe('Rechazado')
    expect(accountBalance(d, 'a-nac')).toBe(nac - 2_000_000)
    expect(saleBalance(d.sales[0], buildIndex(d))).toBe(5_000_000)
  })

  it('un cheque en dólares se deposita con el tipo de cambio del cobro', () => {
    const d = base()
    d.accounts.push({ id: 'a-cusd', name: 'Cartera USD', kind: 'Valores', openingBalance: 0, currency: 'USD' }, { id: 'a-busd', name: 'Banco USD', kind: 'Banco', openingBalance: 0, currency: 'USD' })
    d.movements.push(mov({ id: 'cob', accountId: 'a-cusd', amount: 3000, currency: 'USD', fxRate: 1200, method: 'Echeq' }))
    d.cheques.push({ id: 'ch1', direction: 'recibido', kind: 'Echeq', number: '9', bank: 'BNA', drawer: 'Cliente', amount: 3000, currency: 'USD', issueDate: '2026-06-05', dueDate: '2026-07-05', status: 'En cartera', movementId: 'cob', history: [], notes: '' })
    depositCheque(d, 'ch1', 'a-busd', '2026-07-06')
    expect(accountBalance(d, 'a-cusd')).toBe(0)
    expect(accountBalance(d, 'a-busd')).toBe(3000)
    const moved = d.movements.filter((m) => m.transferId)
    expect(moved.map(mvARS)).toEqual([3_600_000, 3_600_000])
  })

  it('un cheque propio se marca como debitado', () => {
    const d = withCheque('Emitido')
    markDebited(d, 'ch1', '2026-07-05')
    expect(d.cheques[0].status).toBe('Debitado')
    expect(() => markDebited(d, 'ch1', '2026-07-05')).toThrow(/no está pendiente/)
  })
})

describe('demo de la fase 1', () => {
  const demo = createSeed(TODAY)
  it('tiene ventas en dólares, cargas en bolsas y cheques coherentes con la cartera', () => {
    expect(demo.sales.some((s) => s.currency === 'USD' && s.fxRate! > 0)).toBe(true)
    expect(demo.sales.some((s) => s.unit === 'bolsa20' && s.unitKg === 20)).toBe(true)
    const wallet = demo.cheques.filter((c) => c.status === 'En cartera').reduce((s, c) => s + c.amount, 0)
    expect(accountBalance(demo, 'a-cartera')).toBe(wallet)
  })
  it('las ventas en dólares cobradas no quedan con restos por diferencia de cambio', () => {
    const idx = buildIndex(demo)
    for (const s of demo.sales.filter((x) => x.currency === 'USD')) {
      const usd = balanceInOpCurrency(saleBalance(s, idx), s)
      expect(usd < 0.5 || usd > 50).toBe(true)
    }
    expect(demo.cheques.some((c) => c.direction === 'emitido')).toBe(true)
  })
  it('ninguna cuenta queda en negativo', () => {
    for (const a of demo.accounts) expect(accountBalance(demo, a.id)).toBeGreaterThanOrEqual(0)
  })
})
