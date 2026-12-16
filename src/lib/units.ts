/**
 * Unidades de carga. La unidad base es SIEMPRE el kg: todo se guarda en kg y
 * las bolsas, big bags y toneladas son sólo formas de cargar y de mostrar.
 * El peso de cada envase se configura (una "bolsa de 20" puede pesar 19,5 kg netos).
 * Las cabezas (hacienda) se cuentan aparte: no tienen equivalencia en kg.
 */
import type { UnitKey, UnitSettings } from '@/data/types'

export interface UnitInfo { key: UnitKey; label: string; singular: string; plural: string; short: string }
export const UNITS: UnitInfo[] = [
  { key: 'kg', label: 'Kilos', singular: 'kg', plural: 'kg', short: 'kg' },
  { key: 'bolsa20', label: 'Bolsa de 20 kg', singular: 'bolsa de 20 kg', plural: 'bolsas de 20 kg', short: 'b20' },
  { key: 'bolsa25', label: 'Bolsa de 25 kg', singular: 'bolsa de 25 kg', plural: 'bolsas de 25 kg', short: 'b25' },
  { key: 'bigbag', label: 'Big bag', singular: 'big bag', plural: 'big bags', short: 'BB' },
  { key: 't', label: 'Toneladas', singular: 't', plural: 't', short: 't' },
  { key: 'cabeza', label: 'Cabezas (hacienda)', singular: 'cabeza', plural: 'cabezas', short: 'cab.' },
]
/** Unidades de peso (todas menos cabezas). */
export const WEIGHT_UNITS = UNITS.filter((u) => u.key !== 'cabeza')
export const unitInfo = (u: UnitKey) => UNITS.find((x) => x.key === u)!

export class UnitError extends Error {}

/** Kilos que pesa una unidad. Para cabezas devuelve null (no se convierten a kg). */
export function kgPerUnit(unit: UnitKey, cfg: UnitSettings): number | null {
  switch (unit) {
    case 'kg': return 1
    case 't': return 1000
    case 'bolsa20': return cfg.bolsa20Kg
    case 'bolsa25': return cfg.bolsa25Kg
    case 'bigbag': return cfg.bigBagKg
    case 'cabeza': return null
  }
}

function factor(unit: UnitKey, cfg: UnitSettings): number {
  const f = kgPerUnit(unit, cfg)
  if (f === null) throw new UnitError('Las cabezas de hacienda no se pueden pasar a kilos.')
  if (!(f > 0)) throw new UnitError(`El peso configurado para "${unitInfo(unit).label}" tiene que ser mayor a cero.`)
  return f
}

/** Cantidad en una unidad → kg. */
export const toKg = (qty: number, unit: UnitKey, cfg: UnitSettings) => qty * factor(unit, cfg)
/** kg → cantidad en una unidad. */
export const fromKg = (kg: number, unit: UnitKey, cfg: UnitSettings) => kg / factor(unit, cfg)
/** Precio por unidad (p. ej. $ por bolsa) → precio por kg. */
export const pricePerKg = (pricePerUnit: number, unit: UnitKey, cfg: UnitSettings) => pricePerUnit / factor(unit, cfg)
/** Precio por kg → precio por unidad. */
export const pricePerUnit = (pricePerKgValue: number, unit: UnitKey, cfg: UnitSettings) => pricePerKgValue * factor(unit, cfg)

const nf = (max: number) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: max })

/** "1.200 bolsas de 20 kg", "24 t", "48 big bags". Para bolsas y big bags redondea a enteros salvo que no sea exacto. */
export function formatQty(kg: number, unit: UnitKey, cfg: UnitSettings): string {
  const u = unitInfo(unit)
  const q = fromKg(kg, unit, cfg)
  const digits = unit === 't' ? 2 : unit === 'kg' ? 0 : Number.isInteger(Math.round(q * 100) / 100) ? 0 : 1
  const text = nf(digits).format(q)
  return `${text} ${text === '1' || text === '-1' ? u.singular : u.plural}`
}

/** Valida la configuración de pesos. Devuelve los errores por campo (vacío si está todo bien). */
export function validateUnits(cfg: UnitSettings): Partial<Record<keyof UnitSettings, string>> {
  const out: Partial<Record<keyof UnitSettings, string>> = {}
  const check = (k: keyof UnitSettings, min: number, max: number, label: string) => {
    const v = cfg[k]
    if (!(v > 0)) out[k] = `Ingresá el peso de ${label}.`
    else if (v < min || v > max) out[k] = `El peso de ${label} tiene que estar entre ${min} y ${max} kg.`
  }
  check('bolsa20Kg', 10, 30, 'la bolsa de 20')
  check('bolsa25Kg', 15, 35, 'la bolsa de 25')
  check('bigBagKg', 200, 1500, 'un big bag')
  return out
}
