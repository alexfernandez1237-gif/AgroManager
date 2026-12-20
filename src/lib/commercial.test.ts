/** Fase 5: comercial — consignaciones, pagos y cobros a cuenta, cuenta corriente, avisos y migración v9. */
import { describe, expect, it } from 'vitest'
import { createSeed } from '../data/seed'
import { ACCRUED_LINKS, buildIndex, reopenSales, computeAlerts, purchaseBalance, saleBalance, saleTotal, upcomingDues } from '../data/selectors'
import { migrateTo, type RawData } from '../data/migrations'
import type { DB, Movement, Purchase, Sale } from '../data/types'
import { rejectCheque } from './cheques'
import { releaseLinks } from './onaccount'
import { applyCredits, applyOnAccount, CommercialError, commercialAlerts, defaultSaleType, onAccountOf, partyLedger, partyUsage, registerOnAccount, settleConsignment, voidSale, typeFromName, unusualKg } from './commercial'

const TODAY = '2026-12-09'
const demo = createSeed(TODAY)

function base(): DB {
  const d = structuredClone(demo)
  Object.assign(d, { movements: [], purchases: [], sales: [], adjustments: [], cheques: [], invoices: [], crewJobs: [], settlements: [], harvests: [], inputMoves: [], fieldTasks: [], leases: [], canonInstallments: [] })
  return d
}
const sale = (x: Partial<Sale> = {}): Sale => ({
  id: 's1', number: 'V-0001', date: '2026-11-01', clientId: 'cl-ave', productId: 'p-val', locationId: 'l-emp', kg: 10_000, pricePerKg: 400, expenses: 0,
  activity: 'Producción propia', status: 'Entregada', dueDate: '2026-11-11', notes: '', createdAt: '', currency: 'ARS', unit: 'kg', unitKg: 1, ...x,
})
const purchase = (x: Partial<Purchase> = {}): Purchase => ({
  id: 'p1', number: 'C-0001', date: '2026-11-20', supplierId: 'pr-fer', productId: 'p-val', locationId: 'l-aco', kg: 20_000, pricePerKg: 300, freight: 0, extraCosts: 0,
  dueDate: '2026-12-20', notes: '', createdAt: '', currency: 'ARS', unit: 'kg', unitKg: 1, ...x,
})
const collect = (d: DB, saleId: string, amount: number, date = '2026-11-25', extra: Partial<Movement> = {}) =>
  d.movements.push({ id: `m-${d.movements.length}`, number: '', type: 'ingreso', date, amount, currency: 'ARS', categoryId: 'c-vcb', activity: 'Producción propia', accountId: 'a-nac', method: 'Transferencia', description: '', receipt: '', notes: '', link: { kind: 'sale', id: saleId }, partyId: 'cl-ave', createdAt: '', ...extra } as Movement)
const liq = { date: '2026-11-12', number: 'LP 1', kgSold: 9_800, pricePerKg: 500, commissionPct: 10, charges: 100_000, dueDate: '2026-11-20' }

