import { describe, expect, it } from 'vitest'
import { createSeed } from '@/data/seed'
import { buildIndex } from '@/data/selectors'
import { allDues, commitmentsAt, isCommitment, payablesWithHerd } from './dues'
import { dueWhat } from './report'

describe('allDues', () => {
  it('suma la hacienda a cobrar y los fletes a pagar, con la pantalla donde se registran', () => {
    const d = createSeed('2026-12-16')
    const dues = allDues(d, buildIndex(d), '2026-12-16')
    const herd = dues.filter((x) => x.id.startsWith('h-'))
    const freight = dues.filter((x) => x.id.startsWith('f-'))
    expect(herd.length).toBeGreaterThan(0)
    expect(herd.every((x) => x.to?.startsWith('/produccion/ganaderia?pagar=') && x.balance > 0)).toBe(true)
    expect(freight.every((x) => x.kind === 'pago' && x.to?.startsWith('/logistica?carga='))).toBe(true)
    expect(dues.map((x) => x.dueDate)).toEqual([...dues.map((x) => x.dueDate)].sort())
  })
})

describe('canon y arrendamientos a pagar', () => {
  it('no son deuda ("Debemos") pero sí algo a pagar: se cuentan aparte', () => {
    const d = createSeed('2026-12-16')
    const dues = allDues(d, buildIndex(d), '2026-12-16')
    const c = dues.filter(isCommitment).reduce((t, x) => t + x.balance, 0)
    expect(c).toBeGreaterThan(0)
    expect(commitmentsAt(d, '2026-12-16')).toBeCloseTo(c, 0)
    // "Debemos" no los incluye.
    const debts = payablesWithHerd(d, '2026-12-16')
    const nonCommit = dues.filter((x) => x.kind !== 'cobro' && !isCommitment(x) && /^[pjlhfit]-/.test(x.id)).reduce((t, x) => t + x.balance, 0)
    expect(debts).toBeCloseTo(nonCommit, 0)
  })
})

describe('insumos y labores sin pagar', () => {
  it('entran en la agenda y en "Debemos" hasta que se pagan', () => {
    const d = createSeed('2026-12-16')
    const input = d.inputs[0]
    const sup = d.suppliers[0]
    d.inputMoves.push({ id: 'im-x', inputId: input.id, date: '2026-12-01', qty: 10, unitCost: 1000, currency: 'ARS', supplierId: sup.id, notes: '' })
    const before = payablesWithHerd(d, '2026-12-16')
    const due = allDues(d, buildIndex(d), '2026-12-16').find((x) => x.id === 'i-im-x')
    expect(due).toMatchObject({ kind: 'pago', balance: 10_000, dueDate: '2026-12-31', party: sup.name, to: '/produccion/insumos?pagar=im-x' })
    d.movements.push({ id: 'mv-x', type: 'egreso', date: '2026-12-10', amount: 4_000, currency: 'ARS', account: d.accounts[0]?.id ?? '', category: 'Insumos', description: 'Pago', link: { kind: 'input', id: 'im-x' } } as never)
    expect(allDues(d, buildIndex(d), '2026-12-16').find((x) => x.id === 'i-im-x')?.balance).toBe(6_000)
    expect(payablesWithHerd(d, '2026-12-16')).toBeCloseTo(before - 4_000, 0)
  })
})

describe('dueWhat', () => {
  it('una consignación sin liquidar se lee como liquidación, no como cobro', () => {
    expect(dueWhat({ kind: 'cobro', party: 'Frutihortícola', number: 'V-0291 (consignación a liquidar)' })).toBe('liquidar la consignación de Frutihortícola (importe estimado)')
    expect(dueWhat({ kind: 'cobro', party: 'Frutihortícola', number: 'V-0292' })).toBe('cobrar a Frutihortícola')
  })
})
