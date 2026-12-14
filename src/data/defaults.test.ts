import { describe, expect, it } from 'vitest'
import type { DB } from './types'
import { newCampaignFor, pickAccount, pickCategory, pickLocation, pickProduct } from './defaults'

const db = (x: Partial<DB>) => ({ accounts: [], products: [], locations: [], categories: [], ...x }) as unknown as DB

describe('valores por defecto sin depender de los ids de la demo', () => {
  it('cuenta: usa la preferida si existe; si no, la primera del tipo y la moneda', () => {
    const d = db({ accounts: [
      { id: 'x1', name: 'Caja', kind: 'Caja', openingBalance: 0, currency: 'ARS' },
      { id: 'x2', name: 'Banco USD', kind: 'Banco', openingBalance: 0, currency: 'USD' },
      { id: 'x3', name: 'Banco Provincia', kind: 'Banco', openingBalance: 0, currency: 'ARS' },
    ] })
    expect(pickAccount(d, 'a-nac', 'Banco')).toBe('x3')
    expect(pickAccount(d, 'x1', 'Banco')).toBe('x1')
    expect(pickAccount(d, 'a-caja', 'Caja')).toBe('x1')
    expect(pickAccount(d, 'a-caja', 'Billetera virtual')).toBe('x3') // sin billetera: banco en pesos
    expect(pickAccount(db({}), 'a-nac', 'Banco')).toBe('')
    expect(pickAccount(d, 'a-caja', 'Caja', 'x1')).toBe('x3') // distinta de la excluida
  })
  it('producto: el preferido, si no uno propio, si no el primero', () => {
    const p = (id: string, own: boolean) => ({ id, name: id, variety: '', minStockKg: 0, own, line: 'Cebolla' as const })
    expect(pickProduct(db({ products: [p('a', false), p('b', true)] }), 'p-val')).toBe('b')
    expect(pickProduct(db({ products: [p('a', false), p('p-val', true)] }), 'p-val')).toBe('p-val')
    expect(pickProduct(db({ products: [p('a', false)] }), 'p-val')).toBe('a')
  })
  it('ubicación y categoría con respaldo', () => {
    const d = db({
      locations: [{ id: 'c1', name: 'Campo', kind: 'Campo' }, { id: 'g1', name: 'Galpón', kind: 'Galpón' }],
      categories: [{ id: 'k1', name: 'Fletes', type: 'egreso' }, { id: 'k2', name: 'Compra de mercadería', type: 'egreso' }, { id: 'k3', name: 'Ventas', type: 'ingreso' }],
    })
    expect(pickLocation(d, 'l-aco', 'Galpón')).toBe('g1')
    expect(pickCategory(d, 'c-mer', 'egreso', /mercader/i)).toBe('k2')
    expect(pickCategory(d, 'c-xxx', 'egreso', /nada/)).toBe('k1')
    expect(pickCategory(d, 'c-vcb', 'ingreso', /venta/i)).toBe('k3')
  })
})

describe('campaña nueva', () => {
  it('año agrícola de julio a junio', () => {
    expect(newCampaignFor('2026-12-14')).toMatchObject({ name: 'Campaña 2026/27', startDate: '2026-07-01', endDate: '2027-06-30', status: 'En curso' })
    expect(newCampaignFor('2027-03-02')).toMatchObject({ name: 'Campaña 2026/27', startDate: '2026-07-01' })
    expect(newCampaignFor('2027-07-01')).toMatchObject({ name: 'Campaña 2027/28' })
  })
})
