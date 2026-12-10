/** Fase 4: mano de obra — destajo, anticipos, liquidaciones, imputación de sueldos y migración v8. */
import { describe, expect, it } from 'vitest'
import { createSeed } from '../data/seed'
import { ACCRUED_LINKS, buildIndex, crewJobBalance, crewJobTotal, operatingResult, payablesAt, settlementBalance } from '../data/selectors'
import { lotStats } from '../data/production'
import { migrateTo, asDB, type RawData } from '../data/migrations'
import type { CrewJob, DB, Movement } from '../data/types'
import { addAdvance, LaborError, laborAlerts, laborCostsByLot, monthsBetween, openAdvances, owedTo, pendingSalaryMonths, removeSettlement, saveSettlement, suggestedSalary } from './labor'

const TODAY = '2026-12-09'
const demo = createSeed(TODAY)

function base(): DB {
  const d = structuredClone(demo)
  Object.assign(d, { movements: [], crewJobs: [], settlements: [], employees: [], harvests: [], purchases: [], sales: [], adjustments: [], inputs: [], inputMoves: [], fieldTasks: [], leases: [], canonInstallments: [] })
  d.employees.push({ id: 'e1', name: 'Juan Pérez', cuil: '20-11111111-1', phone: '', position: 'Tractorista', pay: 'mensual', salary: 1_000_000, startDate: '2025-01-01', active: true, notes: '' })
  return d
}
const job = (x: Partial<CrewJob>): CrewJob => ({ id: 'j1', date: '2026-11-10', crewId: 'cr-ben', lotId: 'lt-6', task: 'Cosecha', workers: 10, days: 2, rate: 50_000, notes: '', ...x })
const pay = { accountId: 'a-caja', method: 'Efectivo' as const }

describe('trabajos por jornal y a destajo', () => {
  it('por jornal = personas × días × jornal; a destajo = cantidad × precio', () => {
    expect(crewJobTotal(job({}))).toBe(1_000_000)
    expect(crewJobTotal(job({ basis: 'bolsa', qty: 1200, rate: 700 }))).toBe(840_000)
    expect(crewJobTotal(job({ basis: 'bigbag', qty: 30, rate: 12_000, workers: 99 }))).toBe(360_000) // las personas no cambian el total
  })
  it('el costo a destajo va al lote', () => {
    const d = base()
    d.crewJobs.push(job({ basis: 'bolsa', qty: 1000, rate: 700 }))
    expect(lotStats(d, buildIndex(d)).find((s) => s.lot.id === 'lt-6')!.costByCategory.get('Mano de obra y cuadrillas')).toBe(700_000)
  })
})

