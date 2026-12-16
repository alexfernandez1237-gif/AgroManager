import { describe, expect, it } from 'vitest'
import { deltaText, money, shortenMoney } from './format'
import { topSegments } from './palette'

describe('importes compactos', () => {
  it('acorta importes en pesos y en dólares, y deja el resto', () => {
    expect(shortenMoney(money(51_939_200))).toBe('$\u00a051,9\u00a0M')
    expect(shortenMoney(money(-2_500_000))).toBe('−$\u00a02,5\u00a0M')
    expect(shortenMoney('$ 446,98')).toBeUndefined()
    expect(shortenMoney('116,2 t')).toBeUndefined()
    expect(shortenMoney('US$ 1.250.000,50')).toBe('US$\u00a01,3\u00a0M')
    expect(shortenMoney('US$ 9.500')).toBeUndefined()
  })
})

describe('deltaText', () => {
  it('muestra porcentaje o "veces"', () => {
    expect(deltaText(12.34)).toBe('12,3%')
    expect(deltaText(-71)).toBe('71%')
    expect(deltaText(250)).toBe('250%')
    expect(deltaText(1382)).toBe('×14,8')
    expect(deltaText(2400)).toBe('×25')
  })
})

describe('topSegments', () => {
  const xs = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `c${i}`, value: 10 - i }))
  it('no agrupa una sola categoría', () => {
    expect(topSegments(xs(6), 5).map((s) => s.label)).toEqual(['c0', 'c1', 'c2', 'c3', 'c4', 'c5'])
  })
  it('agrupa dos o más en "Otros"', () => {
    const s = topSegments(xs(8), 5)
    expect(s.map((x) => x.label)).toEqual(['c0', 'c1', 'c2', 'c3', 'c4', 'Otros'])
    expect(s.at(-1)!.value).toBe(5 + 4 + 3)
  })
})

describe('negativos', () => {
  it('usan el signo menos y nunca dicen "−$ 0"', async () => {
    const { formatMoney } = await import('./currency')
    expect(money(-1500)).toBe('−$\u00a01.500')
    expect(money(-0.4)).toBe('$\u00a00')
    expect(formatMoney(-1500, 'ARS')).toBe('−$\u00a01.500')
    expect(formatMoney(-0.2, 'ARS')).toBe('$\u00a00')
    expect(formatMoney(-12.5, 'USD')).toBe('−US$\u00a012,50')
  })
})