describe('consignación', () => {
  it('liquidada vale el neto: bruto − comisión − gastos; la merma queda registrada', () => {
    const d = base()
    d.sales.push(sale({ saleType: 'Consignación', consignment: { commissionPct: 10, charges: 0 } }))
    settleConsignment(d, 's1', liq)
    const s = d.sales[0]
    // 9.800 kg × $ 500 = 4.900.000; − 10 % = 4.410.000; − 100.000 de gastos
    expect(saleTotal(s)).toBe(4_310_000)
    expect(s.consignment).toMatchObject({ kgSold: 9_800, settledDate: '2026-11-12', number: 'LP 1' })
    expect(s.dueDate).toBe('2026-11-20')
  })
  it('valida lo que dice la liquidación', () => {
    const d = base()
    d.sales.push(sale({ saleType: 'Consignación', consignment: { commissionPct: 10, charges: 0 } }), sale({ id: 's2', saleType: 'Cuenta corriente' }))
    expect(() => settleConsignment(d, 's2', liq)).toThrow('no es en consignación')
    expect(() => settleConsignment(d, 's1', { ...liq, kgSold: 12_000 })).toThrow(/más kilos/)
    expect(() => settleConsignment(d, 's1', { ...liq, date: '2026-10-01' })).toThrow(/anterior al envío/)
    expect(() => settleConsignment(d, 's1', { ...liq, commissionPct: 45 })).toThrow(/entre 0 y 30/)
    expect(() => settleConsignment(d, 's1', { ...liq, charges: 10_000_000 })).toThrow(CommercialError)
    collect(d, 's1', 4_500_000)
    expect(() => settleConsignment(d, 's1', liq)).toThrow(/Ya se cobraron/)
  })
  it('sin liquidar: no vence ni aparece como deuda vencida, pero avisa a los 15 días', () => {
    const d = base()
    d.sales.push(sale({ saleType: 'Consignación', consignment: { commissionPct: 10, charges: 0 }, dueDate: '2026-11-05' }))
    const idx = buildIndex(d)
    expect(computeAlerts(d, TODAY).some((a) => a.id === 'cob-cl-ave')).toBe(false)
    const due = upcomingDues(d, idx, TODAY).find((x) => x.number.startsWith('V-0001'))
    expect(due?.overdue).toBe(false)
    expect(due?.number).toContain('consignación a liquidar')
    const a = commercialAlerts(d, TODAY).find((x) => x.id === 'consig')!
    expect(a.title).toBe('1 consignación sin liquidar')
    expect(a.amount).toBe(4_000_000)
    expect(commercialAlerts(d, '2026-11-10').some((x) => x.id === 'consig')).toBe(false)
  })
})

