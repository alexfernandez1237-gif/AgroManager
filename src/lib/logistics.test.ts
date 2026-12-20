/** Fase 7: logística — cargas, papeles obligatorios, despacho, entrega, fletes y migración v11. */
import { describe, expect, it } from 'vitest'
import { createSeed } from '../data/seed'
import { migrateTo, type RawData } from '../data/migrations'
import type { DB, Sale } from '../data/types'
import { deliverLoad, dispatchLoad, freightDue, freightPaid, isExportLoad, LoadError, loadOfSale, loadStats, logisticsAlerts, missingDocs, normPlate, removeLoad, requiredDocs, salesForLoad, saveLoad, suggestRemito, undoLoadStatus, type LoadInput } from './logistics'

const TODAY = '2026-12-10'
const demo = createSeed(TODAY)

const sale = (x: Partial<Sale> = {}): Sale => ({
  id: 's1', number: 'V-0001', date: '2026-12-08', clientId: 'cl-pat', productId: 'p-val', locationId: 'l-aco', kg: 28_000, pricePerKg: 400, expenses: 0,
  activity: 'Reventa de cebolla', status: 'Pendiente de entrega', dueDate: '2026-12-30', notes: '', createdAt: '', currency: 'ARS', unit: 'bolsa25', unitKg: 25, saleType: 'Cuenta corriente', ...x,
})
function base(): DB {
  const d = structuredClone(demo)
  Object.assign(d, { loads: [], sales: [sale(), sale({ id: 's2', number: 'V-0002', clientId: 'cl-bra', kg: 26_000, currency: 'USD', fxRate: 1000, pricePerKg: 0.5, saleType: 'Exportación', destination: 'Brasil — São Paulo' })] })
  return d
}
const input = (x: Partial<LoadInput> = {}): LoadInput => ({
  date: '2026-12-09', carrierId: 'pr-tra', driver: 'Héctor Ramírez', driverDni: '23.456.789', truck: 'ae482kt', trailer: 'AD-913-PL',
  originLocationId: 'l-aco', origin: 'Galpón Central de acopio', destination: 'Neuquén', saleIds: ['s1'], kg: 0,
  freight: { amount: 650_000, currency: 'ARS', payer: 'Nosotros' }, docs: { remito: { number: 'R-0001' } }, notes: '', ...x,
})

