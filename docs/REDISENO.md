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
