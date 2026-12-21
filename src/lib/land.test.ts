/** Fase 2: lotes físicos, tenencia, arrendamientos (fijo, especie, porcentaje) y canon de riego. */
import { describe, expect, it } from 'vitest'
import { createSeed } from '../data/seed'
import { migrateTo, asDB, type RawData } from '../data/migrations'
import type { CanonInstallment, DB, Lease, Movement } from '../data/types'
import { canonStatus, inCurrency, landAlerts, leaseHarvestKg, leaseSummary, plotRotation, setTenancy, splitInstallments, tenancyOf, waterSummary } from './land'

const TODAY = '2026-12-09'
const demo = createSeed(TODAY)

function base(): DB {
  const d = structuredClone(demo)
  Object.assign(d, { movements: [], adjustments: [], harvests: [], leases: [], canonInstallments: [], irrigationTurns: [], waterRights: [], tenancies: [] })
  d.plots = [
    { id: 'pa', fieldId: 'f-sjv', name: 'Lote A', hectares: 10, soilType: 'Franco', irrigable: true, notes: '' },
    { id: 'pb', fieldId: 'f-sjv', name: 'Lote B', hectares: 15, soilType: 'Franco', irrigable: false, notes: '' },
  ]
  d.lots = [
    { id: 'la', fieldId: 'f-sjv', campaignId: 'cp-2', plotId: 'pa', name: 'Lote A', hectares: 10, productId: 'p-val', sowingDate: '2026-08-01', status: 'Cosechado', expectedYieldKgHa: 50000, irrigation: 'Gravitacional' },
    { id: 'la0', fieldId: 'f-sjv', campaignId: 'cp-1', plotId: 'pa', name: 'Lote A', hectares: 10, productId: 'p-mor', sowingDate: '2025-08-01', status: 'Cosechado', expectedYieldKgHa: 40000, irrigation: 'Gravitacional' },
  ]
  return d
}
const lease = (x: Partial<Lease>): Lease => ({
  id: 'ar1', number: 'ARR-001', direction: 'tomado', partyName: 'Pérez', plotIds: ['pa', 'pb'], campaignId: 'cp-2', startDate: '2026-07-01', endDate: '2027-06-30',
  priceType: 'fijo', currency: 'ARS', installments: [{ id: 'c1', dueDate: '2026-09-01', amount: 1_000_000, note: '' }, { id: 'c2', dueDate: '2027-03-01', amount: 1_000_000, note: '' }], notes: '', ...x,
})
const mov = (x: Partial<Movement>): Movement => ({ id: 'm1', number: 'M-1', type: 'egreso', date: '2026-09-01', amount: 0, categoryId: 'c-arr', activity: 'Producción propia', accountId: 'a-nac', method: 'Transferencia', description: '', receipt: '', notes: '', createdAt: '', currency: 'ARS', ...x })

describe('arrendamiento a monto fijo', () => {
  it('suma lo pagado, el saldo y lo vencido', () => {
    const d = base()
    const l = lease({})
    d.leases.push(l)
    d.movements.push(mov({ amount: 600_000, link: { kind: 'lease', id: 'ar1' } }))
    const s = leaseSummary(d, l, TODAY)
    expect(s.unit).toBe('money')
    expect(s.due).toBe(2_000_000)
    expect(s.paid).toBe(600_000)
    expect(s.balance).toBe(1_400_000)
    expect(s.overdue).toBe(400_000) // venció la cuota 1 y se pagó una parte
    expect(s.nextDue).toEqual({ date: '2026-09-01', amount: 400_000 })
    expect(s.hectares).toBe(25)
  })

  it('un contrato en dólares pagado en pesos se convierte al tipo de cambio del pago', () => {
    const d = base()
    const l = lease({ currency: 'USD', installments: [{ id: 'c1', dueDate: '2026-09-01', amount: 5_000, note: '' }] })
    d.leases.push(l)
    d.movements.push(mov({ amount: 3_000_000, fxRate: 1_200, link: { kind: 'lease', id: 'ar1' } }))
    expect(inCurrency(d.movements[0], 'USD')).toBe(2_500)
    const s = leaseSummary(d, l, TODAY)
    expect(s.paid).toBe(2_500)
    expect(s.overdue).toBe(2_500)
  })

  it('sin pagos ni vencimientos no hay nada vencido', () => {
    const d = base()
    const l = lease({ installments: [{ id: 'c1', dueDate: '2027-01-15', amount: 500_000, note: '' }] })
    d.leases.push(l)
    const s = leaseSummary(d, l, TODAY)
    expect(s.overdue).toBe(0)
    expect(s.balance).toBe(500_000)
  })
})

