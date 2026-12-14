import { describe, expect, it } from 'vitest'
import { money, shortenMoney } from './format'

describe('importes compactos', () => {
  it('acorta importes en pesos y deja el resto', () => {
    expect(shortenMoney(money(51_939_200))).toBe('$ 51,9 M')
    expect(shortenMoney(money(-2_500_000))).toBe('-$ 2,5 M')
    expect(shortenMoney('$ 446,98')).toBeUndefined()
    expect(shortenMoney('116,2 t')).toBeUndefined()
    expect(shortenMoney('US$ 120.000')).toBeUndefined()
  })
})
