import { Route, Routes } from 'react-router-dom'
import { AppLayout } from './components/layout/AppLayout'
import { Dashboard } from './pages/Dashboard'
import { Finanzas } from './pages/Finanzas'
import { Compras } from './pages/Compras'
import { Ventas } from './pages/Ventas'
import { Stock } from './pages/Stock'
import { Clientes, Proveedores } from './pages/Parties'
import { Campos } from './pages/produccion/Campos'
import { Campanas } from './pages/produccion/Campanas'
import { Costos } from './pages/produccion/Costos'
import { Cuadrillas } from './pages/produccion/Cuadrillas'
import { Informes } from './pages/Informes'
import { Estadisticas } from './pages/Estadisticas'
import { Usuarios } from './pages/config/Usuarios'
import { Categorias } from './pages/config/Categorias'
import { Cuentas } from './pages/config/Cuentas'
import { General } from './pages/config/General'
import { NotFound } from './pages/NotFound'

export function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<Dashboard />} />
        <Route path="finanzas" element={<Finanzas />} />
        <Route path="compras" element={<Compras />} />
        <Route path="ventas" element={<Ventas />} />
        <Route path="stock" element={<Stock />} />
        <Route path="clientes" element={<Clientes />} />
        <Route path="proveedores" element={<Proveedores />} />
        <Route path="produccion/campos" element={<Campos />} />
        <Route path="produccion/campanas" element={<Campanas />} />
        <Route path="produccion/costos" element={<Costos />} />
        <Route path="produccion/cuadrillas" element={<Cuadrillas />} />
        <Route path="informes" element={<Informes />} />
        <Route path="estadisticas" element={<Estadisticas />} />
        <Route path="config/usuarios" element={<Usuarios />} />
        <Route path="config/categorias" element={<Categorias />} />
        <Route path="config/cuentas" element={<Cuentas />} />
        <Route path="config/general" element={<General />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
