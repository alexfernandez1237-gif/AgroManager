# Rediseño visual (estilo "Cristal" claro)

Dirección elegida por el usuario: la opción E de `docs/propuesta-e-cristal.html`, en claro y **sin luces difusas de fondo**.

- Tipografía: Sora (instalada con la app, `@fontsource-variable/sora`).
- Colores: fondo lavanda grisáceo `#eff0f7`, paneles blancos, violeta `#7c5cff` como acento, turquesa `#00bfb0` secundario.
  Modo oscuro azul noche `#0b0c1e`. Tema elegible por dispositivo (menú del usuario → Apariencia).
- Menú: barra flotante centrada arriba (computadora) y barra flotante abajo + hoja de menú (celular).
- Formas: tarjetas `rounded-3xl`, botones y pestañas en píldora, etiquetas en minúscula (sin MAYÚSCULAS espaciadas).

## Hecho
- [x] Tokens de color claro/oscuro, tema elegible, Sora sin depender de Google Fonts
- [x] Logo y favicon nuevos
- [x] Barra flotante arriba, menú del celular, barra inferior flotante
- [x] Botones, campos, pestañas, tarjetas, modales y menús desplegables
- [x] Paleta de gráficos con variables CSS (funciona en claro y oscuro)
- [x] Inicio: cifra grande centrada, píldoras de resumen, "Para resolver hoy" y "Cómo se movió la plata"

- [x] Revisión de todas las pantallas en claro, oscuro y celular (hojas de contacto)
- [x] Vista simple del dueño con el estilo nuevo
- [x] Íconos PNG de la app con el logo nuevo
- [x] Encabezados de página más grandes, sin etiqueta arriba; acciones en una fila deslizable en el celular
- [x] Avatares con iniciales según el tema
- [x] `cn()` con tailwind-merge (el className que se pasa pisa el del componente), con tests

## Rendimiento
- [x] Formularios y detalles con carga diferida (se descargan al abrirlos)
- [x] La demostración se descarga sólo cuando hay que generarla
- Archivo inicial: 652 KB → 372 KB

## Ideas para seguir
- [x] Navegación con teclado en los menús desplegables (flechas, foco al abrir)
- [x] Revisar contraste de textos tenues (faint) en ambos temas
- [x] Gráficos (recharts, 400 KB) en un archivo aparte: las pantallas aparecen con un esqueleto y el gráfico llega después
- [x] Revisar formularios largos en el celular (stepper compacto)
- [x] Recorrida de todas las pantallas en celular: montos que se adaptan al ancho de la tarjeta, barra del mapa, categorías, rotación en Tierras, reportes
- [x] Ortografía: plurales "ubicaciones" y "operaciones"
- [x] Tablas anchas en celular (Insumos, Riego): pasar a tarjetas

## Accesibilidad (auditoría con axe en las 27 pantallas)
- [x] Contraste AA en ambos temas: faint, positive, negative, info, avatares y botón primario en oscuro
- [x] Cada etiqueta de formulario se vincula sola con su campo; ayuda y error quedan asociados (aria-describedby, aria-invalid)
- [x] Orden de títulos: tarjetas con h2 debajo del h1 de la página
- [x] Filas de ventas/compras sin controles anidados (botón que cubre la fila)
- [x] `ButtonLink` en vez de botón dentro de enlace
- [x] Encabezados de tabla vacíos, selectores sin nombre, botón de perfil y buscador
- [x] Diálogos: nombre accesible, foco inicial adentro, Tab encerrado y foco devuelto al cerrar
- [x] Error boundary en pantallas y formularios: mensaje claro, recargar si hay versión nueva o falta conexión

## Notificaciones (dic 2026)
- [x] `src/lib/notify.ts`: avisos de todas las áreas en un lugar (`collectAlerts`), categorías y agenda con fecha (`buildSchedule`): lo urgente el mismo día, cobros/pagos/cheques emitidos el día anterior, cheques recibidos el día que se pueden depositar, clima el día anterior. Más de 3 juntas → un resumen ("2 cobros, 1 pago y 1 de campo").
- [x] Campanita en la barra (computadora y celular) con contador de avisos nuevos.
- [x] Configuración → Notificaciones: activar por dispositivo, elegir temas, probar y ver los próximos avisos.
- [x] Service worker: avisos con la app cerrada (Periodic Background Sync, Android con la app instalada), abrir la pantalla al tocar, y evento `push` listo para cuando haya servidor.
- [ ] Push desde servidor (llegan siempre, también en iPhone): requiere el mismo servidor que ARCA.

