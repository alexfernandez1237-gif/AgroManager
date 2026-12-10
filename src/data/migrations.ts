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
export const CURRENT_VERSION = 15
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
  {
    to: 6,
    description: 'Lotes físicos separados de la siembra de cada campaña, tenencia por campaña, arrendamientos y riego',
    up: (d) => {
      type Rec = Record<string, unknown>
      const fields = d.fields as Rec[]
      const lots = (d.lots as Rec[]).map((l) => ({ ...l }))
      // Cada combinación campo + nombre de lote es un mismo lote físico en distintas campañas.
      const plots: Rec[] = []
      const byKey = new Map<string, Rec>()
      const order = [...lots].sort((a, b) => String(b.sowingDate ?? '').localeCompare(String(a.sowingDate ?? ''))) // más reciente primero
      for (const l of order) {
        if (l.plotId) continue
        const key = `${l.fieldId}|${String(l.name).trim().toLowerCase()}`
        let p = byKey.get(key)
        if (!p) {
          p = { id: `pl-${l.id}`, fieldId: l.fieldId, name: l.name, hectares: l.hectares, soilType: '', irrigable: !/secano/i.test(String(l.irrigation ?? '')), coords: l.coords, notes: '' }
          if (!p.coords) delete p.coords
          byKey.set(key, p)
          plots.push(p)
        } else if ((l.hectares as number) > (p.hectares as number)) p.hectares = l.hectares
        l.plotId = p.id
      }
      const tenure = new Map(fields.map((f) => [f.id, f.tenure === 'Arrendado' ? 'arrendado' : 'propio']))
      const seen = new Set<string>()
      const tenancies: Rec[] = []
      for (const l of lots) {
        const k = `${l.plotId}|${l.campaignId}`
        if (seen.has(k)) continue
        seen.add(k)
        tenancies.push({ id: `tn-${l.id}`, plotId: l.plotId, campaignId: l.campaignId, kind: tenure.get(l.fieldId) ?? 'propio' })
      }
      return {
        ...d, version: 6, lots,
        plots: Array.isArray(d.plots) ? d.plots : plots,
        tenancies: Array.isArray(d.tenancies) ? d.tenancies : tenancies,
        leases: Array.isArray(d.leases) ? d.leases : [],
        waterRights: Array.isArray(d.waterRights) ? d.waterRights : [],
        canonInstallments: Array.isArray(d.canonInstallments) ? d.canonInstallments : [],
        irrigationTurns: Array.isArray(d.irrigationTurns) ? d.irrigationTurns : [],
      }
    },
    down: (d) => {
      type Rec = Record<string, unknown>
      const out: RawData = {
        ...d, version: 5,
        lots: (d.lots as Rec[]).map((l) => { const x = { ...l }; delete x.plotId; return x }),
        fields: (d.fields as Rec[]).map((f) => { const x = { ...f }; delete x.renspa; delete x.irrigableHa; return x }),
        adjustments: (d.adjustments as Rec[]).map((a) => { const x = { ...a }; delete x.ref; return x }),
        movements: (d.movements as Rec[]).map((m) => { const x = { ...m }; const k = (x.link as Rec | undefined)?.kind; if (k === 'lease' || k === 'canon') delete x.link; return x }),
      }
      for (const k of ['plots', 'tenancies', 'leases', 'waterRights', 'canonInstallments', 'irrigationTurns']) delete out[k]
      return out
    },
  },
  {
    to: 7,
    description: 'Siembra completa, labores (cuaderno de campo), insumos con stock, cosecha manual o mecánica con calidad y stock en campo',
    up: (d) => {
      type Rec = Record<string, unknown>
      // Tipo de cultivo de cada producto, deducido del nombre (se puede cambiar en Configuración).
      const crop = (p: Rec) => {
        const n = `${p.name} ${p.variety}`.toLowerCase()
        if (p.line === 'Cebolla' || /cebolla/.test(n)) return 'Cebolla'
        if (/trigo|cebada|avena|ma[ií]z|centeno|sorgo/.test(n)) return 'Cereal'
        if (/girasol|soja|colza/.test(n)) return 'Oleaginosa'
        if (/verdeo|alfalfa|pastura|vicia|forraj/.test(n)) return 'Forrajera'
        return 'Hortaliza'
      }
      return {
        ...d, version: 7,
        products: (d.products as Rec[]).map((p) => (p.crop ? p : { ...p, crop: crop(p) })),
        inputs: Array.isArray(d.inputs) ? d.inputs : [],
        inputMoves: Array.isArray(d.inputMoves) ? d.inputMoves : [],
        fieldTasks: Array.isArray(d.fieldTasks) ? d.fieldTasks : [],
      }
    },
    down: (d) => {
      type Rec = Record<string, unknown>
      const strip = (list: unknown, keys: string[]) => (list as Rec[]).map((x) => { const y = { ...x }; for (const k of keys) delete y[k]; return y })
      const out: RawData = {
        ...d, version: 6,
        products: strip(d.products, ['crop']),
        lots: strip(d.lots, ['cycle', 'bed', 'rowsPerBed', 'seedKgHa', 'plantsHa', 'seedLot', 'contract']),
        harvests: strip(d.harvests, ['method', 'unit', 'unitKg', 'quality', 'crewId']),
        locations: strip(d.locations, ['fieldId', 'format']),
        adjustments: strip(d.adjustments, ['kind', 'transferId']),
        movements: (d.movements as Rec[]).map((m) => { const x = { ...m }; const k = (x.link as Rec | undefined)?.kind; if (k === 'task' || k === 'input') delete x.link; return x }),
      }
      for (const k of ['inputs', 'inputMoves', 'fieldTasks']) delete out[k]
      return out
    },
  },
  {
    to: 8,
    description: 'Mano de obra: empleados, pago por jornal o a destajo (bolsa, big bag), anticipos y liquidaciones',
    up: (d) => ({
      ...d, version: 8,
      employees: Array.isArray(d.employees) ? d.employees : [],
      settlements: Array.isArray(d.settlements) ? d.settlements : [],
    }),
    down: (d) => {
      type Rec = Record<string, unknown>
      const employees = (d.employees as Rec[] | undefined) ?? []
      const crews = [...(d.crews as Rec[])]
      // Los trabajos de empleados pasan a una cuadrilla de una persona con su nombre (no se pierde el costo).
      const crewOf = new Map<string, string>()
      const jobs = (d.crewJobs as Rec[]).map((j) => {
        const x: Rec = { ...j }
        if (x.employeeId && !x.crewId) {
          const eid = String(x.employeeId)
          if (!crewOf.has(eid)) {
            const e = employees.find((y) => y.id === eid)
            const id = `cr-${eid}`
            crews.push({ id, name: String(e?.name ?? 'Empleado'), leader: String(e?.name ?? ''), phone: String(e?.phone ?? ''), members: 1, dailyRate: Number(e?.salary) || 0, specialty: String(e?.position ?? ''), active: e?.active !== false })
            crewOf.set(eid, id)
          }
          x.crewId = crewOf.get(eid)
        }
        // A destajo: se pasa a un jornal equivalente para que el total no cambie.
        if (x.basis && x.basis !== 'jornal') {
          const total = Number(x.qty) * Number(x.rate)
          const n = Math.max(1, Number(x.workers) || 1) * Math.max(0.5, Number(x.days) || 1)
          x.workers = Math.max(1, Number(x.workers) || 1); x.days = Math.max(0.5, Number(x.days) || 1); x.rate = total / n
        }
        for (const k of ['employeeId', 'basis', 'qty', 'harvestId']) delete x[k]
        return x
      })
      const out: RawData = {
        ...d, version: 7,
        crews: crews.map((c) => { const y = { ...c }; delete y.basis; delete y.unitRate; return y }),
        crewJobs: jobs,
        movements: (d.movements as Rec[]).map((m) => { const x = { ...m }; const k = (x.link as Rec | undefined)?.kind; if (k === 'settlement' || k === 'advance') delete x.link; return x }),
      }
      delete out.employees
      delete out.settlements
      return out
    },
  },
  {
    to: 9,
    description: 'Comercial: tipos de venta (contado, cuenta corriente, consignación, exportación), liquidación de consignaciones, condiciones y origen de compras, pagos y cobros a cuenta',
    up: (d) => {
      type Rec = Record<string, unknown>
      return {
        ...d, version: 9,
        sales: (d.sales as Rec[]).map((s) => (s.saleType ? s : { ...s, saleType: s.currency === 'USD' ? 'Exportación' : String(s.dueDate ?? '') <= String(s.date) ? 'Contado' : 'Cuenta corriente' })),
      }
    },
    down: (d) => {
      type Rec = Record<string, unknown>
      const sales = (d.sales as Rec[]).map((s) => {
        const x: Rec = { ...s }
        const c = x.consignment as Rec | undefined
        // Consignación liquidada: el precio pasa a ser el neto por kg enviado, así el total no cambia.
        if (c?.settledDate) {
          const kgSold = Number(c.kgSold ?? x.kg)
          const gross = kgSold * Number(x.pricePerKg)
          const net = gross - (gross * Number(c.commissionPct || 0)) / 100 - Number(c.charges || 0)
          x.pricePerKg = Number(x.kg) ? net / Number(x.kg) : 0
        }
        for (const k of ['saleType', 'consignment', 'destination']) delete x[k]
        return x
      })
      return {
        ...d, version: 8, sales,
        purchases: (d.purchases as Rec[]).map((p) => { const x = { ...p }; for (const k of ['condition', 'terms', 'origin']) delete x[k]; return x }),
        movements: (d.movements as Rec[]).map((m) => { const x = { ...m }; if ((x.link as Rec | undefined)?.kind === 'onAccount') delete x.link; return x }),
      }
    },
  },
  {
    to: 10,
    description: 'Galpón de empaque: partidas con origen (lote propio o productor y RENSPA), calibres, envases, descarte, merma y trazabilidad hasta la venta',
    up: (d) => ({ ...d, version: 10, packRuns: Array.isArray(d.packRuns) ? d.packRuns : [] }),
    down: (d) => {
      type Rec = Record<string, unknown>
      const { packRuns: _p, ...rest } = d
      return {
        ...rest, version: 9,
        // Los ajustes de stock del empaque (descarte, merma, traslado al galpón) se conservan: el stock no cambia.
        adjustments: (d.adjustments as Rec[]).map((a) => { const x = { ...a }; if ((x.ref as Rec | undefined)?.kind === 'pack') delete x.ref; return x }),
        sales: (d.sales as Rec[]).map((s) => { const x = { ...s }; delete x.packLines; return x }),
      }
    },
  },
  {
    to: 11,
    description: 'Logística: cargas con camión, chofer, transportista, ruta, flete, remito, DTV-e y certificados de exportación',
    up: (d) => ({ ...d, version: 11, loads: Array.isArray(d.loads) ? d.loads : [] }),
    down: (d) => {
      type Rec = Record<string, unknown>
      const { loads: _l, ...rest } = d
      return {
        ...rest, version: 10,
        // Los pagos de flete se conservan como egresos sueltos (sin el vínculo a la carga).
        movements: (d.movements as Rec[]).map((m) => { const x = { ...m }; if ((x.link as Rec | undefined)?.kind === 'load') delete x.link; return x }),
      }
    },
  },
  {
    to: 12,
    description: 'Ganadería: rodeo por campo y categoría, nacimientos, compras, ventas con kilos y precio, muertes, traslados y cambios de categoría',
    up: (d) => ({ ...d, version: 12, herdMoves: Array.isArray(d.herdMoves) ? d.herdMoves : [] }),
    down: (d) => {
      type Rec = Record<string, unknown>
      const { herdMoves: _h, ...rest } = d
      return {
        ...rest, version: 11,
        // Los cobros y pagos de hacienda quedan como movimientos sueltos; la actividad "Ganadería" pasa a "Otros productos".
        movements: (d.movements as Rec[]).map((m) => { const x = { ...m }; if ((x.link as Rec | undefined)?.kind === 'herd') delete x.link; if (x.activity === 'Ganadería') x.activity = 'Otros productos'; return x }),
      }
    },
  },
  {
    to: 13,
    description: 'Precios de mercado: registro manual por fecha, mercado, calibre y unidad, y mercado de referencia para comparar las ventas',
    up: (d) => ({ ...d, version: 13, marketPrices: Array.isArray(d.marketPrices) ? d.marketPrices : [] }),
    down: (d) => {
      type Rec = Record<string, unknown>
      const { marketPrices: _p, ...rest } = d
      const { priceRefs: _r, ...settings } = (d.settings ?? {}) as Rec
      return { ...rest, version: 12, settings }
    },
  },
  {
    to: 14,
    description: 'Finanzas y análisis: costo por hectárea y por kilo con arrendamiento, canon e indirectos prorrateados, márgenes en pesos y dólares, punto de equilibrio y flujo de caja proyectado',
    up: (d) => {
      type Rec = Record<string, unknown>
      const settings = (d.settings ?? {}) as Rec
      return { ...d, version: 14, settings: { ...settings, costing: settings.costing ?? { adminShare: 50 } } }
    },
    down: (d) => {
      type Rec = Record<string, unknown>
      const { costing: _c, ...settings } = (d.settings ?? {}) as Rec
      return { ...d, version: 13, settings }
    },
  },
  {
    to: 15,
    description: 'Multiusuario: registro de actividad (quién cambió qué y cuándo)',
    up: (d) => ({ ...d, version: 15, changeLog: (d.changeLog as unknown[]) ?? [] }),
    down: (d) => {
      const { changeLog: _l, ...rest } = d
      return { ...rest, version: 14 }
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
