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
    for (const k of await caches.keys()) if (!k.startsWith(VERSION) && k !== 'agromanager-notify') await caches.delete(k)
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
        return (await caches.match(BASE, { ignoreVary: true })) || Response.error()
      }
    })())
    return
  }

  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const hit = await caches.match(req, { ignoreVary: true })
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

// ───────────────────────── Notificaciones ─────────────────────────
// La app guarda en la caché "agromanager-notify" la agenda de avisos, las preferencias y lo ya avisado
// (ver src/lib/notify-device.ts). Acá se repite la misma lógica de src/lib/notify.ts (dueNow y toNotifications)
// porque el service worker no carga el código de la app.
const NOTIFY_CACHE = 'agromanager-notify'
const NOTIFY_KEY = BASE + '__notify.json'
const localDay = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) }

async function deliverScheduled() {
  const cache = await caches.open(NOTIFY_CACHE)
  const res = await cache.match(NOTIFY_KEY)
  if (!res) return
  const state = await res.json()
  if (!state.prefs || !state.prefs.enabled || Notification.permission !== 'granted') return
  const today = localDay()
  const groups = state.prefs.groups || {}
  const sent = state.sent || {}
  const list = (state.schedule || []).filter((s) => s.on <= today && !sent[s.id] && groups[s.group] !== false)
    .sort((a, b) => Number(b.urgent) - Number(a.urgent))
  if (!list.length) return
  const shown = list.length <= 3
    ? list.map((s) => ({ tag: s.id, title: s.title, body: s.body, url: s.url, urgent: s.urgent }))
    : [{ tag: 'resumen', title: `Tenés ${list.length} avisos nuevos`, body: summaryBody(list), url: '/', urgent: list.some((s) => s.urgent) }]
  for (const n of shown) await showNote(n)
  for (const s of list) sent[s.id] = today
  await cache.put(NOTIFY_KEY, new Response(JSON.stringify({ ...state, sent }), { headers: { 'content-type': 'application/json' } }))
}

const NOUN = { cobros: ['cobro', 'cobros'], pagos: ['pago', 'pagos'], cheques: ['cheque', 'cheques'] }
function summaryBody(list) {
  const count = new Map()
  for (const s of list) count.set(s.group, (count.get(s.group) || 0) + 1)
  const parts = [...count].sort((a, b) => b[1] - a[1]).map(([g, n]) => `${n} ${NOUN[g] ? NOUN[g][n === 1 ? 0 : 1] : 'de ' + ({ logistica: 'logística' }[g] || g)}`)
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}` : parts[0]
}

function showNote(n) {
  return self.registration.showNotification(n.title, {
    body: n.body, tag: n.tag, icon: BASE + 'icon-192.png', badge: BASE + 'icon-192.png',
    data: { url: n.url || '/' }, requireInteraction: !!n.urgent, vibrate: n.urgent ? [120, 60, 120] : undefined,
  })
}

// Android con la app instalada: el navegador despierta al service worker unas veces por día.
self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'agromanager-avisos') event.waitUntil(deliverScheduled())
})

// Para cuando haya servidor: un aviso enviado desde ahí ({ title, body, url }).
self.addEventListener('push', (event) => {
  let n = { title: 'AgroManager', body: '', url: '/' }
  try { n = { ...n, ...event.data.json() } } catch { if (event.data) n.body = event.data.text() }
  event.waitUntil(showNote({ tag: n.tag || 'push', ...n }))
})

// Al tocar una notificación: se abre (o se trae al frente) la app en la pantalla del aviso.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const path = String((event.notification.data && event.notification.data.url) || '/').replace(/^\//, '')
  const target = new URL(BASE + path, self.location.origin).href
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const w of wins) {
      if ('focus' in w) { await w.focus(); if ('navigate' in w) await w.navigate(target).catch(() => {}); return }
    }
    await self.clients.openWindow(target)
  })())
})
