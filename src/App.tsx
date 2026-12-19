import { lazy, Suspense, type ComponentType } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppLayout } from './components/layout/AppLayout'
import { PageSkeleton } from './components/ui'
import { UpdateWatcher } from './components/UpdateWatcher'

// Carga diferida por módulo: cada pantalla se descarga al visitarla.
const lz = <K extends string>(loader: () => Promise<Record<K, ComponentType>>, name: K) => lazy(() => loader().then((m) => ({ default: m[name] as ComponentType })))

const P = {
  Dashboard: lz(() => import('./pages/Dashboard'), 'Dashboard'),
  Finanzas: lz(() => import('./pages/Finanzas'), 'Finanzas'),
  Agenda: lz(() => import('./pages/Agenda'), 'Agenda'),
  Cheques: lz(() => import('./pages/Cheques'), 'Cheques'),
  Facturacion: lz(() => import('./pages/Facturacion'), 'Facturacion'),
  Compras: lz(() => import('./pages/Compras'), 'Compras'),
  Ventas: lz(() => import('./pages/Ventas'), 'Ventas'),
  Stock: lz(() => import('./pages/Stock'), 'Stock'),
  Clientes: lz(() => import('./pages/Parties'), 'Clientes'),
  Proveedores: lz(() => import('./pages/Parties'), 'Proveedores'),
  ClientProfile: lz(() => import('./pages/Profile'), 'ClientProfile'),
  SupplierProfile: lz(() => import('./pages/Profile'), 'SupplierProfile'),
  Campos: lz(() => import('./pages/produccion/Campos'), 'Campos'),
  Campanas: lz(() => import('./pages/produccion/Campanas'), 'Campanas'),
  Cuadrillas: lz(() => import('./pages/produccion/Cuadrillas'), 'Cuadrillas'),
  Tierras: lz(() => import('./pages/produccion/Tierras'), 'Tierras'),
  Arrendamientos: lz(() => import('./pages/produccion/Arrendamientos'), 'Arrendamientos'),
  Riego: lz(() => import('./pages/produccion/Riego'), 'Riego'),
  Labores: lz(() => import('./pages/produccion/Labores'), 'Labores'),
  Insumos: lz(() => import('./pages/produccion/Insumos'), 'Insumos'),
  Cosecha: lz(() => import('./pages/produccion/Cosecha'), 'Cosecha'),
  Empaque: lz(() => import('./pages/produccion/Empaque'), 'Empaque'),
  Logistica: lz(() => import('./pages/Logistica'), 'Logistica'),
  Precios: lz(() => import('./pages/Precios'), 'Precios'),
  Analisis: lz(() => import('./pages/Analisis'), 'Analisis'),
  Ganaderia: lz(() => import('./pages/produccion/Ganaderia'), 'Ganaderia'),
  Reportes: lz(() => import('./pages/Reportes'), 'Reportes'),
  Asesor: lz(() => import('./pages/Asesor'), 'Asesor'),
  Categorias: lz(() => import('./pages/config/Categorias'), 'Categorias'),
  Cuentas: lz(() => import('./pages/config/Cuentas'), 'Cuentas'),
  General: lz(() => import('./pages/config/General'), 'General'),
  Usuarios: lz(() => import('./pages/config/Usuarios'), 'Usuarios'),
  Notificaciones: lz(() => import('./pages/config/Notificaciones'), 'Notificaciones'),
  NotFound: lz(() => import('./pages/NotFound'), 'NotFound'),
}

const routes: [string | undefined, keyof typeof P][] = [
  [undefined, 'Dashboard'], ['finanzas', 'Finanzas'], ['agenda', 'Agenda'], ['cheques', 'Cheques'], ['facturacion', 'Facturacion'], ['compras', 'Compras'], ['ventas', 'Ventas'], ['stock', 'Stock'], ['logistica', 'Logistica'], ['precios', 'Precios'], ['analisis', 'Analisis'],
  ['clientes', 'Clientes'], ['clientes/:id', 'ClientProfile'], ['proveedores', 'Proveedores'], ['proveedores/:id', 'SupplierProfile'],
  ['produccion/campos', 'Campos'], ['produccion/campanas', 'Campanas'], ['produccion/cuadrillas', 'Cuadrillas'],
  ['produccion/tierras', 'Tierras'], ['produccion/arrendamientos', 'Arrendamientos'], ['produccion/riego', 'Riego'],
  ['produccion/labores', 'Labores'], ['produccion/insumos', 'Insumos'], ['produccion/cosecha', 'Cosecha'], ['produccion/empaque', 'Empaque'], ['produccion/ganaderia', 'Ganaderia'],
  ['reportes', 'Reportes'], ['asesor', 'Asesor'], ['config/categorias', 'Categorias'],
  ['config/cuentas', 'Cuentas'], ['config/general', 'General'], ['config/usuarios', 'Usuarios'], ['config/notificaciones', 'Notificaciones'], ['*', 'NotFound'],
]

export function App() {
  return (
    <>
    <UpdateWatcher />
    <Routes>
      <Route element={<AppLayout />}>
        {routes.map(([path, name]) => {
          const C = P[name]
          const el = <Suspense fallback={<PageSkeleton />}><C /></Suspense>
          return path === undefined ? <Route key="index" index element={el} /> : <Route key={path} path={path} element={el} />
        })}
        {/* Pantallas unificadas: los enlaces viejos llevan a su reemplazo. */}
        <Route path="campo" element={<Navigate to="/" replace />} />
        <Route path="produccion/costos" element={<Navigate to="/produccion/campanas" replace />} />
        <Route path="informes" element={<Navigate to="/reportes" replace />} />
        <Route path="estadisticas" element={<Navigate to="/reportes" replace />} />
      </Route>
    </Routes>
    </>
  )
}