describe('pagos y cobros a cuenta', () => {
  it('un anticipo no es gasto hasta la compra (se cuenta por lo devengado)', () => {
    expect(ACCRUED_LINKS.has('onAccount')).toBe(true)
  })
  it('se imputa a una compra; si sobra, se divide y el resto queda a cuenta', () => {
    const d = base()
    d.purchases.push(purchase({ kg: 2_000, pricePerKg: 300 })) // 600.000
    const m = registerOnAccount(d, { kind: 'supplier', partyId: 'pr-fer', date: '2026-11-10', amount: 1_000_000, accountId: 'a-nac', method: 'Transferencia', notes: '' })
    expect(m.link).toEqual({ kind: 'onAccount', id: 'pr-fer' })
    const r = applyOnAccount(d, m.id, 'p1')
    expect(r).toEqual({ applied: 600_000, rest: 400_000 })
    expect(purchaseBalance(d.purchases[0], buildIndex(d))).toBe(0)
    expect(onAccountOf(d, 'pr-fer').map((x) => x.amount)).toEqual([400_000])
    // la parte imputada recuerda de qué pago salió (para el recibo)
    expect(d.movements.find((x) => x.link?.kind === 'purchase')?.splitFrom).toBe(m.id)
    // el total de los movimientos no cambia
    expect(d.movements.reduce((t, x) => t + x.amount, 0)).toBe(1_000_000)
    expect(() => applyOnAccount(d, onAccountOf(d, 'pr-fer')[0].id, 'p1')).toThrow(/ya está saldada/)
  })
  it('un cobro a cuenta se imputa a una venta del mismo cliente (no de otro)', () => {
    const d = base()
    d.sales.push(sale(), sale({ id: 's2', clientId: 'cl-sur' }))
    const m = registerOnAccount(d, { kind: 'client', partyId: 'cl-ave', date: '2026-11-10', amount: 1_500_000, accountId: 'a-nac', method: 'Transferencia', notes: '' })
    expect(() => applyOnAccount(d, m.id, 's2')).toThrow(/otro cliente/)
    applyOnAccount(d, m.id, 's1')
    expect(saleBalance(d.sales[0], buildIndex(d))).toBe(2_500_000)
    expect(d.sales[0].status).toBe('Entregada') // todavía debe
    const m2 = registerOnAccount(d, { kind: 'client', partyId: 'cl-ave', date: '2026-11-12', amount: 3_000_000, accountId: 'a-nac', method: 'Transferencia', notes: '' })
    applyOnAccount(d, m2.id, 's1')
    expect(d.sales[0].status).toBe('Cerrada') // saldada: se cierra como con un cobro común
    expect(onAccountOf(d, 'cl-ave').map((x) => x.amount)).toEqual([500_000])
  })
  it('anular una venta deja lo cobrado a cuenta del cliente', () => {
    const d = base()
    d.sales.push(sale()) // 4.000.000
    collect(d, 's1', 1_000_000)
    collect(d, 's1', 500_000)
    expect(voidSale(d, 's1')).toEqual({ paid: 1_500_000 })
    expect(d.sales[0].status).toBe('Anulada')
    expect(onAccountOf(d, 'cl-ave').map((m) => m.amount)).toEqual([1_000_000, 500_000])
    // la venta anulada no suma al debe; lo cobrado queda como saldo a favor
    expect(partyLedger(d, 'cl-ave', 'client')).toMatchObject({ balance: -1_500_000, onAccount: 1_500_000 })
    expect(() => voidSale(d, 's1')).toThrow(/ya está anulada/)
    // el saldo a favor se imputa a una venta nueva del mismo cliente
    d.sales.push(sale({ id: 's2', number: 'V-0002', kg: 2_000 })) // 800.000
    const [a, b] = onAccountOf(d, 'cl-ave')
    expect(applyOnAccount(d, a.id, 's2')).toEqual({ applied: 800_000, rest: 200_000 })
    expect(saleBalance(d.sales[1], buildIndex(d))).toBe(0)
    expect(onAccountOf(d, 'cl-ave').reduce((t, m) => t + m.amount, 0)).toBe(700_000)
    expect(b.link?.kind).toBe('onAccount')
  })
  it('un cobro con cheque rechazado no queda a favor del cliente', () => {
    const cheque = (id: string, movementId: string) => ({ id, direction: 'recibido' as const, kind: 'Cheque' as const, number: id, bank: 'Nación', drawer: 'Avellaneda', partyId: 'cl-ave', amount: 0, currency: 'ARS' as const, issueDate: '2026-11-25', dueDate: '2026-12-25', status: 'En cartera' as const, movementId, history: [], notes: '' })
    // venta anulada después del rechazo: el cobro y su contraasiento se cancelan dentro de la venta
    const d = base()
    d.sales.push(sale())
    collect(d, 's1', 1_000_000, '2026-11-25', { id: 'm-chq', method: 'Cheque' })
    collect(d, 's1', 300_000)
    d.cheques.push({ ...cheque('ch1', 'm-chq'), amount: 1_000_000 })
    rejectCheque(d, 'ch1', '2026-12-01', '')
    expect(voidSale(d, 's1')).toEqual({ paid: 300_000 })
    expect(partyLedger(d, 'cl-ave', 'client')).toMatchObject({ balance: -300_000, onAccount: 300_000 })
    // rechazo de un cobro a cuenta sin imputar
    const e = base()
    const m = registerOnAccount(e, { kind: 'client', partyId: 'cl-ave', date: '2026-11-10', amount: 500_000, accountId: 'a-nac', method: 'Cheque', notes: '' })
    e.cheques.push({ ...cheque('ch2', m.id), amount: 500_000 })
    rejectCheque(e, 'ch2', '2026-12-01', '')
    expect(onAccountOf(e, 'cl-ave')).toHaveLength(0)
    expect(partyLedger(e, 'cl-ave', 'client').balance).toBe(0)
  })
  it('una operación nueva usa lo que la parte dejó a cuenta, los más viejos primero', () => {
    const d = base()
    const reg = (date: string, amount: number, kind: 'client' | 'supplier' = 'client', partyId = 'cl-ave') => registerOnAccount(d, { kind, partyId, date, amount, accountId: 'a-nac', method: 'Transferencia', notes: '' })
    reg('2026-11-05', 300_000); reg('2026-11-01', 500_000); reg('2026-11-02', 900_000, 'client', 'cl-sur')
    d.sales.push(sale({ kg: 1_500, pricePerKg: 400 })) // 600.000
    expect(applyCredits(d, 's1')).toBe(2)
    expect(saleBalance(d.sales[0], buildIndex(d))).toBe(0)
    expect(onAccountOf(d, 'cl-ave').map((m) => [m.date, m.amount])).toEqual([['2026-11-05', 200_000]])
    expect(onAccountOf(d, 'cl-sur').map((m) => m.amount)).toEqual([900_000]) // de otro cliente: no se toca
    // compra: usa anticipos (egresos), no cobros
    reg('2026-11-03', 1_000_000, 'supplier', 'pr-fer')
    d.purchases.push(purchase({ kg: 2_000, pricePerKg: 300 }))
    expect(applyCredits(d, 'p1')).toBe(1)
    expect(purchaseBalance(d.purchases[0], buildIndex(d))).toBe(0)
    expect(onAccountOf(d, 'pr-fer').map((m) => m.amount)).toEqual([400_000])
    // sin nada a cuenta, no hace nada
    d.sales.push(sale({ id: 's2', clientId: 'cl-xyz' }))
    expect(applyCredits(d, 's2')).toBe(0)
  })
  it('una venta cerrada que vuelve a tener saldo (cheque rechazado) se reabre', () => {
    const prev = base()
    prev.sales.push(sale({ status: 'Cerrada' }))
    collect(prev, 's1', 4_000_000, '2026-11-25', { id: 'm-chq', method: 'Cheque' })
    prev.cheques.push({ id: 'ch1', direction: 'recibido', kind: 'Cheque', number: '1', bank: 'Nación', drawer: 'X', partyId: 'cl-ave', amount: 4_000_000, currency: 'ARS', issueDate: '2026-11-25', dueDate: '2026-12-25', status: 'En cartera', movementId: 'm-chq', history: [], notes: '' })
    const next = structuredClone(prev)
    rejectCheque(next, 'ch1', '2026-12-01', '')
    expect(reopenSales(prev, next).sales[0].status).toBe('Entregada')
    // sin cambios en el saldo, no toca nada (ni siquiera datos viejos inconsistentes)
    const odd = structuredClone(next); odd.sales[0].status = 'Cerrada'
    const same = structuredClone(odd)
    expect(reopenSales(odd, same)).toBe(same)
  })
  it('al borrar una operación, sus pagos quedan a cuenta de la parte (o sueltos si no hay a quién)', () => {
    const d = base()
    collect(d, 'x', 100, '2026-11-25', { id: 'a', link: { kind: 'herd', id: 'h1' } }) // cobro de cliente
    collect(d, 'x', 200, '2026-11-25', { id: 'b', type: 'egreso', link: { kind: 'herd', id: 'h1' }, reversal: true }) // contraasiento
    collect(d, 'x', 300, '2026-11-25', { id: 'c', type: 'egreso', link: { kind: 'task', id: 't1' } }) // pago a contratista
    releaseLinks(d, 'herd', 'h1', 'cl-ave')
    releaseLinks(d, 'task', 't1', 'pr-fer')
    expect(d.movements.map((m) => [m.id, m.link?.kind ?? null])).toEqual([['a', 'onAccount'], ['b', null], ['c', 'onAccount']])
    collect(d, 'x', 400, '2026-11-25', { id: 'e', type: 'egreso', link: { kind: 'load', id: 'l1' } })
    releaseLinks(d, 'load', 'l1', 'cl-ave') // un egreso no puede quedar a cuenta de un cliente: queda suelto
    expect(d.movements.find((m) => m.id === 'e')!.link).toBeUndefined()
  })
  it('valida el importe y la cuenta', () => {
    const d = base()
    expect(() => registerOnAccount(d, { kind: 'client', partyId: 'cl-ave', date: TODAY, amount: 0, accountId: 'a-nac', method: 'Efectivo', notes: '' })).toThrow(/mayor a cero/)
    expect(() => registerOnAccount(d, { kind: 'client', partyId: 'nadie', date: TODAY, amount: 10, accountId: 'a-nac', method: 'Efectivo', notes: '' })).toThrow(/Elegí el cliente/)
  })
  it('avisa los anticipos viejos sin imputar', () => {
    const d = base()
    registerOnAccount(d, { kind: 'supplier', partyId: 'pr-fer', date: '2026-11-01', amount: 2_000_000, accountId: 'a-nac', method: 'Transferencia', notes: '' })
    registerOnAccount(d, { kind: 'client', partyId: 'cl-sur', date: '2026-12-05', amount: 500_000, accountId: 'a-nac', method: 'Transferencia', notes: '' })
    const a = commercialAlerts(d, TODAY)
    expect(a.find((x) => x.id === 'acta-pr-fer')).toMatchObject({ amount: 2_000_000, to: '/proveedores/pr-fer' })
    expect(a.some((x) => x.id === 'acta-cl-sur')).toBe(false) // tiene 4 días
  })
})

