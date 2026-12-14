/**
 * Notificaciones del sistema en este dispositivo (celular o computadora).
 * El estado vive en la caché del navegador para que el service worker lo pueda leer
 * cuando la app está cerrada (ver sw/sw.js, evento "periodicsync").
 */
import { DEFAULT_PREFS, dueNow, pruneSent, toNotifications, type NotifyPrefs, type NotifyState, type Scheduled } from './notify-core'
import { todayISO } from './format'

const BASE = import.meta.env.BASE_URL
const CACHE = 'agromanager-notify'
const URL_KEY = `${BASE}__notify.json`
export const PERIODIC_TAG = 'agromanager-avisos'

export type Support = { ok: boolean; permission: NotificationPermission | 'unsupported'; background: boolean; needsInstall: boolean }

const standalone = () => typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true)
const isIOS = () => typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent)

/** Qué puede hacer este navegador. En iPhone las notificaciones solo andan con la app agregada a la pantalla de inicio. */
export async function support(): Promise<Support> {
  const has = typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator
  if (!has) return { ok: false, permission: 'unsupported', background: false, needsInstall: isIOS() && !standalone() }
  let background = false
  try {
    const reg = await navigator.serviceWorker.getRegistration()
    background = !!reg && 'periodicSync' in reg
  } catch { /* sin service worker */ }
  return { ok: true, permission: Notification.permission, background, needsInstall: false }
}

async function cache() {
  if (typeof caches === 'undefined') return null
  try { return await caches.open(CACHE) } catch { return null }
}

export async function readState(): Promise<NotifyState> {
  const empty: NotifyState = { prefs: DEFAULT_PREFS, schedule: [], sent: {}, base: BASE }
  const c = await cache()
  if (!c) return empty
  try {
    const r = await c.match(URL_KEY)
    if (!r) return empty
    const s = (await r.json()) as Partial<NotifyState>
    return { ...empty, ...s, prefs: { ...DEFAULT_PREFS, ...s.prefs, groups: { ...DEFAULT_PREFS.groups, ...s.prefs?.groups } } }
  } catch { return empty }
}

async function writeState(s: NotifyState) {
  const c = await cache()
  if (!c) return
  await c.put(URL_KEY, new Response(JSON.stringify(s), { headers: { 'content-type': 'application/json' } }))
}

/** Guarda la agenda calculada por la app. */
export async function saveSchedule(schedule: Scheduled[]) {
  const s = await readState()
  await writeState({ ...s, schedule, base: BASE })
}

export async function savePrefs(prefs: NotifyPrefs) {
  const s = await readState()
  await writeState({ ...s, prefs })
  if (prefs.enabled) await registerBackground()
}

/** Pide permiso; devuelve si quedó concedido. */
export async function requestPermission(): Promise<boolean> {
  if (!('Notification' in window)) return false
  if (Notification.permission === 'granted') return true
  if (Notification.permission === 'denied') return false
  return (await Notification.requestPermission()) === 'granted'
}

/** En Android con la app instalada, el navegador despierta al service worker unas veces por día. */
export async function registerBackground() {
  try {
    const reg = await navigator.serviceWorker.ready
    const ps = (reg as ServiceWorkerRegistration & { periodicSync?: { register(tag: string, o: { minInterval: number }): Promise<void> } }).periodicSync
    if (!ps) return false
    const st = await (navigator.permissions?.query({ name: 'periodic-background-sync' as PermissionName }).catch(() => null))
    if (st && st.state !== 'granted') return false
    await ps.register(PERIODIC_TAG, { minInterval: 4 * 60 * 60 * 1000 })
    return true
  } catch { return false }
}

async function show(n: { tag: string; title: string; body: string; url: string; urgent?: boolean }) {
  const reg = await navigator.serviceWorker?.getRegistration()
  const opts: NotificationOptions & { renotify?: boolean; vibrate?: number[] } = {
    body: n.body, tag: n.tag, icon: `${BASE}icon-192.png`, badge: `${BASE}icon-192.png`,
    data: { url: n.url }, requireInteraction: !!n.urgent, vibrate: n.urgent ? [120, 60, 120] : undefined,
  }
  if (reg) await reg.showNotification(n.title, opts)
  else new Notification(n.title, opts)
}

/** Muestra lo que corresponde hoy y lo marca como avisado. Devuelve cuántas se mostraron. */
export async function deliver(today = todayISO()): Promise<number> {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return 0
  const s = await readState()
  const list = dueNow(s, today)
  if (!list.length) return 0
  for (const n of toNotifications(list)) await show(n).catch(() => {})
  const sent = pruneSent({ ...s.sent, ...Object.fromEntries(list.map((x) => [x.id, today])) }, today)
  await writeState({ ...s, sent })
  return list.length
}

export async function testNotification() {
  await show({ tag: 'prueba', title: 'Las notificaciones funcionan', body: 'Así te van a llegar los avisos de AgroManager.', url: '/' })
}
