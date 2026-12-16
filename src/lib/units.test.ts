import { describe, expect, it } from 'vitest'
import { formatQty, fromKg, kgPerUnit, pricePerKg, pricePerUnit, toKg, UnitError, validateUnits } from './units'

const cfg = { bolsa20Kg: 20, bolsa25Kg: 25, bigBagKg: 500 }

describe('unidades', () => {
  it('convierte a kg y vuelve', () => {
    expect(toKg(1200, 'bolsa20', cfg)).toBe(24_000)
    expect(toKg(3, 'bigbag', cfg)).toBe(1500)
    expect(toKg(2.5, 't', cfg)).toBe(2500)
    expect(toKg(80, 'bolsa25', cfg)).toBe(2000)
    expect(fromKg(24_000, 'bolsa20', cfg)).toBe(1200)
    expect(fromKg(24_000, 't', cfg)).toBe(24)
    for (const u of ['kg', 'bolsa20', 'bolsa25', 'bigbag', 't'] as const) expect(fromKg(toKg(37, u, cfg), u, cfg)).toBeCloseTo(37, 10)
  })

  it('usa el peso configurado de cada envase', () => {
    const real = { bolsa20Kg: 19.5, bolsa25Kg: 25, bigBagKg: 620 }
    expect(toKg(100, 'bolsa20', real)).toBe(1950)
    expect(toKg(2, 'bigbag', real)).toBe(1240)
  })

  it('convierte precios por unidad y por kg', () => {
    expect(pricePerKg(9000, 'bolsa20', cfg)).toBe(450) // $ 9.000 la bolsa = $ 450/kg
    expect(pricePerUnit(450, 'bolsa25', cfg)).toBe(11_250)
    expect(pricePerUnit(450, 't', cfg)).toBe(450_000)
    expect(pricePerKg(pricePerUnit(523.4, 'bigbag', cfg), 'bigbag', cfg)).toBeCloseTo(523.4, 10)
  })

  it('no convierte cabezas a kg', () => {
    expect(kgPerUnit('cabeza', cfg)).toBeNull()
    expect(() => toKg(10, 'cabeza', cfg)).toThrow(UnitError)
  })

  it('rechaza pesos en cero', () => {
    expect(() => toKg(10, 'bigbag', { ...cfg, bigBagKg: 0 })).toThrow(/mayor a cero/)
  })

  it('formatea cantidades en español', () => {
    expect(formatQty(24_000, 'bolsa20', cfg)).toBe('1.200 bolsas de 20 kg')
    expect(formatQty(500, 'bigbag', cfg)).toBe('1 big bag')
    expect(formatQty(500.01, 'bigbag', cfg)).toBe('1 big bag')
    expect(formatQty(24_000, 'bigbag', cfg)).toBe('48 big bags')
    expect(formatQty(24_350, 't', cfg)).toBe('24,35 t')
    expect(formatQty(30, 'bolsa20', cfg)).toBe('1,5 bolsas de 20 kg')
  })

  it('valida la configuración', () => {
    expect(validateUnits(cfg)).toEqual({})
    expect(validateUnits({ ...cfg, bigBagKg: 0 }).bigBagKg).toMatch(/Ingresá/)
    expect(validateUnits({ ...cfg, bolsa20Kg: 200 }).bolsa20Kg).toMatch(/entre 10 y 30/)
  })
})