describe('arrendamiento en especie y por porcentaje', () => {
  it('en especie se cuenta en kg según el peso de la bolsa y descuenta lo entregado del stock', () => {
    const d = base()
    const l = lease({ priceType: 'especie', kindProductId: 'p-val', kindUnit: 'bolsa25', kindUnitKg: 25, installments: [{ id: 'c1', dueDate: '2026-10-01', amount: 400, note: '' }] })
    d.leases.push(l)
    d.adjustments.push({ id: 'aj1', date: '2026-10-02', productId: 'p-val', locationId: 'l-emp', kg: -6_000, reason: 'pago', ref: { kind: 'lease', id: 'ar1' } })
    const s = leaseSummary(d, l, TODAY)
    expect(s.unit).toBe('kg')
    expect(s.due).toBe(10_000) // 400 bolsas × 25 kg
    expect(s.paid).toBe(6_000)
    expect(s.overdue).toBe(4_000)
  })

  it('por porcentaje se calcula sobre lo cosechado en los lotes del contrato y vence al final', () => {
    const d = base()
    const l = lease({ priceType: 'porcentaje', percent: 10, kindProductId: 'p-val', kindUnit: 'kg', kindUnitKg: 1, installments: [{ id: 'c1', dueDate: '2027-06-30', amount: 0, note: '' }] })
    d.leases.push(l)
    d.harvests.push({ id: 'h1', date: '2026-11-01', lotId: 'la', productId: 'p-val', locationId: 'l-emp', kg: 400_000, notes: '' })
    d.harvests.push({ id: 'h0', date: '2025-11-01', lotId: 'la0', productId: 'p-mor', locationId: 'l-emp', kg: 999_999, notes: '' }) // otra campaña: no cuenta
    expect(leaseHarvestKg(d, l)).toBe(400_000)
    const s = leaseSummary(d, l, TODAY)
    expect(s.due).toBe(40_000)
    expect(s.overdue).toBe(0) // todavía no terminó el contrato
    expect(leaseSummary(d, l, '2027-07-01').overdue).toBe(40_000)
  })
})

