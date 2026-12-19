/** Notificaciones: agenda de avisos, qué corresponde mostrar hoy y agrupado. */
import { describe, expect, it } from 'vitest'
import { createSeed } from '../data/seed'
import type { DB, Purchase, Sale } from '../data/types'
import { buildSchedule, collectAlerts, DEFAULT_PREFS, dueNow, groupOf, pruneSent, toNotifications, type Scheduled } from './notify'

const TODAY = '2026-12-09'
const demo = createSeed(TODAY)
function base(): DB {
  const d = structuredClone(demo)
  Object.assign(d, { movements: [], purchases: [], sales: [], adjustments: [], cheques: [], invoices: [], crewJobs: [], settlements: [], harvests: [], inputMoves: [], fieldTasks: [], leases: [], canonInstallments: [], herdMoves: [], loads: [] })
  return d
}
const sale = (x: Partial<Sale> = {}): Sale => ({
  id: 's1', number: 'V-0001', date: '2026-12-01', clientId: 'cl-ave', productId: 'p-val', locationId: 'l-emp', kg: 10_000, pricePerKg: 400, expenses: 0,
  activity: 'Producción propia', status: 'Entregada', dueDate: '2026-12-12', notes: '', createdAt: '', currency: 'ARS', unit: 'kg', unitKg: 1, ...x,
})
const on = { ...DEFAULT_PREFS, enabled: true }
const sch = (x: Partial<Scheduled>): Scheduled => ({ id: 'x', on: TODAY, title: 't', body: 'b', url: '/', group: 'cobros', urgent: false, ...x })

describe('notificaciones', () => {
  it('todas las alertas tienen categoría', () => {
    const kinds = new Set(collectAlerts(demo, TODAY).map((a) => a.kind))
    for (const k of kinds) expect(groupOf(k), k).toBeDefined()
  })

  it('un cobro que vence en 3 días se avisa el día anterior', () => {
    const d = base(); d.sales = [sale()]
    const s = buildSchedule(d, TODAY, [], []).find((x) => x.id.startsWith('d:c-s1'))!
    expect(s.on).toBe('2026-12-11')
    expect(s.body).toContain('vence mañana')
    expect(s.url).toBe('/clientes/cl-ave')
  })

  it('un pago vencido llega hoy como urgente (desde los avisos)', () => {
    const d = base(); d.purchases = [{ id: 'p1', number: 'C-1', date: '2026-11-01', supplierId: d.suppliers[0].id, productId: 'p-val', locationId: 'l-emp', kg: 1000, pricePerKg: 100, expenses: 0, dueDate: '2026-11-20', notes: '', createdAt: '', currency: 'ARS', unit: 'kg', unitKg: 1 } as unknown as Purchase]
    const s = buildSchedule(d, TODAY, collectAlerts(d, TODAY), [])
    const pago = s.find((x) => x.group === 'pagos')!
    expect(pago.on).toBe(TODAY)
    expect(pago.urgent).toBe(true)
  })

  it('una helada pronosticada se avisa el día anterior', () => {
    const s = buildSchedule(base(), TODAY, [], [{ date: '2026-12-12', kind: 'helada', text: 'Riesgo de helada (mín. -2 °C)' }])
    expect(s[0]).toMatchObject({ on: '2026-12-11', group: 'clima', urgent: true })
  })

  it('no repite lo ya avisado, respeta las categorías y requiere activarlas', () => {
    const schedule = [sch({ id: 'a' }), sch({ id: 'b', group: 'clima' }), sch({ id: 'c', on: '2026-12-20' })]
    expect(dueNow({ prefs: DEFAULT_PREFS, schedule, sent: {} }, TODAY)).toEqual([])
    expect(dueNow({ prefs: on, schedule, sent: {} }, TODAY).map((s) => s.id)).toEqual(['a', 'b'])
    expect(dueNow({ prefs: on, schedule, sent: { a: TODAY } }, TODAY).map((s) => s.id)).toEqual(['b'])
    expect(dueNow({ prefs: { ...on, groups: { ...on.groups, clima: false } }, schedule, sent: {} }, TODAY).map((s) => s.id)).toEqual(['a'])
  })

  it('más de 3 avisos juntos llegan como resumen', () => {
    expect(toNotifications([sch({ id: '1' }), sch({ id: '2' })])).toHaveLength(2)
    const r = toNotifications([1, 2, 3, 4, 5].map((i) => sch({ id: String(i), title: `T${i}`, urgent: i === 5 })))
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ tag: 'resumen', title: 'Tenés 5 avisos nuevos', urgent: true, body: '5 cobros' })
    expect(toNotifications([sch({ id: '1' }), sch({ id: '2' }), sch({ id: '3', group: 'pagos' }), sch({ id: '4', group: 'campo' })])[0].body).toBe('2 cobros, 1 pago y 1 de campo')
  })

  it('el canon de riego que vence se avisa el día anterior, en Campo', () => {
    const d = base(); d.canonInstallments = [{ id: 'cn1', waterRightId: demo.waterRights?.[0]?.id ?? 'x', period: '2026-12', dueDate: '2026-12-15', amount: 500_000, currency: 'ARS' }]
    const s = buildSchedule(d, TODAY, [], []).find((x) => x.id.startsWith('d:r-cn1'))!
    expect(s).toMatchObject({ on: '2026-12-14', group: 'campo', url: '/produccion/riego?pagar=cn1' })
    expect(s.title).toMatch(/^Canon de riego: /)
  })

  it('las consignaciones sin liquidar no se avisan como vencimiento', () => {
    const d = base(); d.sales = [sale({ saleType: 'Consignación' } as Partial<Sale>)]
    expect(buildSchedule(d, TODAY, [], []).filter((x) => x.id.startsWith('d:'))).toEqual([])
  })

  it('olvida lo avisado hace más de 60 días', () => {
    expect(pruneSent({ viejo: '2026-09-01', nuevo: '2026-12-01' }, TODAY)).toEqual({ nuevo: '2026-12-01' })
  })
})
