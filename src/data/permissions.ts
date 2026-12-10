/**
 * Permisos por rol. Lo usan la app (para no dejar guardar lo que el usuario no puede tocar) y el servidor de
 * sincronización (que vuelve a controlar cada cambio). Sin imports: el servidor lo carga tal cual.
 */
export type Area = 'finanzas' | 'comercial' | 'produccion' | 'personal' | 'config'
export type RoleName = 'Administrador' | 'Administrativo' | 'Encargado' | 'Solo lectura'

export const AREAS: Record<Area, { label: string; hint: string }> = {
  finanzas: { label: 'Finanzas', hint: 'Caja y bancos, cheques, tipo de cambio y facturas' },
  comercial: { label: 'Comercial', hint: 'Clientes, proveedores, compras, ventas y precios' },
  produccion: { label: 'Producción', hint: 'Campos, lotes, labores, insumos, cosecha, stock, empaque, cargas y hacienda' },
  personal: { label: 'Personal', hint: 'Empleados, cuadrillas, jornales y liquidaciones' },
  config: { label: 'Configuración', hint: 'Usuarios, cuentas, categorías, productos y datos de la empresa' },
}

/** A qué área pertenece cada tabla de datos. "libre": cualquiera con permiso de escritura puede agregar. */
export const AREA_OF: Record<string, Area | 'libre'> = {
  movements: 'finanzas', cheques: 'finanzas', fxRates: 'finanzas', invoices: 'finanzas',
  clients: 'comercial', suppliers: 'comercial', purchases: 'comercial', sales: 'comercial', marketPrices: 'comercial',
  fields: 'produccion', plots: 'produccion', tenancies: 'produccion', leases: 'produccion', waterRights: 'produccion', canonInstallments: 'produccion', irrigationTurns: 'produccion',
  campaigns: 'produccion', lots: 'produccion', harvests: 'produccion', inputs: 'produccion', inputMoves: 'produccion', fieldTasks: 'produccion',
  locations: 'produccion', adjustments: 'produccion', packRuns: 'produccion', loads: 'produccion', herdMoves: 'produccion',
  employees: 'personal', crews: 'personal', crewJobs: 'personal', settlements: 'personal',
  users: 'config', products: 'config', accounts: 'config', categories: 'config', settings: 'config',
  changeLog: 'libre',
}
/** Tablas que se sincronizan (todas las listas con id, más la configuración como un registro único). */
export const SYNC_COLLECTIONS = Object.keys(AREA_OF).filter((k) => k !== 'settings')

export const ROLE_AREAS: Record<RoleName, Area[]> = {
  Administrador: ['finanzas', 'comercial', 'produccion', 'personal', 'config'],
  Administrativo: ['finanzas', 'comercial', 'produccion', 'personal'],
  Encargado: ['produccion', 'personal'],
  'Solo lectura': [],
}
export const ROLE_INFO: Record<RoleName, string> = {
  Administrador: 'Carga y modifica todo, incluidos los usuarios y la configuración.',
  Administrativo: 'Carga y modifica todo menos usuarios, cuentas, categorías, productos y datos de la empresa.',
  Encargado: 'Campo, galpón y personal: labores, insumos, cosecha, stock, empaque, cargas, hacienda y jornales. No toca plata ni ventas.',
  'Solo lectura': 'Ve todo (inicio, reportes, análisis) pero no puede cargar ni modificar nada. Ideal para el dueño o el contador.',
}
export const ROLES = Object.keys(ROLE_AREAS) as RoleName[]

const isRole = (r: unknown): r is RoleName => typeof r === 'string' && r in ROLE_AREAS

/** ¿Puede este rol modificar esa tabla? */
export function canEdit(role: unknown, coll: string): boolean {
  if (!isRole(role)) return false
  const area = AREA_OF[coll]
  if (!area) return role === 'Administrador'
  if (area === 'libre') return ROLE_AREAS[role].length > 0
  return ROLE_AREAS[role].includes(area)
}
export const canWrite = (role: unknown) => isRole(role) && ROLE_AREAS[role].length > 0

/** Primer cambio que el rol no puede hacer, con el motivo para mostrar; undefined si puede todos. */
export function deniedChange(role: unknown, colls: string[]): { coll: string; message: string } | undefined {
  for (const coll of colls) {
    if (canEdit(role, coll)) continue
    const area = AREA_OF[coll]
    const name = isRole(role) ? role : 'sin rol'
    return { coll, message: !canWrite(role) ? `Tu usuario es de solo lectura: no puede cargar ni modificar datos.` : `Tu usuario (${name}) no puede modificar ${area && area !== 'libre' ? AREAS[area].label.toLowerCase() : 'esos datos'}.` }
  }
  return undefined
}
