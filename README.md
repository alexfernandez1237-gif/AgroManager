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

## Versión online (GitHub Pages)

Cada vez que se suben cambios, GitHub publica la app en **https://alexfernandez1237-gif.github.io/AgroManager/** (proceso en `.github/workflows/pages.yml`). Desde el celular se abre con ese link y se instala con *Agregar a pantalla de inicio*; después abre sin señal.

- Es una versión sin servidor: **los datos se guardan en cada celular o navegador** (no se comparten entre equipos).
- La **facturación ARCA no está disponible** online: necesita el servidor con tu certificado (`npm start` en la computadora).
- Para activarla la primera vez: en GitHub, *Settings → Pages → Source: GitHub Actions*.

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
| Fotos por lote | Historia del lote (Campos y lotes) | Subir o sacar fotos; la más reciente es la portada de la tarjeta. |
| Comprobantes y remitos | Movimientos, compras y ventas | Foto o PDF adjunto con vista previa. |
| Logo y fotos de perfil | Configuración general · Usuarios · Cuadrillas | Subir imagen. |
| Clima y alertas agro | Dashboard | Ubicación en *Configuración general → Ubicación*. Umbrales en `src/lib/weather.ts` (`THRESHOLDS`). Fuente: Open-Meteo. |
| Precios de referencia de mercado | *Configuración general → Precios de referencia* | Carga manual con fecha y fuente; se compara en Ventas y al vender. Los precios iniciales son **ejemplos**. |
| Gráficos que filtran | Dashboard, Compras, Ventas | Tocar una barra abre las operaciones de ese mes. |
| Edición en línea | Estado de ventas y de lotes | Selector directamente en la lista o tarjeta. |
| Tableros (Kanban) | Ventas y Cuadrillas → vista *Tablero* | Arrastrar tarjetas entre columnas (en celular: “Mover a…”). |
| Agenda de vencimientos | Gestión → Agenda | Calendario mensual de cobros, pagos y jornales. |
| Deshacer | Al eliminar registros | Botón “Deshacer” en el aviso durante 8 segundos. |
| Autocompletado | Nueva venta / compra | Propone producto, precio y plazo de la última operación con ese cliente o proveedor. |
| Atajos de teclado | Toda la app | `N` venta, `C` compra, `I` ingreso, `E` egreso, `T` transferencia, `G` + letra para navegar, `/` buscar, `?` ayuda. Se editan en `src/components/layout/Shortcuts.tsx`. |
| Modo oscuro | Botón sol/luna en la barra superior | Colores en `src/index.css` (`:root[data-theme='dark']`). |
| Recorrido guiado | Primera visita o menú del perfil | Pasos editables en `src/components/layout/Tour.tsx` (`TOUR_STEPS`). |

### Adaptarlo a tu empresa
1. **Empezar con datos propios:** *Configuración general → Empezar en blanco* (conserva cuentas, categorías y productos) y seguí el asistente de inicio. Clientes, proveedores y movimientos se pueden importar desde una planilla.
2. **Empresa:** razón social, CUIT, logo y ubicación en *Configuración general*.
3. **Campos:** crear los campos y lotes, ubicarlos y dibujarlos en el mapa.
4. **Catálogos:** categorías, cuentas y usuarios en *Configuración*.
5. **Colores de la marca:** tokens en `src/index.css` y paleta de gráficos en `src/lib/palette.ts`.
6. **Colores de cultivos:** `CROP_COLORS` en `src/pages/produccion/Campos.tsx` y `src/components/FieldMap.tsx`.

### Notas técnicas
- Los archivos (fotos, PDF, logo) se guardan en **IndexedDB** del navegador, comprimidos. No se incluyen en la copia JSON de *Configuración general*.
- El mapa usa imágenes de **Esri World Imagery** y el clima **Open-Meteo**: requieren conexión a internet. Sin conexión, el mapa muestra sólo los contornos y el clima un aviso.
- Los datos guardados de versiones anteriores se completan automáticamente (migración en `src/data/migrate.ts`), sin borrar los cambios del usuario.

## Facturación electrónica ARCA (ex AFIP)

Pantalla *Gestión → Facturación*. Emite Factura A, B o C (según tu condición frente al IVA y la del cliente) y notas de crédito, con CAE, código QR (RG 4892) y PDF imprimible o para enviar por WhatsApp. Se puede facturar una venta ya cargada o hacer una factura manual.

La conexión con ARCA la hace **el servidor** (WSAA para el acceso y WSFEv1 para pedir el CAE). El certificado y la clave privada quedan en el servidor, nunca en el navegador.

