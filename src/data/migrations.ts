/**
 * Migraciones versionadas de los datos guardados.
 *
 * Cada cambio del modelo de datos sube la versión y agrega una migración con
 * `up` (de la versión anterior a la nueva) y `down` (la vuelta atrás). Son
 * funciones puras: reciben una copia y devuelven los datos transformados, sin
 * tocar el original. Antes de migrar, la app guarda una copia de seguridad de
 * los datos tal como estaban (ver persist.ts), así que nunca se pierde nada.
 *
 * Para agregar un cambio de modelo:
 *   1. Subir CURRENT_VERSION.
 *   2. Agregar al final de MIGRATIONS una entrada { to, description, up, down }.
 *   3. Agregar el test de ida y vuelta en migrations.test.ts.
 */
import type { BusinessRole, DB, UnitSettings } from './types'

/** Versión del modelo de datos que entiende esta versión de la app. */
export const CURRENT_VERSION = 5
/** Versión más vieja que se puede migrar (las anteriores nunca llegaron a usarse con datos reales). */
export const MIN_VERSION = 3

/** Datos guardados de cualquier versión: sólo se sabe que tienen número de versión. */
export type RawData = { version: number } & Record<string, unknown>

export interface Migration {
  to: number
  description: string
  up: (data: RawData) => RawData
  down: (data: RawData) => RawData
}

export const DEFAULT_UNITS: UnitSettings = { bolsa20Kg: 20, bolsa25Kg: 25, bigBagKg: 500 }
export const DEFAULT_ROLES: BusinessRole[] = ['propietario', 'productor', 'acopiador', 'empacador', 'exportador']

type Settings = Record<string, unknown>

export const MIGRATIONS: Migration[] = [
  {
    to: 4,
    description: 'Unidades (bolsas, big bag), tipos de cambio ARS/USD y roles del negocio',
    up: (d) => {
      const settings = { ...(d.settings as Settings) }
      if (!settings.units) settings.units = { ...DEFAULT_UNITS }
      // A los datos existentes se les activan todos los roles comerciales para no ocultar nada de lo que ya usaban.
      if (!settings.businessRoles) settings.businessRoles = [...DEFAULT_ROLES]
      return { ...d, version: 4, settings, fxRates: Array.isArray(d.fxRates) ? d.fxRates : [] }
    },
    down: (d) => {
      const settings = { ...(d.settings as Settings) }
      delete settings.units
      delete settings.businessRoles
      const out: RawData = { ...d, version: 3, settings }
      delete out.fxRates
      return out
    },
  },
  {
    to: 5,
    description: 'Monedas por operación (ARS/USD con tipo de cambio), unidades de carga en compras y ventas, cuentas en dólares y cartera de cheques',
    up: (d) => {
      type Rec = Record<string, unknown>
      const accounts: Rec[] = (d.accounts as Rec[]).map((a) => ({ currency: 'ARS', ...a }))
      // Cuenta para los cheques recibidos que todavía no se depositaron.
      if (!accounts.some((a) => a.kind === 'Valores')) accounts.push({ id: 'a-cartera', name: 'Cartera de cheques', kind: 'Valores', openingBalance: 0, currency: 'ARS' })
      const trade = (x: Rec) => ({ currency: 'ARS', unit: 'kg', unitKg: 1, ...x })
      return {
        ...d, version: 5, accounts,
        movements: (d.movements as Rec[]).map((m) => ({ currency: 'ARS', ...m })),
        sales: (d.sales as Rec[]).map(trade),
        purchases: (d.purchases as Rec[]).map(trade),
        cheques: Array.isArray(d.cheques) ? d.cheques : [],
      }
    },
    down: (d) => {
      type Rec = Record<string, unknown>
      const strip = (x: Rec, keys: string[]) => { const y = { ...x }; for (const k of keys) delete y[k]; return y }
      const movements = (d.movements as Rec[]).map((m) => strip(m, ['currency', 'fxRate', 'reversal']))
      const used = new Set(movements.map((m) => m.accountId))
      const out: RawData = {
        ...d, version: 4,
        accounts: (d.accounts as Rec[]).filter((a) => !(a.id === 'a-cartera' && !used.has('a-cartera'))).map((a) => strip(a, ['currency'])),
        movements,
        sales: (d.sales as Rec[]).map((x) => strip(x, ['currency', 'fxRate', 'unit', 'unitKg'])),
        purchases: (d.purchases as Rec[]).map((x) => strip(x, ['currency', 'fxRate', 'unit', 'unitKg'])),
      }
      delete out.cheques
      return out
    },
  },
]

export class MigrationError extends Error {}

/** Lleva los datos de su versión a la versión `target` (hacia adelante o hacia atrás). */
export function migrateTo(data: RawData, target = CURRENT_VERSION): { data: RawData; applied: string[] } {
  if (typeof data?.version !== 'number') throw new MigrationError('Los datos no tienen número de versión.')
  if (data.version < MIN_VERSION) throw new MigrationError(`Los datos son de la versión ${data.version}, demasiado vieja para actualizarlos.`)
  if (target > CURRENT_VERSION || target < MIN_VERSION) throw new MigrationError(`La versión ${target} no existe en esta app.`)
  if (data.version > CURRENT_VERSION) throw new MigrationError(`Los datos son de una versión más nueva de la app (${data.version}). Actualizá la página para usar la última versión.`)
  let cur: RawData = structuredClone(data)
  const applied: string[] = []
  while (cur.version < target) {
    const m = MIGRATIONS.find((x) => x.to === cur.version + 1)
    if (!m) throw new MigrationError(`Falta la migración a la versión ${cur.version + 1}.`)
    cur = m.up(cur)
    applied.push(`↑ v${m.to}: ${m.description}`)
  }
  while (cur.version > target) {
    const m = MIGRATIONS.find((x) => x.to === cur.version)
    if (!m) throw new MigrationError(`Falta la migración para volver de la versión ${cur.version}.`)
    cur = m.down(cur)
    applied.push(`↓ v${m.to - 1}: se deshizo "${m.description}"`)
  }
  return { data: cur, applied }
}

/** Valida lo mínimo indispensable para tratar algo como datos de AgroManager. */
export function looksLikeData(x: unknown): x is RawData {
  const d = x as RawData
  return !!d && typeof d === 'object' && typeof d.version === 'number' && Array.isArray(d.movements) && !!d.settings
}

/** Atajo tipado para los datos ya en la versión actual. */
export const asDB = (d: RawData) => d as unknown as DB