describe('cuenta corriente', () => {
  it('cliente: debe las ventas, haber los cobros (también a cuenta); saldo corrido', () => {
    const d = base()
    d.sales.push(sale(), sale({ id: 's2', number: 'V-0002', date: '2026-11-15', kg: 1_000 }), sale({ id: 's3', number: 'V-0003', status: 'Anulada' }))
    collect(d, 's1', 1_000_000)
    registerOnAccount(d, { kind: 'client', partyId: 'cl-ave', date: '2026-12-01', amount: 200_000, accountId: 'a-nac', method: 'Efectivo', notes: '' })
    const l = partyLedger(d, 'cl-ave', 'client')
    expect(l.lines.map((x) => [x.concept, x.debit, x.credit, x.balance])).toEqual([
      ['Venta V-0001', 4_000_000, 0, 4_000_000],
      ['Venta V-0002', 400_000, 0, 4_400_000],
      ['Cobro venta V-0001', 0, 1_000_000, 3_400_000],
      ['Cobro a cuenta (sin imputar)', 0, 200_000, 3_200_000],
    ])
    expect(l.balance).toBe(3_200_000)
    expect(l.onAccount).toBe(200_000)
  })
  it('una venta en dólares cobrada en pesos se cancela al tipo de cambio del cobro', () => {
    const d = base()
    d.sales.push(sale({ currency: 'USD', fxRate: 1_000, pricePerKg: 0.5, saleType: 'Exportación' })) // US$ 5.000 = $ 5.000.000
    // $ 2.400.000 a $ 1.200 = US$ 2.000, que a la cotización de la venta son $ 2.000.000
    collect(d, 's1', 2_400_000, '2026-11-25', { fxRate: 1_200 })
    const l = partyLedger(d, 'cl-ave', 'client')
    expect(l.lines[1].credit).toBe(2_000_000)
    expect(l.balance).toBe(3_000_000)
    expect(l.lines[0].detail).toContain('US$')
  })
  it('proveedor: haber las compras, debe los pagos y anticipos', () => {
    const d = base()
    d.purchases.push(purchase({ condition: 'A granel en el campo', terms: 'A 30 días' }))
    registerOnAccount(d, { kind: 'supplier', partyId: 'pr-fer', date: '2026-11-01', amount: 1_000_000, accountId: 'a-nac', method: 'Transferencia', notes: '' })
    const l = partyLedger(d, 'pr-fer', 'supplier')
    expect(l.lines.map((x) => [x.concept, x.debit, x.credit, x.balance])).toEqual([
      ['Anticipo (sin imputar)', 1_000_000, 0, -1_000_000],
      ['Compra C-0001', 0, 6_000_000, 5_000_000],
    ])
    expect(l.lines[1].detail).toContain('a granel en el campo')
  })
})