describe('liquidaciones y anticipos', () => {
  it('neto = trabajos + sueldo + premios − descuentos − anticipos; el trabajo liquidado deja de estar pendiente', () => {
    const d = base()
    d.crewJobs.push(job({}))
    addAdvance(d, { kind: 'crew', id: 'cr-ben' }, { date: '2026-11-11', amount: 300_000, accountId: 'a-caja', method: 'Efectivo', notes: '' })
    const advId = d.movements[0].id
    expect(owedTo(d, buildIndex(d), { kind: 'crew', id: 'cr-ben' })).toEqual({ jobs: 1_000_000, settlements: 0, advances: 300_000, net: 700_000 })
    const st = saveSettlement(d, { date: '2026-11-15', from: '2026-11-01', to: '2026-11-15', target: { kind: 'crew', id: 'cr-ben' }, jobIds: ['j1'], salary: 0, extras: 50_000, deductions: 20_000, advanceIds: [advId], notes: '' })
    let idx = buildIndex(d)
    expect(crewJobBalance(d.crewJobs[0], idx)).toBe(0)
    expect(idx.settlementNet.get(st.id)).toBe(1_000_000 + 50_000 - 20_000 - 300_000)
    expect(settlementBalance(st, idx)).toBe(730_000)
    expect(payablesAt(d, '2026-11-30')).toBe(730_000)
    expect(openAdvances(d, idx, 'cr-ben')).toHaveLength(0)
    // Pago parcial y después el resto
    d.movements.push({ id: 'p1', number: 'M-9', type: 'egreso', date: '2026-11-16', amount: 500_000, currency: 'ARS', categoryId: 'c-cua', activity: 'Cuadrillas', accountId: 'a-caja', method: 'Efectivo', description: '', receipt: '', notes: '', link: { kind: 'settlement', id: st.id }, createdAt: '' } as Movement)
    idx = buildIndex(d)
    expect(settlementBalance(st, idx)).toBe(230_000)
    // Antes de la liquidación, lo pendiente era el trabajo (los anticipos no son deuda)
    expect(payablesAt(d, '2026-11-12')).toBe(1_000_000)
  })

  it('liquidar y pagar en el momento registra el pago del neto', () => {
    const d = base()
    const st = saveSettlement(d, { date: '2026-12-05', from: '2026-11-01', to: '2026-11-30', target: { kind: 'employee', id: 'e1' }, jobIds: [], salary: 1_000_000, extras: 0, deductions: 0, advanceIds: [], notes: '' }, pay)
    expect(d.movements).toHaveLength(1)
    expect(d.movements[0]).toMatchObject({ amount: 1_000_000, link: { kind: 'settlement', id: st.id }, type: 'egreso' })
    expect(settlementBalance(st, buildIndex(d))).toBe(0)
  })

  it('valida: nada para liquidar, anticipos mayores al bruto, trabajo ya liquidado, anticipo ya descontado', () => {
    const d = base()
    const t = { kind: 'crew' as const, id: 'cr-ben' }
    const input = { date: '2026-11-15', from: '2026-11-01', to: '2026-11-15', target: t, jobIds: [] as string[], salary: 0, extras: 0, deductions: 0, advanceIds: [] as string[], notes: '' }
    expect(() => saveSettlement(structuredClone(d), input)).toThrow(/nada para liquidar/)
    d.crewJobs.push(job({ workers: 1, days: 1, rate: 100_000 }))
    addAdvance(d, t, { date: '2026-11-11', amount: 150_000, accountId: 'a-caja', method: 'Efectivo', notes: '' })
    const adv = d.movements[0].id
    expect(() => saveSettlement(structuredClone(d), { ...input, jobIds: ['j1'], advanceIds: [adv] })).toThrow(LaborError)
    expect(() => saveSettlement(structuredClone(d), { ...input, jobIds: ['j1'], advanceIds: [adv] })).toThrow(/superan lo liquidado/)
    saveSettlement(d, { ...input, jobIds: ['j1'] })
    expect(() => saveSettlement(structuredClone(d), { ...input, jobIds: ['j1'] })).toThrow(/ya está pagado o liquidado/)
    saveSettlement(d, { ...input, extras: 200_000, advanceIds: [adv] })
    expect(() => saveSettlement(structuredClone(d), { ...input, extras: 500_000, advanceIds: [adv] })).toThrow(/ya se descontó/)
    expect(() => saveSettlement(structuredClone(d), { ...input, from: '2026-11-20', to: '2026-11-10', extras: 1 })).toThrow(/período/)
  })

  it('eliminar una liquidación borra sus pagos y deja otra vez pendientes los trabajos y los anticipos', () => {
    const d = base()
    d.crewJobs.push(job({}))
    addAdvance(d, { kind: 'crew', id: 'cr-ben' }, { date: '2026-11-11', amount: 200_000, accountId: 'a-caja', method: 'Efectivo', notes: '' })
    const st = saveSettlement(d, { date: '2026-11-15', from: '2026-11-01', to: '2026-11-15', target: { kind: 'crew', id: 'cr-ben' }, jobIds: ['j1'], salary: 0, extras: 0, deductions: 0, advanceIds: [d.movements[0].id], notes: '' }, pay)
    expect(d.movements).toHaveLength(2)
    removeSettlement(d, st.id)
    const idx = buildIndex(d)
    expect(d.movements).toHaveLength(1) // queda el anticipo
    expect(crewJobBalance(d.crewJobs[0], idx)).toBe(1_000_000)
    expect(openAdvances(d, idx, 'cr-ben')).toHaveLength(1)
  })
})

