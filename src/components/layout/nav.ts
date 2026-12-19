import { Beef, Boxes, Calculator, Container, LineChart, Package, ClipboardList, Droplets, FileSignature, FileText, FlaskConical, LandPlot, Tractor, ScrollText, CalendarDays, FileCheck2, CalendarRange, Coins, LayoutDashboard, Map, Receipt, Settings, ShoppingCart, Tags, Truck, UserCheck, UserCog, Users, Wallet, BellRing, Sparkles } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { BusinessRole } from '@/data/types'

/** `roles`: el módulo aparece sólo si el negocio tiene alguno de esos roles (Configuración → General). Sin `roles`, aparece siempre. */
export interface NavItem { to: string; label: string; icon: LucideIcon; period?: boolean; roles?: BusinessRole[]; hint?: string }
export interface NavSection { section: string; items: NavItem[] }
/** Menú agrupado como lo piensa quien trabaja: la plata, lo que se vende, lo que se compra, el campo y el galpón.
 *  Las secciones de un solo ítem son enlaces directos; las otras abren un panel. */
export const NAV: NavSection[] = [
  { section: 'Inicio', items: [{ to: '/', label: 'Inicio', icon: LayoutDashboard, period: true, hint: 'Cómo viene la empresa' }] },
  {
    section: 'Plata',
    items: [
      { to: '/finanzas', label: 'Finanzas', icon: Wallet, period: true, hint: 'Caja, bancos y movimientos' },
      { to: '/cheques', label: 'Cheques', icon: ScrollText, hint: 'En cartera, depositados y emitidos' },
      { to: '/agenda', label: 'Agenda', icon: CalendarDays, hint: 'Vencimientos de cobros y pagos' },
      { to: '/analisis', label: 'Análisis', icon: Calculator, hint: 'Costos, márgenes y simuladores' },
    ],
  },
  {
    section: 'Ventas',
    items: [
      { to: '/ventas', label: 'Ventas', icon: Receipt, period: true, hint: 'Lo que se vendió y se cobra' },
      { to: '/facturacion', label: 'Facturación', icon: FileCheck2, period: true, hint: 'Facturas electrónicas con ARCA' },
      { to: '/clientes', label: 'Clientes', icon: Users, hint: 'Cuentas corrientes' },
      { to: '/precios', label: 'Precios', icon: LineChart, hint: 'Mercado y estacionalidad' },
    ],
  },
  {
    section: 'Compras',
    items: [
      { to: '/compras', label: 'Compras', icon: ShoppingCart, period: true, hint: 'Lo que se compró y se debe' },
      { to: '/proveedores', label: 'Proveedores', icon: Truck, hint: 'Cuentas corrientes' },
    ],
  },
  {
    section: 'Campo',
    items: [
      { to: '/produccion/campos', label: 'Mapa y siembras', icon: Map, roles: ['productor', 'propietario'], hint: 'Lotes y cultivos' },
      { to: '/produccion/campanas', label: 'Campañas', icon: CalendarRange, roles: ['productor'], hint: 'Costos y resultados' },
      { to: '/produccion/labores', label: 'Labores', icon: ClipboardList, roles: ['productor'], hint: 'Trabajos en cada lote' },
      { to: '/produccion/insumos', label: 'Insumos', icon: FlaskConical, roles: ['productor'], hint: 'Semillas, fertilizantes y más' },
      { to: '/produccion/cosecha', label: 'Cosecha', icon: Tractor, roles: ['productor'], hint: 'Kilos levantados' },
      { to: '/produccion/riego', label: 'Riego', icon: Droplets, roles: ['productor', 'propietario'], hint: 'Canon y turnos' },
      { to: '/produccion/tierras', label: 'Tierras', icon: LandPlot, roles: ['productor', 'propietario'], hint: 'Establecimientos' },
      { to: '/produccion/arrendamientos', label: 'Arrendamientos', icon: FileSignature, roles: ['productor', 'propietario'], hint: 'Contratos y pagos' },
      { to: '/produccion/cuadrillas', label: 'Mano de obra', icon: UserCog, hint: 'Cuadrillas y jornales' },
      { to: '/produccion/ganaderia', label: 'Ganadería', icon: Beef, roles: ['ganadero'], hint: 'Hacienda' },
    ],
  },
  {
    section: 'Galpón',
    items: [
      { to: '/stock', label: 'Stock', icon: Boxes, hint: 'Qué hay en cada depósito' },
      { to: '/produccion/empaque', label: 'Empaque', icon: Package, roles: ['empacador'], hint: 'Partidas y trazabilidad' },
      { to: '/logistica', label: 'Logística', icon: Container, hint: 'Cargas, fletes y papeles' },
    ],
  },
  { section: 'Reportes', items: [{ to: '/reportes', label: 'Reportes', icon: FileText, hint: 'Para mandar por WhatsApp o PDF' }] },
  { section: 'Asesor', items: [{ to: '/asesor', label: 'Asesor', icon: Sparkles, hint: 'Preguntale a la IA lo que quieras' }] },
  {
    section: 'Configuración',
    items: [
      { to: '/config/usuarios', label: 'Usuarios', icon: UserCheck, hint: 'Permisos y sincronización' },
      { to: '/config/notificaciones', label: 'Notificaciones', icon: BellRing, hint: 'Avisos en el celular' },
      { to: '/config/cuentas', label: 'Cuentas', icon: Coins, hint: 'Caja, bancos y billeteras' },
      { to: '/config/categorias', label: 'Categorías', icon: Tags, hint: 'Ingresos y gastos' },
      { to: '/config/general', label: 'Configuración general', icon: Settings, hint: 'Empresa, productos y más' },
    ],
  },
]
export const ALL_NAV = NAV.flatMap((s) => s.items)
/** Menú filtrado por los roles del negocio (si no hay roles elegidos, se muestra todo). */
export function navFor(roles: BusinessRole[] | undefined) {
  const show = (i: NavItem) => !i.roles || !roles?.length || i.roles.some((r) => roles.includes(r))
  return NAV.map((s) => ({ ...s, items: s.items.filter(show) })).filter((s) => s.items.length > 0)
}
export const matchPath = (i: NavItem, path: string) => (i.to === '/' ? path === '/' : path === i.to || path.startsWith(i.to + '/'))
export const findNav = (path: string) => ALL_NAV.find((i) => matchPath(i, path))
export const findSection = (path: string) => NAV.find((s) => s.items.some((i) => matchPath(i, path)))?.section