describe('tipos de venta y migración v9', () => {
  it('tipo habitual según el cliente', () => {
    expect(defaultSaleType('Mercado concentrador')).toBe('Consignación')
    expect(defaultSaleType('Comprador del exterior')).toBe('Exportación')
    expect(defaultSaleType('Verdulería / minorista')).toBe('Contado')
    expect(defaultSaleType('Cadena minorista')).toBe('Cuenta corriente')
    expect(defaultSaleType(undefined)).toBe('Cuenta corriente')
  })
  it('subir infiere el tipo; bajar conserva el total de la consignación liquidada y quita lo nuevo', () => {
    const d = base()
    d.sales.push(sale({ saleType: 'Consignación', consignment: { commissionPct: 10, charges: 0 } }), sale({ id: 's2', currency: 'USD', fxRate: 1_000, pricePerKg: 0.4 }), sale({ id: 's3', dueDate: '2026-11-01' }))
    settleConsignment(d, 's1', liq)
    d.purchases.push(purchase({ condition: 'Embolsada en el campo', terms: 'Contado', origin: { renspa: '06.876.0.00001/00' } }))
    registerOnAccount(d, { kind: 'supplier', partyId: 'pr-fer', date: '2026-11-01', amount: 1, accountId: 'a-nac', method: 'Efectivo', notes: '' })
    const v8 = migrateTo(d as unknown as RawData, 8).data as unknown as DB
    expect(v8.sales[0].saleType).toBeUndefined()
    expect(v8.sales[0].consignment).toBeUndefined()
    expect(Math.round(v8.sales[0].kg * v8.sales[0].pricePerKg)).toBe(4_310_000)
    expect(v8.purchases[0]).not.toHaveProperty('condition')
    expect(v8.movements[0].link).toBeUndefined()
    const v9 = migrateTo(v8 as unknown as RawData, 9).data as unknown as DB
    expect(v9.sales.map((s) => s.saleType)).toEqual(['Cuenta corriente', 'Exportación', 'Contado'])
  })
  it('la demo trae consignaciones, un comprador de Brasil, compras con RENSPA y anticipos', () => {
    const cons = demo.sales.filter((s) => s.saleType === 'Consignación')
    expect(cons.some((s) => s.consignment?.settledDate)).toBe(true)
    expect(cons.some((s) => !s.consignment?.settledDate)).toBe(true)
    const idx = buildIndex(demo)
    // el neto de cada liquidación es el total con que se cobró: nada cobrado de más
    const settled = cons.filter((x) => x.consignment?.settledDate)
    for (const s of settled) expect(idx.collected.get(s.id) ?? 0).toBeLessThanOrEqual(saleTotal(s) + 1)
    expect(settled.filter((s) => saleBalance(s, idx) === 0).length).toBeGreaterThan(0)
    expect(demo.clients.find((c) => c.id === 'cl-bra')?.type).toBe('Comprador del exterior')
    expect(demo.purchases.filter((p) => p.origin?.renspa).length).toBeGreaterThan(3)
    expect(onAccountOf(demo, 'pr-fer')).toHaveLength(1)
    expect(onAccountOf(demo, 'cl-sur')).toHaveLength(1)
  })
})

