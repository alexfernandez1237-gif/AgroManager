import {
  BarChart3, Boxes, CalendarDays, Smartphone, FileCheck2, Building2, CalendarRange, Coins, FileBarChart, LayoutDashboard, Map, Receipt, Settings, ShoppingCart,
  Tags, Truck, UserCog, Users, Wallet, Calculator,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export interface NavItem { to: string; label: string; icon: LucideIcon; period?: boolean }
export const NAV: { section: string; items: NavItem[] }[] = [
  { section: 'General', items: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard, period: true }, { to: '/campo', label: 'Modo campo', icon: Smartphone }] },
  {
    section: 'Gestión',
    items: [
      { to: '/finanzas', label: 'Finanzas', icon: Wallet, period: true },
      { to: '/agenda', label: 'Agenda', icon: CalendarDays },
      { to: '/compras', label: 'Compras', icon: ShoppingCart, period: true },
      { to: '/ventas', label: 'Ventas', icon: Receipt, period: true },
      { to: '/facturacion', label: 'Facturación', icon: FileCheck2, period: true },
      { to: '/stock', label: 'Stock', icon: Boxes },
      { to: '/clientes', label: 'Clientes', icon: Users },
      { to: '/proveedores', label: 'Proveedores', icon: Truck },
    ],
  },
  {
    section: 'Producción',
    items: [
      { to: '/produccion/campos', label: 'Campos y lotes', icon: Map },
      { to: '/produccion/campanas', label: 'Campañas', icon: CalendarRange },
      { to: '/produccion/costos', label: 'Costos de producción', icon: Calculator },
      { to: '/produccion/cuadrillas', label: 'Cuadrillas', icon: UserCog },
    ],
  },
  {
    section: 'Análisis',
    items: [
      { to: '/informes', label: 'Informes', icon: FileBarChart, period: true },
      { to: '/estadisticas', label: 'Estadísticas', icon: BarChart3, period: true },
    ],
  },
  {
    section: 'Configuración',
    items: [
      { to: '/config/usuarios', label: 'Usuarios', icon: Building2 },
      { to: '/config/categorias', label: 'Categorías', icon: Tags },
      { to: '/config/cuentas', label: 'Cuentas', icon: Coins },
      { to: '/config/general', label: 'Configuración general', icon: Settings },
    ],
  },
]
export const ALL_NAV = NAV.flatMap((s) => s.items)
export const findNav = (path: string) => ALL_NAV.find((i) => (i.to === '/' ? path === '/' : path.startsWith(i.to)))
export const findSection = (path: string) => NAV.find((s) => s.items.some((i) => (i.to === '/' ? path === '/' : path.startsWith(i.to))))?.section
