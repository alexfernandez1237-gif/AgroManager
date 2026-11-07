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

## Funciones interactivas (boceto adaptable)

| Función | Dónde | Cómo se adapta |
| --- | --- | --- |
| Mapa satelital de campos y lotes | Producción → Campos y lotes → *Mapa satelital* | “Ubicar campo…” (clic en el centro del campo) y “Dibujar contorno de…” (clic en cada esquina; mide la superficie). Los contornos de la demo son ficticios. |
| Fotos por lote | Ficha del lote · Modo campo | Subir o sacar fotos; la más reciente es la portada de la tarjeta. |
| Comprobantes y remitos | Movimientos, compras y ventas | Foto o PDF adjunto con vista previa. |
| Logo y fotos de perfil | Configuración general · Usuarios · Cuadrillas | Subir imagen. |
| Clima y alertas agro | Dashboard · Modo campo | Ubicación en *Configuración general → Ubicación*. Umbrales en `src/lib/weather.ts` (`THRESHOLDS`). Fuente: Open-Meteo. |
| Precios de referencia de mercado | *Configuración general → Precios de referencia* | Carga manual con fecha y fuente; se compara en Ventas y al vender. Los precios iniciales son **ejemplos**. |
| Gráficos que filtran | Dashboard, Compras, Ventas | Tocar una barra abre las operaciones de ese mes. |
| Edición en línea | Estado de ventas y de lotes | Selector directamente en la lista o tarjeta. |
| Tableros (Kanban) | Ventas y Cuadrillas → vista *Tablero* | Arrastrar tarjetas entre columnas (en celular: “Mover a…”). |
| Agenda de vencimientos | Gestión → Agenda | Calendario mensual de cobros, pagos y jornales. |
| Deshacer | Al eliminar registros | Botón “Deshacer” en el aviso durante 8 segundos. |
| Modo campo | General → Modo campo | Botones grandes para el celular. |
| Autocompletado | Nueva venta / compra | Propone producto, precio y plazo de la última operación con ese cliente o proveedor. |
| Atajos de teclado | Toda la app | `N` venta, `C` compra, `I` ingreso, `E` egreso, `T` transferencia, `G` + letra para navegar, `/` buscar, `?` ayuda. Se editan en `src/components/layout/Shortcuts.tsx`. |
| Modo oscuro | Botón sol/luna en la barra superior | Colores en `src/index.css` (`:root[data-theme='dark']`). |
| Recorrido guiado | Primera visita o menú del perfil | Pasos editables en `src/components/layout/Tour.tsx` (`TOUR_STEPS`). |

### Adaptarlo a tu empresa
1. **Empezar con datos propios:** *Configuración general → Empezar en blanco* (conserva cuentas, categorías y productos).
2. **Empresa:** razón social, CUIT, logo y ubicación en *Configuración general*.
3. **Campos:** crear los campos y lotes, ubicarlos y dibujarlos en el mapa.
4. **Catálogos:** categorías, cuentas y usuarios en *Configuración*.
5. **Colores de cultivos:** `CROP_COLORS` en `src/pages/produccion/Campos.tsx` y `src/components/FieldMap.tsx`.

### Notas técnicas
- Los archivos (fotos, PDF, logo) se guardan en **IndexedDB** del navegador, comprimidos. No se incluyen en la copia JSON de *Configuración general*.
- El mapa usa imágenes de **Esri World Imagery** y el clima **Open-Meteo**: requieren conexión a internet. Sin conexión, el mapa muestra sólo los contornos y el clima un aviso.
- Los datos guardados de versiones anteriores se completan automáticamente (migración en `src/data/migrate.ts`), sin borrar los cambios del usuario.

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