| Modo (`ARCA_ENV`) | Qué hace |
| --- | --- |
| `simulacion` (por defecto) | No se conecta a ARCA. Numera y genera un CAE de prueba; los comprobantes salen marcados como **sin validez fiscal**. Sirve para probar. |
| `homologacion` | Servidor de pruebas de ARCA, con un certificado de homologación. Los CAE son reales pero de testing. |
| `produccion` | Comprobantes con validez fiscal. |

**Para conectarlo a ARCA:**
1. Copiá `.env.example` como `.env` y completá `ARCA_ENV` y `ARCA_CUIT` (sin guiones).
2. En *Configuración general → Facturación electrónica*, completá punto de venta, IIBB e inicio de actividades, y tocá **Generar pedido de certificado**: crea la clave privada en `data/arca/private.key` y el pedido `data/arca/request.csr` (se descarga).
3. En el sitio de ARCA (con clave fiscal): *Administración de certificados digitales* (o *WSASS* para homologación), subí el `.csr`, descargá el certificado y guardalo como `data/arca/cert.crt`.
4. En *Administrador de relaciones de clave fiscal*, autorizá ese certificado para el servicio **Facturación electrónica (wsfe)**. Creá el punto de venta del tipo *Web Services*.
5. Reiniciá el servidor y tocá **Probar conexión**.

`data/arca/` y `.env` están en `.gitignore`: no se suben al repositorio. Por seguridad, mientras la app no tenga inicio de sesión la facturación sólo responde a pedidos desde la misma computadora donde corre el servidor (`ARCA_ALLOW_REMOTE=1` lo habilita en la red).

> La simulación y la firma de los pedidos se verificaron localmente. La conexión real con los servidores de ARCA (homologación/producción) hay que probarla con tu certificado: desde el entorno donde se armó esta preview no se puede llegar a ARCA.

## Documentos

Remito (desde una venta), recibo (desde un cobro, con el importe en letras) y estado de cuenta de clientes y proveedores (desde el perfil). Todos se imprimen o guardan como PDF y se pueden mandar por WhatsApp.

## Más funciones

- **Estilo oscuro premium (por defecto):** fondo casi negro, acento verde lima y títulos en Space Grotesk. El botón de la luna en la barra superior cambia a modo claro (se guarda en el navegador). Colores en `src/index.css` (bloque `:root[data-theme='dark']`) y, para gráficos, en `src/lib/palette.ts`. Las facturas y documentos impresos salen siempre en blanco.
- **Visualizaciones:** mapa del dinero (de dónde viene y a dónde va), cascada del resultado, calendario de ventas tipo mapa de calor y números animados.
- **Historia del lote:** tocá un lote en *Campos y lotes* para ver todo lo que pasó (siembra, gastos, jornales, fotos, cosechas), el rinde real vs. esperado y en qué se gastó.
- **Presupuesto de campaña:** en *Campañas*, presupuesto por rubro vs. gastado, con proyección al cierre según el avance del calendario.
- **Simulador de precio:** en *Stock*, "¿qué pasa si…?" con precio de venta, merma y gastos: muestra cuánto deja el stock de hoy y el precio de equilibrio. No guarda nada.
- **Celular:** barra inferior con botón central para registrar, deslizar ventas y compras para cobrar, pagar o facturar, y **app instalable** (desde el navegador: *Agregar a pantalla de inicio*) que **abre sin señal** con los datos guardados en el teléfono. La facturación con ARCA necesita conexión.
- **Inicio personalizable:** botón *Personalizar* en el inicio para ocultar y reordenar bloques (se guarda en el navegador).
- **Empresa nueva:** al *Empezar en blanco*, un asistente de 4 pasos configura empresa, cuentas y productos.
- **Importar planillas:** *Configuración general → Importar desde una planilla*: clientes, proveedores o movimientos desde CSV (Excel, Google Sheets o el homebanking). Detecta columnas, muestra errores y duplicados antes de importar y se puede deshacer. Hay plantillas para descargar.

## Coherencia de los datos

- **Stock** = cosechas + compras − ventas ± ajustes (se calcula, no se carga a mano). Ejemplo incluido en la demo: compra de 10.000 kg de cebolla blanca → venta de 4.000 kg → stock 6.000 kg.
- **Saldos de clientes y proveedores** = total de la operación − cobros/pagos vinculados (movimientos financieros).
- **Saldos de cuentas** = saldo inicial + ingresos − egresos.
- **Costos de producción** = gastos imputados a cada lote + jornales de cuadrilla devengados.

## Próximos pasos hacia producción

1. Reemplazar las acciones del store (`src/data/store.tsx`) por llamadas a la API.
2. Implementar endpoints CRUD en Express sobre el esquema SQLite existente.
3. Autenticación y permisos por rol.
4. Probar la facturación con el certificado de homologación de ARCA antes de pasar a producción.
