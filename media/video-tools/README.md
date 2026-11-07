# Video de presentación

`../agromanager-intro.mp4`: recorrido de ~2:20 por la app (1920×1080, voz en off, subtítulos y música de fondo sintetizada).
Usa los **datos de demostración**.

## Regenerarlo (por ejemplo, después de cambiar el guion o la app)

Requisitos: Node 22, Python 3 con `numpy`, `ffmpeg` y la voz SVOX Pico (`apt-get install libttspico-utils`).

```bash
npm run build && npm start          # app en http://localhost:3000
```

En otra terminal, desde una carpeta de trabajo (por ejemplo `/tmp/video`) con estos archivos copiados:

1. Editar `script.json` (texto de cada escena).
2. Generar la voz de cada escena (`vo_<id>.wav`) con `pico2wave -l es-ES` y agregar la duración (`dur`) de cada clip al `script.json`.
3. `node record.cjs <carpeta>`: graba la app con cursor y subtítulos.
4. `python3 assemble.py <carpeta> agromanager-intro.mp4`: une video, voz y música.

Para una voz más natural se puede reemplazar el paso 2 por cualquier servicio de texto a voz (ElevenLabs, Azure, Google): sólo hace falta un `vo_<id>.wav` por escena.