describe('cargas', () => {
  it('guarda la carga con número, patentes normalizadas y kilos de las ventas', () => {
    const d = base()
    const l = saveLoad(d, input())
    expect(l.number).toBe('CG-0001')
    expect(l.status).toBe('Programada')
    expect(l.truck).toBe('AE 482 KT')
    expect(l.trailer).toBe('AD 913 PL')
    expect(l.driverDni).toBe('23456789')
    expect(l.kg).toBe(28_000)
    expect(loadOfSale(d, 's1')?.id).toBe(l.id)
    expect(suggestRemito(d, ['s1'])).toBe('R-0001')
  })

  it('patentes: Mercosur y formato anterior', () => {
    expect(normPlate('ab 123 cd')).toBe('AB 123 CD')
    expect(normPlate('KLM-734')).toBe('KLM 734')
    expect(normPlate('A1234')).toBeUndefined()
  })

  it('validaciones con mensajes claros', () => {
    const d = base()
    const err = (x: Partial<LoadInput>) => { try { saveLoad(structuredClone(d), input(x)); return '' } catch (e) { expect(e).toBeInstanceOf(LoadError); return (e as Error).message } }
    expect(err({ destination: ' ' })).toMatch(/destino/)
    expect(err({ truck: '12345' })).toMatch(/patente del camión/)
    expect(err({ trailer: 'XX' })).toMatch(/patente del acoplado/)
    expect(err({ driverDni: '123' })).toMatch(/DNI/)
    expect(err({ saleIds: [], kg: 0 })).toMatch(/kilos/)
    expect(err({ freight: { amount: 2000, currency: 'USD', payer: 'Cliente' } })).toMatch(/tipo de cambio/)
    expect(err({ freight: { amount: -1, currency: 'ARS', payer: 'Nosotros' } })).toMatch(/negativo/)
    saveLoad(d, input())
    expect(err({ saleIds: ['s1'] })).toMatch(/ya va en la carga CG-0001/)
    // Sin ventas, con kilos a mano (traslado), y sin camión todavía: se puede programar.
    expect(err({ saleIds: [], kg: 12_000, truck: '', driver: '' })).toBe('')
  })

  it('papeles: remito y DTV-e siempre; certificados sólo para exportación', () => {
    const d = base()
    const l = saveLoad(d, input())
    expect(requiredDocs(d, l)).toEqual(['remito', 'dtve'])
    expect(missingDocs(d, l)).toEqual(['dtve'])
    const x = saveLoad(d, input({ saleIds: ['s2'], destination: 'São Paulo' }))
    expect(isExportLoad(d, x)).toBe(true)
    expect(missingDocs(d, x)).toEqual(['dtve', 'origen', 'fito'])
    const m = saveLoad(d, input({ saleIds: [], kg: 5_000, export: true, docs: { remito: { number: 'R-9' }, dtve: { number: '26-1' }, origen: { number: 'COD 1' }, fito: { number: ' ' } } }))
    expect(missingDocs(d, m)).toEqual(['fito'])
  })

  it('no despacha sin chofer o patente; avisa los papeles faltantes y se puede forzar', () => {
    const d = base()
    const l = saveLoad(d, input({ truck: '', driver: '' }))
    expect(() => dispatchLoad(d, l.id, '2026-12-09')).toThrow(/falta el chofer y la patente del camión/)
    saveLoad(d, input({ id: l.id }))
    try { dispatchLoad(d, l.id, '2026-12-09'); expect.unreachable() } catch (e) {
      expect((e as LoadError).missing).toEqual(['dtve'])
      expect((e as Error).message).toBe('Falta DTV-e.')
    }
    expect(d.loads[0].status).toBe('Programada')
    dispatchLoad(d, l.id, '2026-12-09', true)
    expect(d.loads[0].status).toBe('Despachada')
    expect(() => saveLoad(d, input({ id: l.id, driver: '' }))).toThrow(/ya salió/)
  })

  it('entregar pasa las ventas pendientes a entregadas; se puede volver atrás', () => {
    const d = base()
    const l = saveLoad(d, input({ docs: { remito: { number: 'R-1' }, dtve: { number: '26-1' } } }))
    expect(() => deliverLoad(d, l.id, '2026-12-10')).toThrow(/Primero despachá/)
    dispatchLoad(d, l.id, '2026-12-09')
    expect(() => deliverLoad(d, l.id, '2026-12-08')).toThrow(/anterior al despacho/)
    deliverLoad(d, l.id, '2026-12-10')
    expect(d.sales.find((s) => s.id === 's1')!.status).toBe('Entregada')
    undoLoadStatus(d, l.id)
    expect(d.loads[0].status).toBe('Despachada')
    expect(d.loads[0].deliveredAt).toBeUndefined()
  })

  it('flete: a pagar, pagado parcial (en dólares) y el que ya está en los gastos de la venta', () => {
    const d = base()
    const l = saveLoad(d, input())
    expect(freightDue(d, l)).toBe(650_000)
    d.movements.push({ id: 'mf', number: 'M-1', type: 'egreso', date: '2026-12-10', amount: 400_000, currency: 'ARS', categoryId: 'c-fle', activity: 'Reventa de cebolla', accountId: 'a-gal', method: 'Transferencia', description: '', receipt: '', notes: '', link: { kind: 'load', id: l.id }, createdAt: '' })
    expect(freightPaid(d, l)).toBe(400_000)
    expect(freightDue(d, l)).toBe(250_000)
    const u = saveLoad(d, input({ saleIds: ['s2'], freight: { amount: 2_000, currency: 'USD', fxRate: 1000, payer: 'Nosotros' } }))
    d.movements.push({ id: 'mu', number: 'M-2', type: 'egreso', date: '2026-12-10', amount: 500_000, currency: 'ARS', fxRate: 1000, categoryId: 'c-fle', activity: 'Reventa de cebolla', accountId: 'a-gal', method: 'Transferencia', description: '', receipt: '', notes: '', link: { kind: 'load', id: u.id }, createdAt: '' })
    expect(freightDue(d, u)).toBe(1_500)
    const s = saveLoad(d, input({ saleIds: [], kg: 3000, freight: { amount: 90_000, currency: 'ARS', payer: 'Nosotros', inSale: true } }))
    expect(freightDue(d, s)).toBe(0)
    const c = saveLoad(d, input({ saleIds: [], kg: 3000, freight: { amount: 90_000, currency: 'ARS', payer: 'Cliente', inSale: true } }))
    expect(c.freight.inSale).toBeUndefined()
    expect(loadStats(d, d.loads).freightARS).toBe(650_000 + 2_000_000 + 90_000)
  })

  it('al editar, el flete no baja de lo pagado y los pagos siguen al transportista', () => {
    const d = base()
    const l = saveLoad(d, input())
    d.movements.push({ id: 'mf', number: 'M-1', type: 'egreso', date: '2026-12-10', amount: 400_000, currency: 'ARS', categoryId: 'c-fle', activity: 'Reventa de cebolla', accountId: 'a-gal', method: 'Transferencia', description: '', receipt: '', notes: '', partyId: 'pr-tra', link: { kind: 'load', id: l.id }, createdAt: '' })
    expect(() => saveLoad(d, input({ id: l.id, freight: { amount: 300_000, currency: 'ARS', payer: 'Nosotros' } }))).toThrow(/menor a lo ya pagado/)
    expect(() => saveLoad(d, input({ id: l.id, freight: { amount: 650_000, currency: 'ARS', payer: 'Cliente' } }))).toThrow(/ya se le pagaron/)
    saveLoad(d, input({ id: l.id, carrierId: 'pr-tra2' }))
    expect(d.movements.find((m) => m.id === 'mf')!.partyId).toBe('pr-tra2')
  })

  it('ventas disponibles para cargar y borrar la carga', () => {
    const d = base()
    const l = saveLoad(d, input())
    expect(salesForLoad(d, TODAY).map((s) => s.id)).toEqual(['s2'])
    expect(salesForLoad(d, TODAY, { excludeLoadId: l.id }).map((s) => s.id).sort()).toEqual(['s1', 's2'])
    d.movements.push({ id: 'mf', number: 'M-1', type: 'egreso', date: '2026-12-10', amount: 1, currency: 'ARS', categoryId: 'c-fle', activity: 'Reventa de cebolla', accountId: 'a-gal', method: 'Transferencia', description: '', receipt: '', notes: '', link: { kind: 'load', id: l.id }, createdAt: '' })
    removeLoad(d, l.id)
    expect(d.loads).toHaveLength(0)
    expect(d.movements.find((m) => m.id === 'mf')!.link).toEqual({ kind: 'onAccount', id: 'pr-tra' }) // queda como anticipo al transportista
  })
})

