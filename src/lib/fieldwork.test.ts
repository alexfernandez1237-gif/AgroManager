/** Fase 3: insumos con stock y costo promedio, labores, costo por lote, cosecha y stock en campo. */
import { describe, expect, it } from 'vitest'
import { createSeed } from '../data/seed'
import { buildIndex, stockByProduct, stockLevels } from '../data/selectors'
import { lotStats } from '../data/production'
import { migrateTo, asDB, type RawData } from '../data/migrations'
import type { DB, FieldTask } from '../data/types'
import { adjustmentRemoval, consumptionARS, contractorBalance, fieldStock, fieldworkAlerts, harvestJobs, harvestRemovalProblem, inputAvgCost, inputStock, doseCheck, removeHarvest, removeTask, saveTask, StockError, taskCost, transferStock, usualDose } from './fieldwork'

const TODAY = '2026-12-09'
const demo = createSeed(TODAY)

function base(): DB {
  const d = structuredClone(demo)
  Object.assign(d, { inputs: [], inputMoves: [], fieldTasks: [], movements: [], crewJobs: [], harvests: [], adjustments: [], purchases: [], sales: [], settlements: [] })
  d.inputs.push({ id: 'urea', name: 'Urea', kind: 'Fertilizante', unit: 'kg', minStock: 500, notes: '' })
  d.inputMoves.push(
    { id: 'e1', inputId: 'urea', date: '2026-09-01', qty: 1000, unitCost: 1000, currency: 'ARS', notes: '' },
    { id: 'e2', inputId: 'urea', date: '2026-10-01', qty: 1000, unitCost: 1.5, currency: 'USD', fxRate: 1000, notes: '' }, // US$ 1,5 × 1.000 = $ 1.500
  )
  return d
}
const task = (x: Partial<FieldTask>): FieldTask => ({ id: 't1', lotId: 'lt-6', date: '2026-10-15', kind: 'Fertilización', mode: 'propio', hectares: 10, costPerHa: 0, currency: 'ARS', notes: '', ...x })

describe('insumos', () => {
  it('el costo promedio pondera las compras hasta la fecha, en pesos', () => {
    const d = base()
    expect(inputAvgCost(d, 'urea', '2026-09-15')).toBe(1000)
    expect(inputAvgCost(d, 'urea', '2026-10-15')).toBe(1250)
    expect(inputStock(d, 'urea')).toBe(2000)
  })

  it('una labor consume el insumo, se valúa al costo promedio y se imputa al lote', () => {
    const d = base()
    saveTask(d, task({}), [{ inputId: 'urea', qty: 800 }])
    expect(inputStock(d, 'urea')).toBe(1200)
    const out = d.inputMoves.find((m) => m.taskId === 't1')!
    expect(out).toMatchObject({ qty: -800, lotId: 'lt-6' })
    expect(consumptionARS(d, out)).toBe(1_000_000) // 800 kg × $ 1.250
    const lot = lotStats(d, buildIndex(d)).find((s) => s.lot.id === 'lt-6')!
    expect(lot.costByCategory.get('Fertilizantes')).toBe(1_000_000)
  })

  it('no deja usar más de lo que hay, y al editar cuenta lo que ya usaba la labor', () => {
    const d = base()
    expect(() => saveTask(d, task({}), [{ inputId: 'urea', qty: 2500 }])).toThrow(StockError)
    expect(() => saveTask(d, task({}), [{ inputId: 'urea', qty: 2500 }])).toThrow(/No alcanza el stock de Urea: hay 2\.000 kg/)
    saveTask(d, task({}), [{ inputId: 'urea', qty: 1500 }])
    saveTask(d, task({}), [{ inputId: 'urea', qty: 2000 }]) // edita la misma labor: libera los 1.500 anteriores
    expect(inputStock(d, 'urea')).toBe(0)
    expect(d.inputMoves.filter((m) => m.taskId === 't1')).toHaveLength(1)
  })

  it('borrar la labor devuelve el insumo al stock', () => {
    const d = base()
    saveTask(d, task({}), [{ inputId: 'urea', qty: 600 }])
    removeTask(d, 't1')
    expect(inputStock(d, 'urea')).toBe(2000)
    expect(d.fieldTasks).toHaveLength(0)
  })

  it('avisa cuando un insumo queda por debajo del mínimo', () => {
    const d = base()
    saveTask(d, task({}), [{ inputId: 'urea', qty: 1600 }])
    expect(fieldworkAlerts(d, TODAY).find((a) => a.id === 'inputs-low')?.detail).toContain('Urea')
  })
})