describe('tipo propuesto según el nombre', () => {
  it('clientes', () => {
    expect(typeFromName('client', 'Verdulería Sur')).toBe('Verdulería / minorista')
    expect(typeFromName('client', 'Supermercados del Valle')).toBe('Supermercado')
    expect(typeFromName('client', 'Puesto 12 Mercado Central')).toBe('Mercado concentrador')
    expect(typeFromName('client', 'Frigorífico Sur')).toBe('Frigorífico')
    expect(typeFromName('client', 'Juan Pérez')).toBeUndefined()
  })
  it('proveedores', () => {
    expect(typeFromName('supplier', 'Transportes Ruta 3')).toBe('Fletes')
    expect(typeFromName('supplier', 'Agroquímicos Luro')).toBe('Insumos')
    expect(typeFromName('supplier', 'Envases del Sur')).toBe('Envases')
    expect(typeFromName('supplier', 'Acme')).toBeUndefined()
  })
})

describe('cantidades fuera de lo normal', () => {
  it('avisa con 10 veces la mayor reciente o más de 1.000 t sin historial', () => {
    expect(unusualKg([30_000, 25_000], 2_500_000)).toEqual({ max: 30_000 })
    expect(unusualKg([30_000, 25_000], 60_000)).toBeUndefined()
    expect(unusualKg([1_000], 20_000)).toBeUndefined()
    expect(unusualKg([], 900_000)).toBeUndefined()
    expect(unusualKg([], 2_000_000)).toEqual({})
  })
})