describe('avisos, demo y migración v11', () => {
  it('avisa la carga que salió sin papeles, la de hoy sin DTV-e y los fletes a pagar', () => {
    const al = logisticsAlerts(demo, TODAY)
    expect(al.find((a) => a.id === 'load-gone')?.severity).toBe('critical')
    expect(al.find((a) => a.id === 'load-gone')?.title).toMatch(/salió sin DTV-e/)
    expect(al.some((a) => a.id.startsWith('load-docs-') && /de hoy/.test(a.title))).toBe(true)
    expect(al.find((a) => a.id === 'load-freight')?.amount).toBeGreaterThan(0)
  })

  it('la demo trae cargas entregadas, en viaje y programadas, con exportación', () => {
    const st = (s: string) => demo.loads.filter((l) => l.status === s).length
    expect(st('Entregada')).toBeGreaterThan(10)
    expect(st('Despachada')).toBeGreaterThan(0)
    expect(st('Programada')).toBeGreaterThan(1)
    expect(demo.loads.some((l) => isExportLoad(demo, l) && !missingDocs(demo, l).length)).toBe(true)
    // Cada venta va en una sola carga.
    const ids = demo.loads.flatMap((l) => l.saleIds)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('bajar a v10 quita las cargas y deja los pagos de flete como egresos', () => {
    const raw = structuredClone(demo) as unknown as RawData
    const paid = demo.movements.filter((m) => m.link?.kind === 'load').length
    expect(paid).toBeGreaterThan(0)
    const down = migrateTo(raw, 10).data
    expect(down.loads).toBeUndefined()
    const movs = down.movements as { link?: { kind: string } }[]
    expect(movs).toHaveLength(demo.movements.length)
    expect(movs.some((m) => m.link?.kind === 'load')).toBe(false)
    const up = migrateTo(down, 11).data
    expect(up.loads).toEqual([])
  })
})