describe('labores de contratista', () => {
  it('el costo es hectáreas × precio, en pesos al tipo de cambio de la labor, y se imputa al lote', () => {
    const d = base()
    const t = task({ mode: 'contratista', contractorId: 'pr-agq', costPerHa: 100, currency: 'USD', fxRate: 1200 })
    saveTask(d, t, [])
    expect(taskCost(d, t)).toEqual({ contractor: 1_200_000, inputs: 0, total: 1_200_000 })
    expect(lotStats(d, buildIndex(d)).find((s) => s.lot.id === 'lt-6')!.costByCategory.get('Labores contratadas')).toBe(1_200_000)
  })

  it('el saldo con el contratista baja con los pagos vinculados', () => {
    const d = base()
    const t = task({ mode: 'contratista', costPerHa: 50_000 })
    saveTask(d, t, [])
    expect(contractorBalance(d, t)).toEqual({ due: 500_000, paid: 0, balance: 500_000 })
    d.movements.push({ id: 'p1', number: 'M-1', type: 'egreso', date: '2026-10-20', amount: 300_000, currency: 'ARS', categoryId: 'c-man', activity: 'Producción propia', accountId: 'a-gal', method: 'Transferencia', description: '', receipt: '', notes: '', link: { kind: 'task', id: 't1' }, createdAt: '' })
    expect(contractorBalance(d, t).balance).toBe(200_000)
    // El pago no suma otra vez al costo del lote (ya está la labor)
    expect(lotStats(d, buildIndex(d)).find((s) => s.lot.id === 'lt-6')!.cost).toBe(500_000)
  })

  it('al cambiar el contratista los pagos pasan al nuevo; si la labor pasa a propia, quedan a cuenta del anterior', () => {
    const d = base()
    const t = task({ mode: 'contratista', contractorId: 'pr-agq', costPerHa: 50_000 })
    saveTask(d, t, [])
    d.movements.push({ id: 'p1', number: 'M-1', type: 'egreso', date: '2026-10-20', amount: 300_000, currency: 'ARS', categoryId: 'c-man', activity: 'Producción propia', accountId: 'a-gal', method: 'Transferencia', description: '', receipt: '', notes: '', partyId: 'pr-agq', link: { kind: 'task', id: 't1' }, createdAt: '' })
    saveTask(d, { ...t, contractorId: 'pr-ctr' }, [])
    expect(d.movements.find((m) => m.id === 'p1')).toMatchObject({ partyId: 'pr-ctr', link: { kind: 'task', id: 't1' } })
    saveTask(d, { ...t, contractorId: undefined, mode: 'propio', costPerHa: 0 }, [])
    expect(d.movements.find((m) => m.id === 'p1')).toMatchObject({ partyId: 'pr-ctr', link: { kind: 'onAccount', id: 'pr-ctr' } })
  })
})

describe('stock en campo', () => {
  it('un traslado mueve los kilos de lugar sin cambiar el total', () => {
    const d = base()
    d.harvests.push({ id: 'h1', date: '2026-12-01', lotId: 'lt-6', productId: 'p-tri', locationId: 'l-cam-tri', kg: 10_000, notes: '', quality: 'Primera' })
    const before = stockByProduct(stockLevels(d)).get('p-tri')
    transferStock(d, { productId: 'p-tri', from: 'l-cam-tri', to: 'l-aco', kg: 4_000, date: '2026-12-02' })
    const lv = stockLevels(d)
    expect(lv.get('p-tri|l-cam-tri')).toBe(6_000)
    expect(lv.get('p-tri|l-aco')).toBe(4_000)
    expect(stockByProduct(lv).get('p-tri')).toBe(before)
    expect(d.adjustments.every((a) => a.kind === 'traslado' && a.transferId === d.adjustments[0].transferId)).toBe(true)
    expect(() => transferStock(d, { productId: 'p-tri', from: 'l-cam-tri', to: 'l-aco', kg: 7_000, date: '2026-12-03' })).toThrow(/En el origen hay 6\.000 kg/)
    expect(fieldStock(d).find((x) => x.loc.id === 'l-cam-tri')?.items[0]).toMatchObject({ kg: 6_000, quality: 'Primera' })
  })
})

describe('datos de ejemplo y migración v7', () => {
  it('las compras de insumos pasadas al stock mantienen el costo de cada lote', () => {
    const conv = demo.movements.filter((x) => x.link?.kind === 'input' && x.link.id === `im-${x.id}`)
    expect(conv.length).toBeGreaterThan(10)
    for (const m of conv) {
      const use = demo.inputMoves.find((x) => x.id === `ic-${m.id}`)!
      expect(Math.abs(consumptionARS(demo, use) - m.amount) / m.amount).toBeLessThan(0.01)
    }
  })

  it('ningún insumo queda con stock negativo y hay trigo en el campo', () => {
    for (const i of demo.inputs) expect(inputStock(demo, i.id), i.name).toBeGreaterThanOrEqual(0)
    expect(fieldStock(demo).some((x) => x.items.some((it) => it.product.id === 'p-tri'))).toBe(true)
    for (const [k, v] of stockLevels(demo)) expect(v, k).toBeGreaterThan(-0.5)
  })

  it('la v7 deduce el tipo de cultivo y al volver a la v6 se quitan las labores e insumos', () => {
    const v6 = migrateTo(structuredClone(demo) as unknown as RawData, 6).data
    expect(v6.inputs).toBeUndefined()
    expect((v6.products as { crop?: string }[]).some((p) => p.crop)).toBe(false)
    const up = asDB(migrateTo(v6, 7).data)
    expect(up.products.find((p) => p.id === 'p-val')?.crop).toBe('Cebolla')
    expect(up.products.find((p) => p.id === 'p-tri')?.crop).toBe('Cereal')
    expect(up.products.find((p) => p.id === 'p-zap')?.crop).toBe('Hortaliza')
    expect(up.fieldTasks).toEqual([])
  })
})

