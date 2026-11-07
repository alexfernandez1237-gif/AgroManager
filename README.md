# AgroManager

ERP agropecuario para la gestión integral de una empresa productora y comercializadora de cebolla: finanzas, compras, ventas, stock, clientes, proveedores, producción (campos, lotes, campañas, costos y cuadrillas), informes y estadísticas.

> **Estado: preview funcional.** Todos los datos son **ficticios y de demostración**. En esta etapa los datos se guardan en el almacenamiento local del navegador (`localStorage`) para que los cambios persistan al recargar. **No es una base de datos de producción.**

## Requisitos

- Node.js 22.18 o superior (usa `node:sqlite` y ejecución nativa de TypeScript).

## Uso

```bash
npm install
npm run dev        # backend (http://localhost:3000) + frontend (http://localhost:5173)
```

Producción local:

```bash
npm run build
npm start          # sirve la app compilada y la API en http://localhost:3000
```

## Stack

| Capa | Tecnología |
| --- | --- |
| Frontend | React 19 + TypeScript + Vite, Tailwind CSS 4, Recharts, lucide-react, React Router |
| Backend | Express 5 sobre Node 22 |
| Base de datos | SQLite (`node:sqlite`), esquema inicial en `server/schema.sql` |

## Estructura

```
server/            API Express + SQLite (esquema listo para la versión de producción)
src/data/          Modelo de datos, generador de datos demo, selectores y store
src/components/    UI (botones, formularios, tablas, modales), layout, gráficos, formularios de negocio
src/pages/         Pantallas por módulo
```

## Experiencia de uso

- **Dashboard** como centro de operaciones: dinero disponible con su evolución, temas que requieren atención con acciones directas (cobrar/pagar), indicadores con tendencia, actividad reciente en línea de tiempo, stock y campaña en curso.
- **Nuevo registro** desde la barra lateral (venta, compra, ingreso, egreso, transferencia, cobro, pago, cliente) y búsqueda global con `Ctrl + K`.
- **Formularios por etapas** para compras y ventas, con el resumen (total, saldo, stock resultante) siempre visible.
- **Transferencias entre cuentas propias**: mueven saldo sin contarse como ingreso ni egreso.
- **Perfiles** de clientes y proveedores (`/clientes/:id`, `/proveedores/:id`) con situación, actividad, antigüedad del saldo e historial.
- Vistas **Lista / Tabla** en los listados principales; la tabla conserva orden, filtros y paginación.

## Coherencia de los datos

- **Stock** = cosechas + compras − ventas ± ajustes (se calcula, no se carga a mano). Ejemplo incluido en la demo: compra de 10.000 kg de cebolla blanca → venta de 4.000 kg → stock 6.000 kg.
- **Saldos de clientes y proveedores** = total de la operación − cobros/pagos vinculados (movimientos financieros).
- **Saldos de cuentas** = saldo inicial + ingresos − egresos.
- **Costos de producción** = gastos imputados a cada lote + jornales de cuadrilla devengados.

## Próximos pasos hacia producción

1. Reemplazar las acciones del store (`src/data/store.tsx`) por llamadas a la API.
2. Implementar endpoints CRUD en Express sobre el esquema SQLite existente.
3. Autenticación y permisos por rol.
4. Facturación electrónica y adjuntos reales de comprobantes.
