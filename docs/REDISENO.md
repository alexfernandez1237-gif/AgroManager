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

## Falta
- [ ] Revisar cada pantalla (Finanzas, Ventas, Compras, Stock, Campo, Galpón, Reportes, Configuración) en claro, oscuro y celular
- [ ] Vista simple del dueño con el estilo nuevo
- [ ] Íconos PNG de la app (192/512/apple-touch) con el logo nuevo
- [ ] Encabezados de página (PageHeader) más grandes y aireados
- [ ] Mejoras de código: limpieza, rendimiento, tests