describe('sueldos', () => {
  it('meses del período y sueldo sugerido', () => {
    expect(monthsBetween('2026-11-01', '2026-11-30')).toBe(1)
    expect(monthsBetween('2026-10-01', '2026-11-30')).toBe(2)
    expect(monthsBetween('2026-11-01', '2026-11-15')).toBe(0.5)
    expect(suggestedSalary(base().employees[0], '2026-11-01', '2026-11-30')).toBe(1_000_000)
  })

  it('avisa los meses cerrados sin liquidar (hasta 3) y deja de avisar al liquidarlos', () => {
    const d = base()
    expect(pendingSalaryMonths(d, d.employees[0], TODAY)).toEqual(['2026-09', '2026-10', '2026-11'])
    saveSettlement(d, { date: '2026-12-05', from: '2026-09-01', to: '2026-10-31', target: { kind: 'employee', id: 'e1' }, jobIds: [], salary: 2_000_000, extras: 0, deductions: 0, advanceIds: [], notes: '' }, pay)
    expect(pendingSalaryMonths(d, d.employees[0], TODAY)).toEqual(['2026-11'])
    expect(laborAlerts(d, TODAY).some((a) => a.id === 'sal-e1' && a.detail === 'noviembre 2026')).toBe(true)
    d.employees[0].startDate = '2026-12-01'
    expect(pendingSalaryMonths(d, d.employees[0], TODAY)).toEqual([])
  })

  it('el sueldo se imputa a un lote o se prorratea por hectárea en la campaña, sin contar el pago dos veces', () => {
    const d = base()
    const cp = d.lots.find((l) => l.id === 'lt-6')!.campaignId
    const lots = d.lots.filter((l) => l.campaignId === cp && l.hectares > 0)
    const ha = lots.reduce((s, l) => s + l.hectares, 0)
    saveSettlement(d, { date: '2026-12-05', from: '2026-11-01', to: '2026-11-30', target: { kind: 'employee', id: 'e1' }, jobIds: [], salary: 1_000_000, extras: 0, deductions: 0, advanceIds: [], campaignId: cp, notes: '' }, pay)
    const by = laborCostsByLot(d)
    const total = [...by.values()].reduce((s, m) => s + [...m.values()].reduce((a, b) => a + b, 0), 0)
    expect(total).toBeCloseTo(1_000_000, 6)
    const lt6 = lots.find((l) => l.id === 'lt-6')!
    expect(by.get('lt-6')!.get('Sueldos y cargas sociales')).toBeCloseTo((1_000_000 * lt6.hectares) / ha, 6)
    // A un lote puntual
    saveSettlement(d, { date: '2026-12-06', from: '2026-12-01', to: '2026-12-05', target: { kind: 'employee', id: 'e1' }, jobIds: [], salary: 0, extras: 100_000, deductions: 0, advanceIds: [], lotId: 'lt-6', notes: '' })
    expect(lotStats(d, buildIndex(d)).find((s) => s.lot.id === 'lt-6')!.cost).toBeCloseTo((1_000_000 * lt6.hectares) / ha + 100_000, 6)
  })

  it('resultado operativo: el sueldo cuenta una vez (devengado), el pago no; los pagos de arrendamiento o insumos sí cuentan', () => {
    const d = base()
    const r = { from: '2026-12-01', to: '2026-12-31' }
    saveSettlement(d, { date: '2026-12-05', from: '2026-11-01', to: '2026-11-30', target: { kind: 'employee', id: 'e1' }, jobIds: [], salary: 1_000_000, extras: 0, deductions: 0, advanceIds: [], notes: '' }, pay)
    expect(operatingResult(d, r)).toBe(-1_000_000)
    d.movements.push({ id: 'ls', number: 'M-8', type: 'egreso', date: '2026-12-06', amount: 400_000, currency: 'ARS', categoryId: 'c-arr', activity: 'Producción propia', accountId: 'a-nac', method: 'Transferencia', description: '', receipt: '', notes: '', link: { kind: 'lease', id: 'x' }, createdAt: '' } as Movement)
    expect(operatingResult(d, r)).toBe(-1_400_000)
    expect(ACCRUED_LINKS.has('lease')).toBe(false)
  })
})

describe('demo y migración v8', () => {
  it('la demo trae empleados, liquidaciones pagas, destajo por bolsa y una liquidación pendiente', () => {
    const d = demo
    const idx = buildIndex(d)
    expect(d.employees.map((e) => e.position)).toEqual(['Encargado', 'Tractorista', 'Regador'])
    expect(d.settlements.length).toBeGreaterThan(20)
    expect(d.settlements.filter((s) => s.employeeId).every((s) => settlementBalance(s, idx) === 0)).toBe(true)
    expect(d.crewJobs.some((j) => j.crewId === 'cr-ben' && j.basis === 'bolsa' && (j.qty ?? 0) > 0)).toBe(true)
    expect(d.settlements.every((s) => (idx.settlementNet.get(s.id) ?? 0) >= 0)).toBe(true)
    expect(new Set(d.settlements.map((s) => s.number)).size).toBe(d.settlements.length)
    // No quedan sueldos pagados "sueltos": todos van por liquidación
    expect(d.movements.some((m) => /personal permanente/.test(m.description))).toBe(false)
  })

  it('volver a v7 convierte trabajos de empleados y a destajo sin cambiar el total, y quita los vínculos nuevos', () => {
    const d = structuredClone(demo)
    const before = d.crewJobs.reduce((s, j) => s + crewJobTotal(j), 0)
    const down = migrateTo(d as unknown as RawData, 7).data
    const jobs = down.crewJobs as CrewJob[]
    expect(down.employees).toBeUndefined()
    expect(down.settlements).toBeUndefined()
    expect(jobs.every((j) => j.crewId && !j.basis && !j.employeeId)).toBe(true)
    expect(jobs.reduce((s, j) => s + Math.round(j.workers * j.days * j.rate), 0)).toBeCloseTo(before, -2)
    expect((down.movements as Movement[]).some((m) => m.link?.kind === 'settlement' || m.link?.kind === 'advance')).toBe(false)
    const up = asDB(migrateTo(down, 8).data)
    expect(up.employees).toEqual([])
    expect(up.settlements).toEqual([])
  })
})
