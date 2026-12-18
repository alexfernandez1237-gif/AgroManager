/**
 * Monedas: pesos (ARS, moneda base) y dólares (USD).
 * Cada operación guarda el tipo de cambio de su fecha; los reportes pueden
 * mostrarse en cualquiera de las dos monedas usando ese tipo de cambio.
 * El tipo de cambio es siempre "pesos por 1 dólar".
 */
import type { Currency, FxRate } from '@/data/types'

export class CurrencyError extends Error {}

/** Tipo de cambio vigente en una fecha: el último cargado ese día o antes. */
export function rateOn(rates: FxRate[], date: string): FxRate | undefined {
  let best: FxRate | undefined
  for (const r of rates) if (r.date <= date && (!best || r.date > best.date || (r.date === best.date && r.id > best.id))) best = r
  return best
}

/**
 * Valor sugerido para una operación: el vigente en esa fecha o, si la fecha es
 * anterior a todos los cargados, el más viejo que haya. null si no hay ninguno.
 */
export function suggestedRate(rates: FxRate[], date: string): number | null {
  const r = rateOn(rates, date)
  if (r) return r.rate
  if (!rates.length) return null
  return [...rates].sort((a, b) => a.date.localeCompare(b.date))[0].rate
}

function checkRate(rate: number) {
  if (!(rate > 0) || !Number.isFinite(rate)) throw new CurrencyError('Falta el tipo de cambio de la operación (pesos por dólar).')
}

/** Convierte un importe entre monedas con el tipo de cambio dado (pesos por dólar). */
export function convert(amount: number, from: Currency, to: Currency, rate: number): number {
  if (from === to) return amount
  checkRate(rate)
  return from === 'USD' ? amount * rate : amount / rate
}
export const toARS = (amount: number, currency: Currency, rate: number) => convert(amount, currency, 'ARS', rate)
export const toUSD = (amount: number, currency: Currency, rate: number) => convert(amount, currency, 'USD', rate)

const ars = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const usd = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
/** "$ 1.234.567" o "US$ 1.234,56". */
export function formatMoney(amount: number, currency: Currency): string {
  const a = Math.abs(amount || 0)
  // Sin "−$ 0": el signo sólo si queda algo después de redondear.
  const sign = amount < 0 && (currency === 'USD' ? a >= 0.005 : a >= 0.5) ? '−' : ''
  return currency === 'USD' ? `${sign}US$\u00a0${usd.format(a)}` : `${sign}$\u00a0${ars.format(Math.round(a))}`
}

/** Valida un tipo de cambio cargado a mano. Devuelve el mensaje de error o undefined. */
export function validateRate(rate: number | '' | null | undefined, previous?: number | null): string | undefined {
  if (rate === '' || rate === null || rate === undefined) return 'Ingresá el tipo de cambio.'
  if (!(rate > 0)) return 'El tipo de cambio tiene que ser mayor a cero.'
  if (rate < 10) return 'Parece un valor en dólares: ingresá cuántos pesos vale 1 dólar.'
  // Aviso si se aparta mucho del último cargado (probable error de tipeo, p. ej. un cero de más).
  if (previous && (rate > previous * 3 || rate < previous / 3)) return `Es muy distinto al último cargado ($\u00a0${ars.format(previous)}). Revisá que no sobre ni falte un cero.`
  return undefined
}
