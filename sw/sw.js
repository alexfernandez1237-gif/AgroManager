/*
 * Service worker de AgroManager: permite instalar la app y abrirla sin señal.
 * - Al instalarse guarda la app completa (lista generada en el build: /precache.json).
 * - Pantallas: primero intenta la red; sin señal usa la copia guardada.
 * - Archivos de la app (/assets): se sirven desde la copia (tienen hash en el nombre).
 * - Fuentes: se guardan la primera vez que se usan.
 * - La API (/api, p. ej. ARCA) nunca se guarda: necesita conexión.
 * Los datos de la app viven en el navegador (localStorage/IndexedDB), así que también están sin señal.
 */
// El build reemplaza __BUILD__ por una huella de los archivos: cada publicación es un service worker nuevo,
// así el navegador se entera de que hay una versión nueva y borra la copia vieja.
const VERSION = 'agromanager-__BUILD__'
// Carpeta donde está publicada la app ("/" en la computadora, "/AgroManager/" en GitHub Pages).
const BASE = new URL(self.registration.scope).pathname
const APP = `${VERSION}-app`
const RUNTIME = `${VERSION}-runtime`

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(APP)
    let files = ['', 'manifest.webmanifest', 'favicon.svg', 'icon-192.png'].map((f) => BASE + f)
    try {
      const r = await fetch(BASE + 'precache.json', { cache: 'no-store' })
      if (r.ok) files = [...new Set([...files, ...(await r.json()).map((f) => BASE + f)])]
    } catch { /* sin lista: se guarda lo básico */ }
    await cache.addAll(files)
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (!k.startsWith(VERSION)) await caches.delete(k)
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin === self.location.origin && url.pathname.startsWith(BASE + 'api')) return

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        // 'no-cache': con señal siempre se revisa que la página sea la última publicada (no la guardada por el navegador).
        const res = await fetch(req, { cache: 'no-cache' })
        const cache = await caches.open(APP)
        if (res.ok) cache.put(BASE, res.clone())
        return res
      } catch {
        return (await caches.match(BASE)) || Response.error()
      }
    })())
    return
  }

  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const hit = await caches.match(req)
      if (hit) return hit
      const res = await fetch(req)
      if (res.ok && url.pathname.startsWith(BASE + 'assets/')) (await caches.open(APP)).put(req, res.clone())
      return res
    })())
    return
  }

  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith((async () => {
      const cache = await caches.open(RUNTIME)
      const hit = await cache.match(req)
      const net = fetch(req).then((res) => { if (res.ok || res.type === 'opaque') cache.put(req, res.clone()); return res }).catch(() => hit)
      return hit || net
    })())
  }
})
