# Plan: sistema integral para cebolla y producción bajo riego (Valle Bonaerense del Río Colorado)

Estado de cada fase. Cada fase sube la versión de los datos con una migración reversible (`src/data/migrations.ts`),
suma tests (`npm test`) y se prueba en el navegador antes de publicar.

| Fase | Contenido | Versión de datos | Estado |
|---|---|---|---|
| 0 | Migraciones + copias, IndexedDB, unidades, monedas, roles del negocio, tests | 4 | ✅ |
| 1 | Unidades y monedas en compras/ventas/movimientos, cuentas en USD, cheques y e-cheq, reportes ARS/USD, adjuntos en todo | 5 | ✅ |
| 2 | Establecimientos (RENSPA), lote físico vs. siembra por campaña, tenencia, arrendamientos, riego (canon, turnos) | 6 | ✅ |
| 3 | Siembra completa, labores, insumos con stock, cosecha manual/mecánica, stock en campo | 7 | ✅ |
| 4 | Mano de obra: empleados, pago por jornal/bolsa/big bag/mensual, anticipos, liquidaciones | 8 | ✅ |
| 5 | Comercial: compras a productores, ventas contado/cta. cte./consignación/exportación | 9 | ✅ |
| 6 | Galpón de empaque y trazabilidad | 10 | ✅ |
| 7 | Logística y documentación (remito, DTV-e, certificados) | 11 | ✅ |
| 8 | Ganadería básica | 12 | ✅ |
| 9 | Precios de mercado y estacionalidad | 13 | ✅ |
| 10 | Costos completos, márgenes ARS/USD, punto de equilibrio, simulador, flujo proyectado | 14 | ✅ |
| 11 | Dashboard por rol y exportación | — | ✅ |
| 12 | Multiusuario con permisos y sincronización | 15 | ✅ |
| — | Vista simple para el dueño: resumen en frases, semáforo y números redondeados (inicio de *Solo lectura*) | — | ✅ |

Pendiente después de la fase 12: sincronizar fotos y adjuntos (hoy quedan en cada dispositivo) y facturar desde la versión
de GitHub Pages a través del servidor de la sincronización (la facturación ya usa su inicio de sesión cuando está activada).
