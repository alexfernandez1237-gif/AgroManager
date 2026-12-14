import type { Account, Campaign, Currency, DB, ID, Location, MovementType } from './types'

/*
 * Valores por defecto de los formularios sin depender de los ids de la demo.
 * Las cuentas, productos y categorías de un usuario real tienen ids propios (o los renombró o
 * borró en el asistente), así que el id preferido se usa solo si existe.
 */

/** Cuenta: la preferida si existe; si no, la primera del tipo y la moneda; si no, la primera. `exclude` evita repetir (transferencias). */
export function pickAccount(db: DB, preferId: ID, kind: Account['kind'], exclude?: ID, currency: Currency = 'ARS'): ID {
  const list = db.accounts.filter((a) => a.id !== exclude && a.kind !== 'Valores')
  const cur = (a: Account) => (a.currency ?? 'ARS') === currency
  return (list.find((a) => a.id === preferId)
    ?? list.find((a) => a.kind === kind && cur(a))
    ?? list.find((a) => a.kind === 'Banco' && cur(a))
    ?? list.find(cur)
    ?? list[0])?.id ?? ''
}

/** Producto: el preferido si existe; si no, el primero propio; si no, el primero. */
export function pickProduct(db: DB, preferId: ID): ID {
  return (db.products.find((p) => p.id === preferId) ?? db.products.find((p) => p.own) ?? db.products[0])?.id ?? ''
}

/** Ubicación: la preferida si existe; si no, la primera del tipo; si no, la primera. */
export function pickLocation(db: DB, preferId: ID, kind: Location['kind']): ID {
  return (db.locations.find((l) => l.id === preferId) ?? db.locations.find((l) => l.kind === kind) ?? db.locations[0])?.id ?? ''
}

/** Categoría: la preferida si existe; si no, la del tipo cuyo nombre coincide; si no, la primera del tipo. */
export function pickCategory(db: DB, preferId: ID, type: MovementType, match: RegExp): ID {
  const list = db.categories.filter((c) => c.type === type)
  return (list.find((c) => c.id === preferId) ?? list.find((c) => match.test(c.name)) ?? list[0])?.id ?? preferId
}

/** Categorías que usa el sistema al generar movimientos, con cómo reconocerlas por nombre si el usuario cambió los ids. */
const SYSTEM_CATEGORIES = {
  'c-vcb': ['ingreso', /venta.*cebolla|cebolla/i],
  'c-vot': ['ingreso', /venta/i],
  'c-mer': ['egreso', /mercader|compra/i],
  'c-cua': ['egreso', /cuadrill|mano de obra|jornal/i],
  'c-sue': ['egreso', /sueldo/i],
  'c-fle': ['egreso', /flete|log[ií]stic/i],
} as const satisfies Record<string, readonly [MovementType, RegExp]>

/** Id de una categoría del sistema que exista en estos datos. */
export function cat(db: DB, id: keyof typeof SYSTEM_CATEGORIES): ID {
  const [type, re] = SYSTEM_CATEGORIES[id]
  return pickCategory(db, id, type, re)
}

/** Campaña del año agrícola (julio a junio) que contiene `today`, para cuando todavía no hay ninguna. */
export function newCampaignFor(today: string): Omit<Campaign, 'id'> {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7))
  const start = m >= 7 ? y : y - 1
  return { name: `Campaña ${start}/${String(start + 1).slice(2)}`, startDate: `${start}-07-01`, endDate: `${start + 1}-06-30`, status: 'En curso' }
}
