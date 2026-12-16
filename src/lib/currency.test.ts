import { describe, expect, it } from 'vitest'
import { convert, CurrencyError, formatMoney, rateOn, suggestedRate, toARS, toUSD, validateRate } from './currency'

const rates = [
  { id: 'a', date: '2026-11-01', rate: 1400, source: 'BNA' },
  { id: 'b', date: '2026-11-15', rate: 1430, source: 'BNA' },
  { id: 'c', date: '2026-11-15', rate: 1435, source: 'MEP' }, // mismo día, cargado después
  { id: 'd', date: '2026-12-01', rate: 1460, source: 'BNA' },
]

describe('monedas', () => {
  it('convierte entre pesos y dólares', () => {
    expect(toARS(100, 'USD', 1450)).toBe(145_000)
    expect(toUSD(145_000, 'ARS', 1450)).toBe(100)
    expect(convert(500, 'ARS', 'ARS', 0)).toBe(500) // misma moneda: no necesita tipo de cambio
    expect(toUSD(toARS(123.45, 'USD', 1432.5), 'ARS', 1432.5)).toBeCloseTo(123.45, 10)
  })

  it('exige tipo de cambio para convertir', () => {
    expect(() => toARS(100, 'USD', 0)).toThrow(CurrencyError)
    expect(() => toUSD(100, 'ARS', Number.NaN)).toThrow(/tipo de cambio/)
  })

  it('toma el tipo de cambio vigente en la fecha', () => {
    expect(rateOn(rates, '2026-11-10')?.rate).toBe(1400)
    expect(rateOn(rates, '2026-11-15')?.rate).toBe(1435) // el último cargado ese día
    expect(rateOn(rates, '2026-12-20')?.rate).toBe(1460)
    expect(rateOn(rates, '2026-10-01')).toBeUndefined()
  })

  it('sugiere un valor aunque la fecha sea anterior a todos', () => {
    expect(suggestedRate(rates, '2026-10-01')).toBe(1400)
    expect(suggestedRate(rates, '2026-11-20')).toBe(1435)
    expect(suggestedRate([], '2026-11-20')).toBeNull()
  })

  it('formatea importes', () => {
    expect(formatMoney(1234567.4, 'ARS')).toBe('$\u00a01.234.567')
    expect(formatMoney(1234.5, 'USD')).toBe('US$\u00a01.234,50')
  })

  it('valida el tipo de cambio cargado a mano', () => {
    expect(validateRate('')).toMatch(/Ingresá/)
    expect(validateRate(0)).toMatch(/mayor a cero/)
    expect(validateRate(1.45)).toMatch(/pesos vale 1 dólar/)
    expect(validateRate(14500, 1450)).toMatch(/cero/)
    expect(validateRate(1460, 1450)).toBeUndefined()
  })
})
