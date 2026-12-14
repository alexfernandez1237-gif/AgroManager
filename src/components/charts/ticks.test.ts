import { describe, expect, it } from 'vitest'
import { niceTicks } from './recharts'

describe('niceTicks', () => {
  it('pasos redondos y parejos que cubren los datos', () => {
    const t = niceTicks([262_000_000, 331_000_000])!
    const steps = new Set(t.slice(1).map((x, i) => x - t[i]))
    expect(steps.size).toBe(1)
    expect(t[0]).toBeLessThanOrEqual(262_000_000)
    expect(t.at(-1)).toBeGreaterThanOrEqual(331_000_000)
    expect(t).toEqual([260_000_000, 280_000_000, 300_000_000, 320_000_000, 340_000_000])
  })
  it('un solo valor no rompe', () => { expect(niceTicks([5, 5])!.length).toBeGreaterThan(1) })
  it('sin datos', () => { expect(niceTicks([])).toBeUndefined() })
  it('todo en cero: no inventa negativos ni repite marcas', () => { expect(niceTicks([0, 0, 0])).toEqual([0, 1]) })
  it('valores chicos no positivos: pasos enteros sin repetir', () => {
    const t = niceTicks([3, 4, 3])!
    expect(t.every(Number.isInteger)).toBe(true)
    expect(new Set(t).size).toBe(t.length)
    expect(t[0]).toBeGreaterThanOrEqual(0)
  })
})
