import { describe, expect, it } from 'vitest'
import { createSeed } from '@/data/seed'
import { buildIndex } from '@/data/selectors'
import { allDues } from './dues'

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