describe('dosis habitual', () => {
  it('toma la mediana de las últimas labores y avisa si la dosis se aleja 3 veces', () => {
    const d = base()
    expect(usualDose(d, 'urea')).toBeUndefined()
    saveTask(d, task({ id: 'a', hectares: 10, date: '2026-10-10' }), [{ inputId: 'urea', qty: 100 }]) // 10 kg/ha
    saveTask(d, task({ id: 'b', hectares: 5, date: '2026-10-12' }), [{ inputId: 'urea', qty: 60 }]) // 12 kg/ha
    saveTask(d, task({ id: 'c', hectares: 10, date: '2026-10-14' }), [{ inputId: 'urea', qty: 110 }]) // 11 kg/ha
    expect(usualDose(d, 'urea')).toBe(11)
    expect(usualDose(d, 'urea', 'c')).toBe(11) // excluye la labor que se edita: mediana de 10 y 12
    expect(doseCheck(d, 'urea', 12)).toBeUndefined()
    expect(doseCheck(d, 'urea', 110)).toMatchObject({ usual: 11, ratio: 10 })
    expect(doseCheck(d, 'urea', 1.1)?.ratio).toBeCloseTo(0.1)
  })
})

describe('eliminar una cosecha', () => {
  it('se puede si el stock la cubre; si ya salió, explica por qué no', () => {
    const d = createSeed('2026-12-10')
    const h = d.harvests.at(-1)!
    const big = { ...h, id: 'h-test', kg: 1e9 }
    d.harvests.push(big)
    expect(harvestRemovalProblem(d, 'h-test')).toBeUndefined()
    d.sales.push({ ...structuredClone(d.sales[0]), id: 's-big', productId: h.productId, locationId: h.locationId, kg: 1e9, status: 'Entregada' })
    expect(harvestRemovalProblem(d, 'h-test')).toMatch(/ya se vendió/)
    expect(harvestRemovalProblem(d, 'nada')).toBeDefined()
  })
})

describe('eliminar un ajuste de stock', () => {
  it('borra los dos lados de un traslado y protege el stock', () => {
    const d = createSeed('2026-12-10')
    const p = d.products[0].id
    const [l1, l2] = d.locations
    d.adjustments.push(
      { id: 'a-in', date: '2026-12-01', productId: p, locationId: l1.id, kg: 5000, reason: 'Existencia inicial' },
      { id: 'a-t1', date: '2026-12-02', productId: p, locationId: l1.id, kg: -1000, reason: 'Traslado', kind: 'traslado', transferId: 'tr' },
      { id: 'a-t2', date: '2026-12-02', productId: p, locationId: l2.id, kg: 1000, reason: 'Traslado', kind: 'traslado', transferId: 'tr' },
      { id: 'a-pk', date: '2026-12-02', productId: p, locationId: l1.id, kg: -10, reason: 'Merma', ref: { kind: 'pack', id: 'x' } },
    )
    expect(adjustmentRemoval(d, 'a-t1').ids?.sort()).toEqual(['a-t1', 'a-t2'])
    expect(adjustmentRemoval(d, 'a-pk').problem).toMatch(/empaque/)
    d.sales.push({ ...structuredClone(d.sales[0]), id: 's-x', productId: p, locationId: l2.id, kg: 1e9, status: 'Entregada' })
    expect(adjustmentRemoval(d, 'a-t2').problem).toMatch(/quedaría/)
  })
})

describe('cosecha con trabajo a destajo', () => {
  it('elimina el trabajo sin pagar y conserva el pagado', () => {
    const d = createSeed('2026-12-10')
    const h = d.harvests[0]
    const crew = d.crews[0].id
    d.crewJobs.push(
      { id: 'cj-a', date: h.date, crewId: crew, lotId: h.lotId, task: 'Cosecha', workers: 5, days: 1, rate: 100, basis: 'bolsa', qty: 10, harvestId: h.id, notes: '' },
      { id: 'cj-b', date: h.date, crewId: crew, lotId: h.lotId, task: 'Cosecha', workers: 5, days: 1, rate: 100, basis: 'bolsa', qty: 10, harvestId: h.id, notes: '' },
    )
    d.movements.push({ ...structuredClone(d.movements[0]), id: 'm-pay', link: { kind: 'crewJob', id: 'cj-b' } })
    const j = harvestJobs(d, h.id)
    expect(j.remove.map((x) => x.id)).toContain('cj-a')
    expect(j.keep.map((x) => x.id)).toEqual(['cj-b'])
    removeHarvest(d, h.id)
    expect(d.harvests.some((x) => x.id === h.id)).toBe(false)
    expect(d.crewJobs.map((x) => x.id)).toContain('cj-b')
    expect(d.crewJobs.map((x) => x.id)).not.toContain('cj-a')
  })
})