describe('cuotas, canon y tenencia', () => {
  it('reparte el total en cuotas iguales y la última absorbe el redondeo', () => {
    const c = splitInstallments(1_000_000, 3, '2026-07-01', 3)
    expect(c.map((x) => x.amount)).toEqual([333_333, 333_333, 333_334])
    expect(c.map((x) => x.dueDate)).toEqual(['2026-07-01', '2026-10-01', '2027-01-01'])
    expect(c.reduce((s, x) => s + x.amount, 0)).toBe(1_000_000)
  })

  it('el estado de una cuota de canon depende de los pagos y del vencimiento', () => {
    const d = base()
    const c: CanonInstallment = { id: 'cn1', waterRightId: 'w1', period: 'T1', dueDate: '2026-11-30', amount: 100_000, currency: 'ARS' }
    d.waterRights.push({ id: 'w1', fieldId: 'f-sjv', consortium: 'CORFO', rightHa: 20, notes: '' })
    d.canonInstallments.push(c)
    expect(canonStatus(d, c, TODAY).status).toBe('Vencida')
    expect(canonStatus(d, c, '2026-11-01').status).toBe('Pendiente')
    d.movements.push(mov({ amount: 40_000, link: { kind: 'canon', id: 'cn1' } }))
    expect(canonStatus(d, c, '2026-11-01')).toEqual({ paid: 40_000, balance: 60_000, status: 'Parcial' })
    d.movements.push(mov({ id: 'm2', amount: 60_000, link: { kind: 'canon', id: 'cn1' } }))
    expect(canonStatus(d, c, TODAY).status).toBe('Pagada')
    d.irrigationTurns.push({ id: 't1', plotId: 'pa', date: '2026-11-20', hours: 12, notes: '' }, { id: 't2', plotId: 'pa', date: '2025-01-01', hours: 99, notes: '' })
    expect(waterSummary(d, 'f-sjv', TODAY)).toEqual({ rightHa: 20, owed: 0, overdue: 0, hoursYear: 12 })
  })

  it('la rotación de un lote físico sigue el orden de las campañas', () => {
    const d = base()
    expect(plotRotation(d, 'pa').map((l) => l.productId)).toEqual(['p-mor', 'p-val'])
    expect(plotRotation(d, 'pb')).toEqual([])
  })

  it('la tenencia se crea o se actualiza por lote y campaña', () => {
    const d = base()
    setTenancy(d, 'pa', 'cp-2', 'arrendado', 'ar1')
    setTenancy(d, 'pa', 'cp-2', 'propio')
    expect(d.tenancies).toHaveLength(1)
    expect(tenancyOf(d, 'pa', 'cp-2')).toMatchObject({ kind: 'propio', leaseId: undefined })
    expect(tenancyOf(d, 'pa', 'cp-1')).toBeUndefined()
  })

  it('avisa las cuotas vencidas de arrendamientos y canon', () => {
    const d = base()
    d.leases.push(lease({}))
    d.waterRights.push({ id: 'w1', fieldId: 'f-sjv', consortium: 'CORFO', rightHa: 20, notes: '' })
    d.canonInstallments.push({ id: 'cn1', waterRightId: 'w1', period: 'T1', dueDate: '2026-11-30', amount: 100_000, currency: 'ARS' }, { id: 'cn2', waterRightId: 'w1', period: 'T2', dueDate: '2026-12-15', amount: 100_000, currency: 'ARS' })
    const a = landAlerts(d, TODAY)
    expect(a.find((x) => x.kind === 'arrendamiento')).toMatchObject({ severity: 'critical', amount: 1_000_000 })
    expect(a.find((x) => x.id === 'canon-late')).toMatchObject({ amount: 100_000 })
    expect(a.find((x) => x.id === 'canon-next')).toMatchObject({ amount: 100_000 })
  })
})

describe('datos de ejemplo y migración v6', () => {
  it('cada siembra tiene su lote físico y la tenencia de su campaña', () => {
    for (const l of demo.lots) {
      expect(l.plotId, l.id).toBeTruthy()
      expect(demo.plots.some((p) => p.id === l.plotId)).toBe(true)
      expect(tenancyOf(demo, l.plotId!, l.campaignId), l.id).toBeDefined()
    }
  })

  it('el arrendamiento de ejemplo tiene pagos vinculados y no queda con saldo negativo', () => {
    const l = demo.leases[0]
    expect(l).toBeDefined()
    const s = leaseSummary(demo, l, TODAY)
    expect(s.paid).toBeGreaterThan(0)
    expect(s.paid).toBeLessThanOrEqual(s.due + 0.5)
  })

  it('volver a la versión 5 y migrar de nuevo reconstruye los lotes físicos', () => {
    const down = migrateTo(structuredClone(demo) as unknown as RawData, 5).data
    expect((down as Record<string, unknown>).plots).toBeUndefined()
    const up = asDB(migrateTo(down, 6).data)
    expect(up.lots.every((l) => up.plots.some((p) => p.id === l.plotId))).toBe(true)
    // Lotes con el mismo nombre en el mismo campo son el mismo lote físico en distintas campañas
    const byName = new Map<string, Set<string>>()
    for (const l of up.lots) byName.set(`${l.fieldId}|${l.name.toLowerCase()}`, (byName.get(`${l.fieldId}|${l.name.toLowerCase()}`) ?? new Set()).add(l.plotId!))
    for (const ids of byName.values()) expect(ids.size).toBe(1)
  })
})

describe('cuotas en cualquier zona horaria', () => {
  it('la fecha de cada cuota no se corre un día', () => {
    expect(splitInstallments(300, 3, '2026-01-15', 1).map((c) => c.dueDate)).toEqual(['2026-01-15', '2026-02-15', '2026-03-15'])
  })
  it('las cuotas que arrancan un 31 caen el último día de los meses cortos', () => {
    expect(splitInstallments(400, 4, '2026-01-31', 1).map((c) => c.dueDate)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'])
    expect(splitInstallments(200, 2, '2027-11-30', 3).map((c) => c.dueDate)).toEqual(['2027-11-30', '2028-02-29'])
  })
})