## Controles de carga y pruebas de punta a punta (dic 2026)
Probados en el navegador: venta, compra, pago, cobro con cheque, transferencia ARS→USD, cosecha, egreso, borrado de venta, empaque, labores, anticipos, liquidaciones y cargas.
- [x] Venta: confirma si el precio se aleja ±50 % de la referencia del mercado.
- [x] Compra: confirma si el costo por kg es 3× mayor o menor que el mercado o las últimas compras.
- [x] Cosecha: confirma si el rinde supera 2,5× el esperado; muestra t/ha mientras se carga; método según cultivo.
- [x] Egresos, pagos y compras al contado: confirman si dejan la cuenta en negativo (transferencias ya lo bloqueaban).
- [x] Pagos y cobros: proponen la operación más vieja con saldo. Egresos: actividad propuesta según la categoría.
- [x] Borrar venta/compra/movimiento borra sus cheques; no deja borrar con factura electrónica emitida o cheque ya movido.
- [x] Avisos (toasts) arriba y sin duplicados; plurales correctos en toda la app (`plural()`).
- [x] Labores: propone la dosis habitual del insumo (redondeada) y confirma si se aleja 3× o más.
- [x] Anticipos, liquidaciones, pagos rápidos, compras de insumos y de hacienda: aviso de cuenta en negativo. Sueldos mensuales se pagan por transferencia.
- [x] Cargas: el error lleva al paso a corregir; confirma si un camión supera 32 t.
- [x] Empaque: lotes ordenados por última cosecha; el stock baja exactamente la merma.
- [x] Buscador accesible (diálogo + combobox); popover siempre dentro de la pantalla; botones del encabezado en dos líneas en el celular.
- [x] Precio cargado en otra unidad (por kg con la bolsa elegida): precios de mercado, ventas y compras lo dicen explícitamente.
- [x] Compra con cantidad 10× mayor que la mayor reciente (o más de 1.000 t sin historial): confirma.
- [x] Registro repetido: misma venta (cliente, producto, kg, precio y día), compra (proveedor, producto, kg, ±1 día) o movimiento (tipo, cuenta, importe, día): confirma antes de cargar otro (`src/lib/duplicates.ts`).
- [x] Exportación a Excel y PDF también en clientes, proveedores y precios (con hoja de ventas contra la referencia). En el celular, un solo botón "Exportar".
- [x] Celular: importes que no entran se muestran compactos ("$ 51,9 M") en indicadores y KPI, sin cortarse.
- [x] Deshacer en todos los borrados (labores, empaque, cargas, liquidaciones, hacienda, contratos, precios, anticipos, riego, tipos de cambio, insumos, ajustes); el registro vuelve a su lugar (`restoreOrder`).
- [x] Cosechas y ajustes/traslados de stock se pueden eliminar si sus kilos siguen en el depósito; lotes y clientes/proveedores en uso no se eliminan (`partyUsage`).
- [x] Agenda: exporta vencimientos a cobrar y a pagar.
- [x] Buscador (Ctrl K): también cargas (número, patente con o sin espacios, chofer), cheques, partidas de empaque, facturas y lotes. Cheques desde el buscador, las alertas o una notificación abren ese cheque.
- [x] Sin señal: abren todas las pantallas (la caché del service worker ignora `Vary`); el clima muestra el último pronóstico guardado y su antigüedad.
- [x] Celular de 320 px auditado: ninguna página ni formulario se desborda ni deja botones cortados. Detalles con acciones en su fila, Total/Cobrado/Saldo legibles, ficha de cliente con acción principal arriba.
- [x] Venta anulada ya no figura "Vencido". Rinde de Cosecha y precio promedio del Inicio según el cultivo/línea principal (trigo en qq/ha), no siempre cebolla.
- [x] Un solo costo por lote en toda la app: Campañas, Campos, historia del lote y simulador de stock usan el de Análisis (directos + arrendamiento + canon + indirectos). Costo por kg de la campaña en curso con lo esperado de los lotes sin cosechar.
- [x] Depósito de cheque en dólares con su tipo de cambio; variaciones enormes como "×15"; Facturación publicada explica que ARCA no está conectada.
- [x] Agenda completa: además de ventas, compras y personal, las cuotas de arrendamiento, el canon de riego (por campo), la hacienda a cobrar o pagar y los fletes a nuestro cargo (`src/lib/dues.ts`). El botón lleva a la pantalla donde se registra.
- [x] La hacienda y los fletes con saldo cuentan en Clientes, Proveedores, la ficha (total, kilos, antigüedad, gráfico), la cuenta corriente y "Nos deben / Debemos" del Inicio y el resumen. Agenda, notificaciones y buscador abren directamente el cobro o pago (`?pagar=`, `?carga=`).
- [x] Importes negativos como "−$ 1.500" en toda la app.

## Usuario nuevo (empezar en blanco)
Probado como un productor que arranca de cero desde el celular: asistente → cuentas propias → cliente → primera venta.
- [x] "Empezar en blanco" (solo administradores) quita también personal, campañas, depósitos y usuarios de la demo; deja un "Galpón" y los saldos y stocks mínimos en cero (sin avisos falsos).
- [x] El asistente no propone la empresa de demostración, pide "Tu nombre" y en el celular deja cargar tipo y saldo de cada cuenta. Cerrar en el último paso guarda.
- [x] Ningún formulario depende de ids de la demo: cuentas, productos, depósitos y categorías se eligen con respaldo (`src/data/defaults.ts`).
- [x] Venta sin stock en ningún depósito: explica qué hacer y abre "Cargar existencia" encima de la venta.
- [x] El tipo de cliente o proveedor se propone según el nombre.
- [x] Gráficos de saldo en cero: eje sin negativos ni marcas repetidas.