describe('uso de clientes y proveedores', () => {
  it('cuenta todo lo que los referencia', () => {
    const db = createSeed('2026-12-10')
    const c = db.sales[0].clientId
    expect(partyUsage(db, c).some((x) => /ventas?$/.test(x))).toBe(true)
    expect(partyUsage(db, 'nadie')).toEqual([])
    const carrier = db.loads.find((l) => l.carrierId)?.carrierId
    if (carrier) expect(partyUsage(db, carrier).join(' ')).toMatch(/transportista/)
  })
})

describe('cuenta corriente de un contratista', () => {
  it('incluye las labores y los insumos con sus pagos, y el saldo coincide con lo que falta pagar', () => {
    const d = createSeed('2026-12-19')
    const { lines, balance } = partyLedger(d, 'pr-ctr', 'supplier')
    expect(lines.some((l) => l.concept.startsWith('Labor: '))).toBe(true)
    expect(lines.some((l) => l.concept.startsWith('Pago labor'))).toBe(true)
    expect(balance).toBe(4_125_000)
  })
})

describe('anticipo a un contratista', () => {
  it('se imputa a una labor pendiente y, si sobra, el resto sigue a cuenta', () => {
    const d = createSeed('2026-12-19')
    const t = d.fieldTasks.find((x) => x.mode === 'contratista' && x.contractorId === 'pr-ctr' && x.kind === 'Cosecha')!
    const due = t.hectares * t.costPerHa
    const { id } = registerOnAccount(d, { kind: 'supplier', partyId: 'pr-ctr', date: '2026-12-19', amount: due + 100_000, accountId: d.accounts.find((a) => a.currency === 'ARS')!.id, method: 'Transferencia', notes: '' })
    const r = applyOnAccount(d, id, t.id)
    expect(r.rest).toBe(100_000)
    expect(d.movements.filter((m) => m.link?.kind === 'task' && m.link.id === t.id).reduce((s, m) => s + m.amount, 0)).toBe(due)
    expect(() => applyOnAccount(d, id, t.id)).toThrow(/ya está saldada/)
  })
})

describe('labor nueva de un contratista con anticipo', () => {
  it('applyCredits usa el anticipo y deja el resto a cuenta', () => {
    const d = createSeed('2026-12-19')
    registerOnAccount(d, { kind: 'supplier', partyId: 'pr-ctr', date: '2026-12-01', amount: 1_000_000, accountId: d.accounts.find((a) => a.currency === 'ARS')!.id, method: 'Transferencia', notes: '' })
    d.fieldTasks.push({ id: 'ft-new', lotId: d.lots[0].id, date: '2026-12-19', kind: 'Pulverización', mode: 'contratista', contractorId: 'pr-ctr', hectares: 10, costPerHa: 60_000, currency: 'ARS', notes: '' })
    expect(applyCredits(d, 'ft-new')).toBe(1)
    expect(d.movements.filter((m) => m.link?.kind === 'task' && m.link.id === 'ft-new').reduce((s, m) => s + m.amount, 0)).toBe(600_000)
    expect(onAccountOf(d, 'pr-ctr').reduce((s, m) => s + m.amount, 0)).toBe(400_000)
  })
})
