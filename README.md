# AgroManager

ERP agropecuario para la gestión integral de una empresa productora y comercializadora de cebolla: finanzas, compras, ventas, stock, clientes, proveedores, producción (campos, lotes, campañas y cuadrillas) y **reportes por día, semana, mes o año para mandar por WhatsApp o PDF**.

Pensado para que una persona cargue los datos (la parte administrativa) y le mande al dueño un reporte claro de cómo va la empresa.

> **Estado: preview funcional.** Los datos de ejemplo son **ficticios**. Los datos se guardan en el navegador (IndexedDB) y, si activás la **sincronización**, también en el servidor de AgroManager para compartirlos entre la computadora y los celulares (ver [Usuarios, permisos y sincronización](#usuarios-permisos-y-sincronización)).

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

- Es una versión sin servidor: **los datos se guardan en cada celular o navegador**. Para compartirlos entre equipos hace falta el servidor de AgroManager (ver [sincronización](#usuarios-permisos-y-sincronización)).
- La **facturación ARCA no está disponible** online: necesita el servidor con tu certificado (`npm start` en la computadora).
- Para activarla la primera vez: en GitHub, *Settings → Pages → Source: GitHub Actions*.

## Stack

| Capa | Tecnología |
| --- | --- |
| Frontend | React 19 + TypeScript + Vite, Tailwind CSS 4, Recharts, lucide-react, React Router |
| Backend | Express 5 sobre Node 22 |
| Base de datos | En el navegador, IndexedDB. En el servidor, SQLite (`node:sqlite`): sincronización (`server/sync.ts`) y facturación |

## Estructura

```
server/            API Express + SQLite (esquema listo para la versión de producción)
src/data/          Modelo de datos, generador de datos demo, selectores y store
src/components/    UI (botones, formularios, tablas, modales), layout, gráficos, formularios de negocio
src/pages/         Pantallas por módulo
```

## Reportes para el dueño

### Vista simple

Una sola pantalla pensada para quien no quiere ver tablas: frases cortas y números redondeados (*"quedaron $ 14,4 millones a favor"*), un semáforo de **¿Cómo venimos?** y tarjetas con preguntas (*¿Cuánta plata hay?, ¿Cuánto vendimos?, ¿Quién nos debe y a quién le debemos?, En los próximos días, ¿Qué hay en el galpón?, ¿Cómo viene el campo?, Lo último que se cargó*). Cada tarjeta tiene un **Ver detalle** para abrir el desglose, botones grandes de *Hoy, Semana, Mes y Año* (con flechas para ir atrás) y un botón para **mandar el resumen por WhatsApp**.

- Es la pantalla de inicio de los usuarios **Solo lectura** (por ejemplo, el dueño en el celular).
- Se activa o desactiva por dispositivo: botón **Vista simple** en Inicio, o *Configuración → Usuarios → Vista simple en este dispositivo*. Desde la vista simple, **Ver la app completa** vuelve a la normal.

### Reporte completo

Menú **Reportes**: elegí *Día, Semana, Mes o Año* (con las flechas vas a períodos anteriores) y:

- **Enviar por WhatsApp:** arma un mensaje con plata en caja y bancos, lo que entró y salió, la ganancia o pérdida, ventas, compras, gastos principales, lo que nos deben y debemos, vencimientos de la semana y stock. Cargá una vez el número de WhatsApp de quien lo recibe.
- **PDF / Imprimir:** el mismo reporte como documento (en el diálogo de impresión elegí *Guardar como PDF*).
- **Tablas para exportar:** estado de resultados, flujo de caja, cuentas corrientes y compras/ventas por producto, en CSV para Excel o el contador.

## Usuarios, permisos y sincronización

*Configuración → Usuarios*. Cada persona tiene su usuario con un rol:

| Rol | Puede cargar o modificar |
| --- | --- |
| **Administrador** | Todo, incluidos usuarios, cuentas, categorías, productos y datos de la empresa. |
| **Administrativo** | Finanzas, compras y ventas, producción y personal. No toca usuarios ni la configuración. |
| **Encargado** | Campo, galpón y personal: labores, insumos, cosecha, stock, empaque, cargas, hacienda y jornales. No toca plata ni ventas. |
| **Solo lectura** | Nada: ve todo (inicio, reportes, análisis, Excel y PDF). Ideal para el dueño o el contador. |

- Todos ven todo; los permisos controlan qué se puede **cargar o modificar**. Un intento sin permiso se corta con un aviso y no se guarda nada. Quien es de solo lectura ve *Modo consulta* arriba y, en el celular, *Reportes* en lugar del botón de registrar.
- **Registro de actividad:** quién cargó o cambió qué, y cuándo (las últimas 400 acciones, filtrables por usuario).
- **Sincronización:** el administrador la activa desde su dispositivo (sube los datos y pone su contraseña), después pone la contraseña de cada usuario, y cada uno entra desde su celular o computadora con su email. Cada 30 segundos (y enseguida después de cada cambio) se sube lo nuevo y se baja lo que cargaron los demás. **Sin señal todo sigue funcionando**: los cambios quedan pendientes (se ve arriba, en el punto de color junto al usuario) y se suben cuando vuelve la conexión.
- Si dos personas cambian el mismo registro, queda el último que llega al servidor. El servidor **vuelve a controlar cada cambio con el rol del usuario**: un usuario de solo lectura no puede modificar nada aunque arme el pedido a mano. Siempre queda al menos un administrador activo.
- Contraseñas guardadas con *scrypt* y sal; sesiones por token (se guarda sólo su hash) que vencen a los 120 días sin uso; hasta 10 intentos de entrada cada 15 minutos. Dar de baja a un usuario corta su acceso en el momento.
- Al entrar desde un dispositivo nuevo, sus datos se reemplazan por los del servidor (antes se guarda una copia de seguridad). Con la sincronización activa no se puede *Restablecer demo* ni *Empezar en blanco* (cambiaría los datos de todos).
- **Las fotos y adjuntos no se sincronizan:** quedan en el dispositivo donde se cargaron.

**Poner el servidor en internet** (hace falta para usarla desde el celular fuera de la casa):

1. En una computadora o servidor que quede prendido (un VPS chico alcanza), con Node 22.18 o superior: `npm install`, `npm run build` y `npm start`. Los datos quedan en `data/agromanager.db` (cambiable con `AGRO_DB`): **hacé copia de ese archivo**.
2. Ponelo detrás de **HTTPS** con un dominio (por ejemplo con Caddy: `caddy reverse-proxy --from agro.tuempresa.com.ar --to localhost:3000`).
3. Abrí la app desde esa dirección: la sincronización encuentra sola el servidor. Si preferís usar la versión de GitHub Pages, agregá en el `.env` del servidor `SYNC_ORIGINS=https://alexfernandez1237-gif.github.io` y escribí la dirección del servidor en *Configuración → Usuarios*.

## Experiencia de uso

- **Dashboard** como centro de operaciones: dinero disponible con su evolución, temas que requieren atención con acciones directas (cobrar/pagar), indicadores con tendencia, actividad reciente en línea de tiempo, stock y campaña en curso.
- **Nuevo registro** desde la barra lateral (venta, compra, ingreso, egreso, transferencia, cobro, pago, cliente) y búsqueda global con `Ctrl + K`.
- **Formularios por etapas** para compras y ventas, con el resumen (total, saldo, stock resultante) siempre visible.
- **Transferencias entre cuentas propias**: mueven saldo sin contarse como ingreso ni egreso.
- **Perfiles** de clientes y proveedores (`/clientes/:id`, `/proveedores/:id`) con situación, actividad, antigüedad del saldo e historial.

## Funciones interactivas (boceto adaptable)

| Función | Dónde | Cómo se adapta |
| --- | --- | --- |
| Mapa satelital de campos y lotes | Producción → Campos y lotes → *Mapa satelital* | “Ubicar campo…” (clic en el centro del campo) y “Dibujar contorno de…” (clic en cada esquina; mide la superficie). Los contornos de la demo son ficticios. |
| Fotos por lote | Historia del lote (Campos y lotes) | Subir o sacar fotos; la más reciente es la portada de la tarjeta. |
| Comprobantes y remitos | Movimientos, compras y ventas | Foto o PDF adjunto con vista previa. |
| Logo y fotos | Configuración general · Cuadrillas | Subir imagen. |
| Clima y alertas agro | Dashboard | Ubicación en *Configuración general → Ubicación*. Umbrales en `src/lib/weather.ts` (`THRESHOLDS`). Fuente: Open-Meteo. |
| Gráficos que filtran | Dashboard, Compras, Ventas | Tocar una barra abre las operaciones de ese mes. |
| Edición en línea | Estado de ventas y de lotes | Selector directamente en la lista o tarjeta. |
| Agenda de vencimientos | Gestión → Agenda | Calendario mensual de cobros, pagos y jornales. |
| Deshacer | Al eliminar registros | Botón “Deshacer” en el aviso durante 8 segundos. |
| Autocompletado | Nueva venta / compra | Propone producto, precio y plazo de la última operación con ese cliente o proveedor. |

### Adaptarlo a tu empresa
1. **Empezar con datos propios:** *Configuración general → Empezar en blanco* (conserva cuentas, categorías y productos) y seguí el asistente de inicio. Clientes, proveedores y movimientos se pueden importar desde una planilla.
2. **Empresa:** razón social, CUIT, logo y ubicación en *Configuración general*.
3. **Campos:** crear los campos y lotes, ubicarlos y dibujarlos en el mapa.
4. **Catálogos:** categorías y cuentas en *Configuración*.
5. **Colores de la marca:** tokens en `src/index.css` y paleta de gráficos en `src/lib/palette.ts`.
6. **Colores de cultivos:** `CROP_COLORS` en `src/pages/produccion/Campos.tsx` y `src/components/FieldMap.tsx`.

### Datos, versiones y copias de seguridad
- Los datos se guardan en **IndexedDB** del navegador (base `agromanager-data`). Los que versiones anteriores dejaron en `localStorage` se pasan solos la primera vez, con copia de seguridad.
- Cada cambio del modelo de datos sube la versión y tiene una **migración reversible** (`up` y `down`) en `src/data/migrations.ts`. Antes de migrar, restaurar, restablecer la demo o empezar en blanco se guarda una **copia automática** (*Configuración → Copias de seguridad automáticas*, las últimas 20), que se puede descargar o restaurar.
- Si los datos son de una versión más nueva de la app, no se modifican ni se guardan cambios hasta recargar la página.
- Cada cambio se guarda en el momento, aunque se cierre la página enseguida.

### Unidades y monedas
- La unidad base es siempre el **kg**. Bolsa de 20, bolsa de 25, big bag y toneladas se convierten con los pesos de *Configuración → Unidades y monedas* (`src/lib/units.ts`). Las cabezas de hacienda se cuentan aparte.
- La moneda base es el **peso**; los dólares se convierten con el **tipo de cambio por fecha** que se carga en la misma sección (`src/lib/currency.ts`). Los valores de la demo son de ejemplo.
- *Configuración → ¿Qué hace la empresa?* define los roles del negocio (propietario, productor, acopiador, empacador, exportador, ganadero) para mostrar sólo los módulos que se usan.

### Operaciones en pesos o en dólares, en bolsas o big bags
- **Compras y ventas** se cargan en kg, bolsas de 20 o 25, big bags o toneladas (se guarda el peso por envase de ese momento) y en **pesos o dólares** con el tipo de cambio del día (se sugiere el vigente).
- **Cuentas en dólares** (*Configuración → Cuentas*): llevan su saldo en dólares; el total de caja las valúa al último tipo de cambio. Una transferencia entre una cuenta en pesos y una en dólares registra la compra o venta de dólares.
- **Deudas en dólares**: un cobro o pago en pesos se pasa a dólares con el tipo de cambio del día del cobro, así la deuda baja en dólares. En pesos, las operaciones se valúan al tipo de cambio de la operación.
- **Cheques y e-cheq** (menú *Cheques*): al cobrar con cheque o e-cheq se guarda en la cartera (cuenta "Cartera de cheques") con número, banco y fecha de pago. Desde la cartera se **deposita** (pasa al banco), se **endosa** a un proveedor (al registrar un pago con medio Cheque) o se marca **rechazado** (sale de la cuenta y la deuda del cliente vuelve). Los emitidos se siguen hasta que se debitan. Alertas en el inicio para depositar o tener fondos.
- **Reportes en pesos o dólares**: cada importe se convierte con el tipo de cambio de su fecha.
- **Adjuntos** en clientes, proveedores y cheques, además de movimientos, compras, ventas y lotes.

### Tierras, arrendamientos y riego
- **Tierras** (menú *Producción*): cada establecimiento con RENSPA, hectáreas totales y regables, y sus **lotes físicos** (la parcela: superficie, suelo, si es regable). Lo que se siembra cada campaña es una *siembra* sobre un lote físico, así queda el **historial de rotación** (qué hubo en cada lote, campaña por campaña) y la **tenencia** de cada lote en cada campaña (propio, arrendado, cedido o mediería).
- **Arrendamientos**: contratos de tierra que se toman o se ceden, por campaña y por lotes. Se pagan a **monto fijo** (pesos o dólares, en cuotas), **en especie** (p. ej. 300 bolsas de 25 kg) o con un **porcentaje de la cosecha** de esos lotes. Pagar o cobrar registra el movimiento en Finanzas; entregar o recibir mercadería mueve el stock. Muestra saldo, vencido y próxima cuota; foto o PDF del contrato.
- **Riego**: derechos de riego por establecimiento (consorcio y hectáreas), **canon** en cuotas con su estado (pagada, parcial, pendiente, vencida) y pago, y **turnos de riego** por lote con el último riego de cada lote.
- El inicio avisa cuotas de arrendamiento y de canon vencidas o por vencer en 10 días.
- El menú muestra estos módulos sólo si en *Configuración → ¿Qué hace la empresa?* está marcado *Propietario de campo* o *Productor*.

### Producción: siembra, labores, insumos y cosecha
- **Siembra completa** (en *Mapa y siembras → Nuevo lote*): ciclo (temprana, intermedia, tardía), tablón, surco o plano con líneas, kg de semilla/ha, densidad, lote de semilla y **siembra bajo contrato** (p. ej. girasol semilla). Cultivos de la zona (trigo, cebada, avena, maíz, girasol, girasol semilla, zapallo, verdeos) se agregan con un clic en *Configuración → Productos y cultivos*.
- **Labores** (cuaderno de campo): preparación, siembra, fertilización, pulverización, riego, cosecha… propias o de **contratista** (precio por ha en $ o US$, con su pago vinculado). Cada labor registra los **insumos usados** (dosis por ha o total), que salen del stock.
- **Insumos**: semillas, fertilizantes, fitosanitarios y combustible con stock, **costo promedio ponderado**, stock mínimo con aviso, compras (pagadas en el momento o después) y recuentos. El costo de lo usado se imputa al lote donde se aplicó.
- **Cosecha**: manual (con cuadrilla) o mecánica, en kg, bolsas, big bags o toneladas, con **calidad**. **Rinde por lote** contra lo esperado. **Stock en campo** (pilas, big bags) con mermas, descartes y **traslados** al galpón.
- El costo de cada lote suma ahora gastos imputados, jornales, labores de contratistas e insumos usados.

### Mano de obra: cuadrillas, empleados, anticipos y liquidaciones
- **Cuadrillas** (cosecha, carpida, galpón) que cobran **por jornal** (personas × días) o **a destajo**: por bolsa, big bag, kg o hectárea. El precio habitual queda en la cuadrilla y se propone solo.
- **Empleados** permanentes con **sueldo mensual** (encargado, tractorista) o **por jornal** (regador), con CUIL, puesto, antigüedad y documentos adjuntos.
- **Anticipos**: adelantos a cuenta que salen de la caja y se descuentan en la próxima liquidación.
- **Liquidaciones**: juntan los trabajos pendientes del período, el sueldo, premios y descuentos, restan los anticipos y dan el **neto a pagar**. Se pagan en el momento o quedan en la Agenda. Cada una tiene su **recibo imprimible** para firmar y se puede mandar por WhatsApp.
- **Cosecha a destajo**: al registrar una cosecha manual, la cuadrilla que cobra por bolsa o big bag queda con su trabajo a pagar (bolsas × precio).
- **Imputación al lote**: los trabajos van al lote donde se hicieron; el sueldo de una liquidación se puede imputar a un lote, prorratear por hectárea entre los lotes de una campaña o dejar como gasto general.
- Avisos de **sueldos sin liquidar**, liquidaciones sin pagar y anticipos viejos sin descontar.
- El recibo de la liquidación es un comprobante interno: **no reemplaza el recibo de sueldo legal**.

### Comercial: compras a productores, consignación, exportación y cuenta corriente
- **Compras a productores**: cómo se compra (a granel o embolsada en el campo, o puesta en galpón), condiciones de pago (anticipo y saldo, a 30 días, cheque o e-cheq) y **origen** (RENSPA y establecimiento o lote) para la trazabilidad.
- **Anticipos a productores**: un pago "a cuenta" antes de la compra. Al cargar la compra se imputan solos (si sobra, el resto sigue a cuenta) o se imputan después desde la cuenta corriente.
- **Tipos de venta**: contado (se cobra todo en el momento), cuenta corriente, **consignación** y **exportación en dólares** con destino. El tipo se propone según el cliente (mercado concentrador → consignación; comprador del exterior → exportación; verdulería → contado).
- **Consignación**: la venta sale con un precio estimado y no vence. Cuando el consignatario vende, se carga su **liquidación**: kilos vendidos (la merma queda registrada), precio obtenido, comisión y gastos. Desde ahí la venta vale el neto y queda para cobrar. Avisa si una consignación lleva más de 15 días sin liquidar.
- **Cuenta corriente** por cliente y por proveedor: debe, haber y saldo en pesos (las operaciones en dólares al tipo de cambio de cada una), con el medio de cobro o pago, cheques y e-cheq con su vencimiento y estado. Cobros y pagos **a cuenta** con su botón para imputar. El estado de cuenta imprimible usa los mismos números.
- Tipos de cliente: mercado concentrador, mayorista, supermercado, verdulería, exportador, comprador del exterior e industria.

### Galpón de empaque y trazabilidad
- Aparece en **Producción → Empaque** si el negocio tiene el rol *Empacador* (Configuración → General).
- **Partida de empaque** (E-0001, E-0002…): cuándo entró, cuántos kilos y de dónde vino. Puede venir de un **lote propio**, con su RENSPA, campaña y fechas de cosecha, de una **compra a un productor**, con el RENSPA y el lugar cargados en la compra, o de **otro productor**, cargado a mano.
- **Clasificación**: cada renglón lleva calibre (1 a 5 o mixta), calidad (primera o segunda), destino (mercado interno o exportación) y envase (bolsa de 20 o 25 kg, big bag o a granel). Se carga también el **descarte**. La **merma** (tierra, catáfilas, deshidratación) y el **rendimiento** (% aprovechable) se calculan solos.
- **Stock**: lo empacado pasa al galpón; el descarte y la merma se descuentan de donde salió la mercadería. Al editar o borrar una partida, el stock se recalcula. No deja empacar más de lo que hay, ni borrar o achicar renglones que ya se vendieron.
- **Trazabilidad**: al cargar una venta desde el galpón se proponen las partidas más viejas del mismo destino, y se pueden elegir a mano. La venta muestra de qué partidas, calibres, productores y RENSPA salió, y la partida muestra a quién se vendió.
- **Documentos**: ficha de trazabilidad de la carga y ficha de la partida, para imprimir o mandar por WhatsApp. El remito detalla calibre, envase, partida y RENSPA de cada renglón.
- La pantalla muestra rendimiento, descarte y merma del período, calibres, rendimiento por origen y lo empacado que falta vender. La historia del lote incluye sus partidas. Avisa si una partida lleva más de 20 días con mercadería sin vender.

### Logística: cargas, fletes y papeles
- **Gestión → Logística**: cada carga o viaje (CG-0001…) con fecha, de dónde sale y adónde va, las ventas que viajan (o kilos sueltos para un traslado), bultos, transportista, chofer con DNI y patentes del camión y del acoplado. Las patentes se validan (AB 123 CD o ABC 123).
- **Flete** en pesos o dólares, con quién lo paga (nosotros, el cliente o el productor). Si ya está en los gastos de la venta se marca para no contarlo dos veces. Lo que debemos al transportista se paga desde la carga y queda en Fletes a pagar.
- **Papeles**: remito y DTV-e siempre; certificado de origen y fitosanitario si es exportación. Cada uno lleva número, fecha y archivo adjunto (PDF o foto). Se cargan a mano: no hay conexión con SENASA.
- **Antes de despachar** avisa qué papel falta y pide confirmar. Sin chofer o patente no deja despachar. Al marcar la carga como entregada, las ventas pendientes pasan a entregadas.
- La venta muestra en qué camión va (o el botón para armar la carga). El remito sale con el transportista, el chofer y las patentes. La **hoja de ruta** junta transporte, papeles, ventas y la trazabilidad de las partidas de empaque.
- Avisos en el Dashboard: carga que salió sin papeles, carga de hoy o de mañana con papeles faltantes, cargas atrasadas y fletes a pagar.

### Ganadería
- Aparece en **Producción → Ganadería** si el negocio tiene el rol *Ganadero* (Configuración → General).
- **Rodeo** por campo y categoría (vacas, vaquillonas, terneros, terneras, novillitos, novillos, toros, vacas de descarte). Las existencias se calculan con los movimientos: no se cargan a mano.
- **Movimientos** (H-0001…): existencia inicial, nacimiento, compra, venta, muerte (con causa), traslado entre campos y cambio de categoría (destete, recría). No deja dar de baja más cabezas que las que hay a esa fecha, ni borrar o editar un movimiento si después faltarían animales.
- **Compras y ventas** con cabezas, kilos (peso promedio o total), precio por kilo en pesos o dólares, comisión del consignatario o rematador, canal (remate feria, consignataria, directo a frigorífico o particular) y DT-e cargado a mano. Lo cobrado o pagado en el momento queda en Finanzas; el saldo se cobra o se paga después desde la pantalla.
- La pantalla muestra cabezas, nacimientos, mortandad y lo vendido en 12 meses, la composición del rodeo, la evolución mes a mes y lo que falta cobrar o pagar. El Dashboard avisa si una venta o compra de hacienda está vencida.

### Precios de mercado
- **Gestión → Precios**: se carga a mano el precio de un día por mercado (Mercado Central, Bahía Blanca, precio en zona, exportación FOB u otro que se escriba), producto, calibre y unidad (bolsa de 20 o 25 kg, kg, big bag o tonelada), con mínimo y máximo si se publican, en pesos o dólares. Propone los calibres y muestra el precio anterior de cada uno; avisa si un precio es más del doble o menos de la mitad del anterior (suele ser un cero de más).
- **Histórico** por calibre o comparando mercados, en la unidad y moneda que se elija, con el último precio, la variación contra hace 30 días y contra el promedio del año.
- **Estacionalidad mensual** para decidir cuándo vender: cuánto vale cada mes contra el promedio, en dólares para sacar la inflación (con dos años o más de precios usa la media móvil de 12 meses). Muestra los meses más caros y más baratos y cuánto suele pagar guardar de uno a otro.
- **Ventas contra la referencia**: cada venta se compara con el precio del mismo día (o el último de la semana anterior) del calibre vendido si se sabe por la partida de empaque. Las ventas en zona se comparan con el precio en zona, las consignaciones con el Mercado Central y las exportaciones con el FOB (se puede cambiar en *Referencias*). Se ve en la venta, al cargarla y en el resumen de los últimos 90 días.
- El Dashboard avisa si hace más de 10 días que no se cargan precios y si el precio en zona está 15 % o más arriba del promedio del año con mercadería en stock.

### Finanzas y análisis
- **Gestión → Análisis → Costos y márgenes**: costo por hectárea, por kilo y por bolsa (o la unidad que se elija) de cada lote, cultivo o campo, en pesos o en dólares, y el margen bruto. Se arma con cuatro partes:
  - **Directos**: gastos imputados al lote, insumos usados (a costo promedio), labores contratadas, cuadrillas y sueldos de la campaña.
  - **Arrendamiento**: lo pactado en cada contrato tomado, repartido por hectárea entre los lotes sembrados en esa tierra. Si es en especie o a porcentaje se valúa al precio esperado.
  - **Canon de riego**: las cuotas que vencen en la campaña, repartidas entre los lotes del campo.
  - **Indirectos**: gastos de producción sin lote y la parte de la administración que se elija (50 % de entrada), por hectárea.
- El ingreso usa lo vendido de esa cosecha (neto de comisiones y fletes); si todavía no se vendió, el promedio del mercado de los últimos 12 meses. Los lotes sin cosechar van con el rinde esperado (marcados con *). Al final, una comparación campaña contra campaña en pesos y en dólares.
- **Punto de equilibrio**: para un cultivo o un lote, el rinde necesario a un precio dado y el precio necesario a un rinde dado, con gastos de venta por kilo, y una grilla de margen por hectárea con precios y rindes ±15 %.
- **Simulador**: "si vendo X bolsas a $ Y" (bruto, comisión, flete, neto, costo de producción y margen, contra la referencia del día) y "si guardo y vendo más adelante" (precio esperado de cada uno de los próximos 11 meses según la estacionalidad en dólares, menos merma, costo de guardado y lo que rendiría la plata; dice qué mes conviene o si no conviene guardar).
- **Flujo de caja**: 3, 6 o 12 meses con lo que ya está cargado: saldos de ventas, compras y hacienda, cheques en cartera y emitidos por fecha de vencimiento, canon, cuotas de arrendamiento, sueldos (el 5 del mes siguiente), jornales, fletes y, si se quiere, los gastos generales promedio. Lo vencido se cuenta hoy. Avisa en qué mes la caja quedaría en rojo.
- **Establecimiento**: ingresos, egresos y resultado de caja de cada actividad (producción propia, reventa, ganadería, cuadrillas, administración) en pesos o dólares.

### Inicio por rol y exportación
- **Inicio**: con más de un rol de negocio activo aparece *Ver como* (General, Propietario, Producción, Acopio, Empaque, Ventas y exportación, Ganadería). Cada vista muestra sus bloques y sus avisos; la elección queda recordada en ese navegador. Con un solo rol activo se usa directamente esa vista.
- Bloques: dinero disponible y avisos (vencimientos, papeles de las cargas, stock bajo de insumos, canon, arrendamientos, sueldos, precios), saldos a cobrar y a pagar, **stock por ubicación** en kilos y bolsas, **ventas y compras del mes** contra el mes pasado, **cheques de los próximos 30 días** (a cobrar y a pagar), **campaña en curso con costo a la fecha y margen esperado**, hacienda, clima y gastos.
- **Excel y PDF** (*Reportes → Excel y PDF*, y en cada pantalla): resultado por campaña (lotes, cultivos y rubros), cuenta corriente de un cliente o proveedor (movimientos y pendientes), stock (por ubicación, por producto, insumos y hacienda), ventas (por fechas y cliente, o la lista filtrada de *Ventas*) y trazabilidad de una carga (camión, papeles, ventas y de qué partida, lote o productor salió cada kilo).
- El Excel es un `.xlsx` real (se abre en Excel, LibreOffice y Google Sheets) con una hoja por tabla, encabezado fijo, fechas y números con formato y fila de totales; se arma en el navegador, sin librerías externas. El PDF sale del diálogo de impresión con las columnas principales.

### Tests
```bash
npm test
```
Prueban unidades, monedas, migraciones, arrendamientos (fijo, especie, porcentaje), canon de riego, rotación, insumos (stock y costo promedio), labores, traslados, trabajos a destajo, anticipos, liquidaciones e imputación de sueldos, consignaciones, pagos y cobros a cuenta, cuenta corriente, partidas de empaque (rendimiento, merma, stock y trazabilidad hasta la venta), cargas (papeles obligatorios, despacho, entrega y fletes), hacienda (existencias por campo y categoría, bajas sin stock, comisiones y saldos), precios de mercado (carga, conversión de unidades y monedas, estacionalidad en dólares y ventas contra la referencia), costos por hectárea y por kilo (directos, arrendamiento, canon e indirectos), márgenes en pesos y dólares, punto de equilibrio, simuladores de venta y de guardado, flujo de caja proyectado, planillas de Excel (formato del archivo, fechas, totales) y exportaciones (resultado por campaña, cuenta corriente, stock, ventas y trazabilidad de una carga), permisos por rol, sincronización (qué cambió, cómo se juntan los cambios de dos dispositivos sin perder lo que se tocó mientras tanto, registro de actividad) y el servidor de sincronización (contraseñas, sesiones, permisos de cada rol, bajas de usuarios, versión de los datos), la vista simple (números en palabras, frases del resumen y el mensaje de WhatsApp) y los cálculos de stock, saldos, costos por lote, períodos de reportes y lectura de planillas. La publicación en GitHub Pages corre los tests antes de publicar.

### Notas técnicas
- Los archivos (fotos, PDF, logo) se guardan en **IndexedDB** del navegador, comprimidos. No se incluyen en la copia JSON de *Configuración general*.
- El mapa usa imágenes de **Esri World Imagery** y el clima **Open-Meteo**: requieren conexión a internet. Sin conexión, el mapa muestra sólo los contornos y el clima un aviso.
- Los datos guardados de versiones anteriores se completan automáticamente (migraciones versionadas y reversibles en `src/data/migrations.ts`), sin borrar los cambios del usuario.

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

`data/arca/` y `.env` están en `.gitignore`: no se suben al repositorio. Por seguridad, sin la sincronización activada la facturación sólo responde a pedidos desde la misma computadora donde corre el servidor (`ARCA_ALLOW_REMOTE=1` lo habilita en la red; un pedido que llega por un proxy HTTPS no cuenta como local). Con la sincronización activada pide la sesión de un usuario que pueda facturar (administrador o administrativo).

> La simulación y la firma de los pedidos se verificaron localmente. La conexión real con los servidores de ARCA (homologación/producción) hay que probarla con tu certificado: desde el entorno donde se armó esta preview no se puede llegar a ARCA.

## Documentos

Remito (desde una venta), recibo (desde un cobro, con el importe en letras) y estado de cuenta de clientes y proveedores (desde el perfil). Todos se imprimen o guardan como PDF y se pueden mandar por WhatsApp.

## Más funciones

- **Estilo oscuro premium:** fondo casi negro, acento verde lima y títulos en Space Grotesk. Colores en `src/index.css` (bloque `:root[data-theme='dark']`) y, para gráficos, en `src/lib/palette.ts`. Las facturas, reportes y documentos impresos salen siempre en blanco.
- **Visualizaciones:** mapa del dinero (de dónde viene y a dónde va), calendario de ventas tipo mapa de calor y números animados.
- **Historia del lote:** tocá un lote en *Campos y lotes* para ver todo lo que pasó (siembra, gastos, jornales, fotos, cosechas), el rinde real vs. esperado y en qué se gastó.
- **Presupuesto de campaña:** en *Campañas*, presupuesto por rubro vs. gastado, con proyección al cierre según el avance del calendario.
- **Simulador de precio:** en *Stock*, "¿qué pasa si…?" con precio de venta, merma y gastos: muestra cuánto deja el stock de hoy y el precio de equilibrio. No guarda nada.
- **Celular:** barra inferior con botón central para registrar, deslizar ventas y compras para cobrar, pagar o facturar, y **app instalable** (desde el navegador: *Agregar a pantalla de inicio*) que **abre sin señal** con los datos guardados en el teléfono. La facturación con ARCA necesita conexión.
- **Empresa nueva:** al *Empezar en blanco*, un asistente de 4 pasos configura empresa, cuentas y productos.
- **Importar planillas:** *Configuración general → Importar desde una planilla*: clientes, proveedores o movimientos desde CSV (Excel, Google Sheets o el homebanking). Detecta columnas, muestra errores y duplicados antes de importar y se puede deshacer. Hay plantillas para descargar.

## Coherencia de los datos

- **Stock** = cosechas + compras − ventas ± ajustes (se calcula, no se carga a mano). Ejemplo incluido en la demo: compra de 10.000 kg de cebolla blanca → venta de 4.000 kg → stock 6.000 kg.
- **Saldos de clientes y proveedores** = total de la operación − cobros/pagos vinculados (movimientos financieros).
- **Saldos de cuentas** = saldo inicial + ingresos − egresos.
- **Costos de producción** = gastos imputados a cada lote + jornales de cuadrilla devengados.

## Próximos pasos hacia producción

1. Sincronizar fotos y adjuntos (hoy quedan en el dispositivo donde se cargaron).
2. Facturar desde la versión de GitHub Pages usando el servidor de la sincronización (hoy la facturación se usa abriendo la app desde el propio servidor).
3. Probar la facturación con el certificado de homologación de ARCA antes de pasar a producción.
