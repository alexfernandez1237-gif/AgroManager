import { Beef, Boxes, Calculator, Container, LineChart, Package, ClipboardList, Droplets, FileSignature, FileText, FlaskConical, LandPlot, Tractor, ScrollText, CalendarDays, FileCheck2, CalendarRange, Coins, LayoutDashboard, Map, Receipt, Settings, ShoppingCart, Tags, Truck, UserCheck, UserCog, Users, Wallet } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { BusinessRole } from '@/data/types'

/** `roles`: el módulo aparece sólo si el negocio tiene alguno de esos roles (Configuración → General). Sin `roles`, aparece siempre. */
export interface NavItem { to: string; label: string; icon: LucideIcon; period?: boolean; roles?: BusinessRole[] }
export const NAV: { section: string; items: NavItem[] }[] = [
  { section: 'General', items: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard, period: true }, { to: '/reportes', label: 'Reportes', icon: FileText }] },
  {
    section: 'Gestión',
    items: [
      { to: '/finanzas', label: 'Finanzas', icon: Wallet, period: true },
      { to: '/analisis', label: 'Análisis', icon: Calculator },
      { to: '/cheques', label: 'Cheques', icon: ScrollText },
      { to: '/agenda', label: 'Agenda', icon: CalendarDays },
      { to: '/compras', label: 'Compras', icon: ShoppingCart, period: true },
      { to: '/ventas', label: 'Ventas', icon: Receipt, period: true },
      { to: '/precios', label: 'Precios', icon: LineChart },
      { to: '/facturacion', label: 'Facturación', icon: FileCheck2, period: true },
      { to: '/stock', label: 'Stock', icon: Boxes },
      { to: '/logistica', label: 'Logística', icon: Container },
      { to: '/clientes', label: 'Clientes', icon: Users },
      { to: '/proveedores', label: 'Proveedores', icon: Truck },
    ],
  },
  {
    section: 'Producción',
    items: [
      { to: '/produccion/campos', label: 'Mapa y siembras', icon: Map, roles: ['productor', 'propietario'] },
      { to: '/produccion/tierras', label: 'Tierras', icon: LandPlot, roles: ['productor', 'propietario'] },
      { to: '/produccion/arrendamientos', label: 'Arrendamientos', icon: FileSignature, roles: ['productor', 'propietario'] },
      { to: '/produccion/riego', label: 'Riego', icon: Droplets, roles: ['productor', 'propietario'] },
      { to: '/produccion/labores', label: 'Labores', icon: ClipboardList, roles: ['productor'] },
      { to: '/produccion/insumos', label: 'Insumos', icon: FlaskConical, roles: ['productor'] },
      { to: '/produccion/cosecha', label: 'Cosecha', icon: Tractor, roles: ['productor'] },
      { to: '/produccion/empaque', label: 'Empaque', icon: Package, roles: ['empacador'] },
      { to: '/produccion/ganaderia', label: 'Ganadería', icon: Beef, roles: ['ganadero'] },
      { to: '/produccion/campanas', label: 'Campañas', icon: CalendarRange, roles: ['productor'] },
      { to: '/produccion/cuadrillas', label: 'Mano de obra', icon: UserCog },
    ],
  },
  {
    section: 'Configuración',
    items: [
      { to: '/config/categorias', label: 'Categorías', icon: Tags },
      { to: '/config/cuentas', label: 'Cuentas', icon: Coins },
      { to: '/config/usuarios', label: 'Usuarios', icon: UserCheck },
      { to: '/config/general', label: 'Configuración general', icon: Settings },
    ],
  },
]
export const ALL_NAV = NAV.flatMap((s) => s.items)
/** Menú filtrado por los roles del negocio (si no hay roles elegidos, se muestra todo). */
export function navFor(roles: BusinessRole[] | undefined) {
  const show = (i: NavItem) => !i.roles || !roles?.length || i.roles.some((r) => roles.includes(r))
  return NAV.map((s) => ({ ...s, items: s.items.filter(show) })).filter((s) => s.items.length > 0)
}
export const findNav = (path: string) => ALL_NAV.find((i) => (i.to === '/' ? path === '/' : path.startsWith(i.to)))
export const findSection = (path: string) => NAV.find((s) => s.items.some((i) => (i.to === '/' ? path === '/' : path.startsWith(i.to))))?.section
