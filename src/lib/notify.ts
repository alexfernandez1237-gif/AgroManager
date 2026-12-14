/**
 * Avisos y notificaciones.
 *
 * - `collectAlerts` junta los avisos de todas las áreas (los mismos que muestra el inicio).
 * - `buildSchedule` arma la agenda de notificaciones: lo urgente de hoy y lo que vence en los
 *   próximos días, cada uno con la fecha en que conviene avisar ("vence mañana", "se debita hoy").
 * - La agenda, las preferencias y lo ya avisado se guardan en la caché del navegador
 *   (`NOTIFY_URL`), que también lee el service worker: así puede avisar en segundo plano
 *   (Android con la app instalada) sin tener que cargar la app entera.
 */
import type { DB } from '@/data/types'
import { arsOf, buildIndex, pendingConsignment, computeAlerts, latestRate, upcomingDues, type Alert } from '@/data/selectors'
import { landAlerts } from './land'
import { fieldworkAlerts } from './fieldwork'
import { laborAlerts } from './labor'
import { commercialAlerts } from './commercial'
import { packAlerts } from './packing'
import { logisticsAlerts } from './logistics'
import { herdAlerts } from './herd'
import { priceAlerts } from './prices'
import type { WeatherAlert } from './weather'
import { addDays, diffDays, money } from './format'

export type AlertSource = 'base' | 'land' | 'field' | 'labor' | 'com' | 'pack' | 'log' | 'herd' | 'price'

export const ALERT_SOURCES: Record<AlertSource, (db: DB, today: string) => Alert[]> = {
  base: computeAlerts, land: landAlerts, field: fieldworkAlerts, labor: laborAlerts,
  com: commercialAlerts, pack: packAlerts, log: logisticsAlerts, herd: herdAlerts, price: priceAlerts,
}

const ORDER = { critical: 0, warning: 1, info: 2 }

export function sortAlerts(list: Alert[]) {
  return list.sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || (b.amount ?? 0) - (a.amount ?? 0))
}

/** Avisos de las áreas pedidas (todas por defecto), del más urgente al menos. */
export function collectAlerts(db: DB, today: string, sources: AlertSource[] = Object.keys(ALERT_SOURCES) as AlertSource[]): Alert[] {
  return sortAlerts(sources.flatMap((k) => ALERT_SOURCES[k](db, today)))
}

// ───────────────────────── Categorías ─────────────────────────

export type NotifyGroup = 'cobros' | 'pagos' | 'cheques' | 'stock' | 'campo' | 'clima' | 'personal' | 'logistica' | 'precios'

export const GROUPS: { key: NotifyGroup; label: string; hint: string }[] = [
  { key: 'cobros', label: 'Cobros', hint: 'Clientes con saldo vencido o que vence' },
  { key: 'pagos', label: 'Pagos', hint: 'Proveedores y compras por vencer' },
  { key: 'cheques', label: 'Cheques', hint: 'Para depositar, a debitar y rechazados' },
  { key: 'stock', label: 'Stock', hint: 'Productos e insumos bajo el mínimo' },
  { key: 'campo', label: 'Campo', hint: 'Labores, riego, arrendamientos y hacienda' },
  { key: 'clima', label: 'Clima', hint: 'Heladas, lluvia fuerte, viento y calor' },
  { key: 'personal', label: 'Personal', hint: 'Jornales y liquidaciones sin pagar' },
  { key: 'logistica', label: 'Logística', hint: 'Cargas y papeles pendientes' },
  { key: 'precios', label: 'Precios', hint: 'Precio del día y referencias' },
]

const KIND_GROUP: Record<string, NotifyGroup> = {
  cobro: 'cobros', client: 'cobros', sale: 'cobros', advance: 'cobros', consignacion: 'cobros',
  pago: 'pagos', supplier: 'pagos', purchase: 'pagos',
  cheque: 'cheques',
  stock: 'stock', merma: 'stock', descarte: 'stock', pack: 'stock',
  arrendamiento: 'campo', riego: 'campo', canon: 'campo', lease: 'campo', lot: 'campo', task: 'campo', herd: 'campo', traslado: 'campo', propio: 'campo', incompleto: 'campo',
  helada: 'clima', lluvia: 'clima', viento: 'clima', calor: 'clima',
  cuadrilla: 'personal', crew: 'personal', employee: 'personal', settlement: 'personal', jornal: 'personal', liquidacion: 'personal',
  logistica: 'logistica', load: 'logistica',
  precio: 'precios',
}

export const groupOf = (kind: string): NotifyGroup | undefined => KIND_GROUP[kind]

// ───────────────────────── Agenda ─────────────────────────

/** Una notificación con la fecha (AAAA-MM-DD) desde la que corresponde mostrarla. */
export interface Scheduled { id: string; on: string; title: string; body: string; url: string; group: NotifyGroup; urgent: boolean }

const fmtDay = (d: string, today: string) => {
  const n = diffDays(d, today)
  return n === 0 ? 'hoy' : n === 1 ? 'mañana' : `el ${d.slice(8)}/${d.slice(5, 7)}`
}

/**
 * Lo urgente de hoy (avisos críticos o de atención) más lo que vence en los próximos 14 días,
 * programado para el día anterior (o el mismo día, en cheques recibidos).
 */
export function buildSchedule(db: DB, today: string, alerts: Alert[], weather: WeatherAlert[] = []): Scheduled[] {
  const out: Scheduled[] = []
  for (const a of alerts) {
    const group = groupOf(a.kind)
    if (!group || a.severity === 'info') continue
    // La firma incluye el detalle: si un aviso cambia (más días de atraso no cuenta), se vuelve a avisar.
    // En cobros y pagos el título es solo el nombre: se aclara de qué se trata.
    const title = group === 'cobros' && a.kind === 'cobro' ? `Cobro vencido: ${a.title}` : group === 'pagos' && a.kind === 'pago' ? `Pago: ${a.title}` : a.title
    out.push({ id: `a:${a.id}:${a.severity}`, on: today, title, body: a.detail + (a.amount !== undefined ? ` · ${money(a.amount)}` : ''), url: a.to, group, urgent: a.severity === 'critical' })
  }
  const idx = buildIndex(db)
  const horizon = addDays(today, 14)
  const consigned = new Set(db.sales.filter(pendingConsignment).map((s) => s.id))
  for (const d of upcomingDues(db, idx, today)) {
    // Una consignación sin liquidar no tiene fecha de cobro cierta: no se avisa como vencimiento.
    if (d.overdue || d.dueDate < today || d.dueDate > horizon || consigned.has(d.refId)) continue
    if (d.kind === 'cobro') out.push({ id: `d:${d.id}:${d.dueDate}`, on: addDays(d.dueDate, -1), title: `Cobro de ${d.party}`, body: `${d.number} vence ${fmtDay(d.dueDate, addDays(d.dueDate, -1))} · ${money(d.balance)}`, url: `/clientes/${d.partyId}`, group: 'cobros', urgent: false })
    if (d.kind === 'pago') out.push({ id: `d:${d.id}:${d.dueDate}`, on: addDays(d.dueDate, -1), title: `Pago a ${d.party}`, body: `${d.number} vence ${fmtDay(d.dueDate, addDays(d.dueDate, -1))} · ${money(d.balance)}`, url: `/proveedores/${d.partyId}`, group: 'pagos', urgent: false })
  }
  const rate = latestRate(db, today)
  for (const c of db.cheques ?? []) {
    if (c.dueDate < today || c.dueDate > horizon) continue
    const amount = money(arsOf(c.amount, c.currency, rate))
    const what = c.kind === 'Echeq' ? 'e-cheq' : 'cheque'
    if (c.direction === 'recibido' && c.status === 'En cartera') out.push({ id: `c:${c.id}:${c.dueDate}`, on: c.dueDate, title: `Ya podés depositar el ${what} N° ${c.number}`, body: `${c.drawer} · ${amount}`, url: '/cheques', group: 'cheques', urgent: false })
    if (c.direction === 'emitido' && c.status === 'Emitido') out.push({ id: `c:${c.id}:${c.dueDate}`, on: addDays(c.dueDate, -1), title: `Mañana se debita el ${what} N° ${c.number}`, body: `Revisá que haya fondos · ${amount}`, url: '/cheques', group: 'cheques', urgent: true })
  }
  for (const w of weather) {
    if (w.date < today) continue
    out.push({ id: `w:${w.date}:${w.kind}`, on: addDays(w.date, -1) < today ? today : addDays(w.date, -1), title: `${w.text.split(' (')[0]} ${fmtDay(w.date, today)}`, body: w.text, url: '/', group: 'clima', urgent: w.kind === 'helada' })
  }
  // Un solo aviso por id (los avisos del día y la agenda pueden coincidir).
  return [...new Map(out.map((s) => [s.id, s])).values()]
}

// ───────────────────────── Preferencias y envío ─────────────────────────

export interface NotifyPrefs { enabled: boolean; groups: Record<NotifyGroup, boolean> }
export interface NotifyState { prefs: NotifyPrefs; schedule: Scheduled[]; sent: Record<string, string>; base: string }

export const DEFAULT_PREFS: NotifyPrefs = { enabled: false, groups: Object.fromEntries(GROUPS.map((g) => [g.key, g.key !== 'precios'])) as Record<NotifyGroup, boolean> }

/** Notificaciones que corresponde mostrar hoy y todavía no se mostraron. */
export function dueNow(state: Pick<NotifyState, 'prefs' | 'schedule' | 'sent'>, today: string): Scheduled[] {
  if (!state.prefs.enabled) return []
  return state.schedule.filter((s) => s.on <= today && !state.sent[s.id] && state.prefs.groups[s.group] !== false)
    .sort((a, b) => Number(b.urgent) - Number(a.urgent))
}

/** Lo ya avisado se olvida a los 60 días, para que la lista no crezca sin fin. */
export function pruneSent(sent: Record<string, string>, today: string) {
  const min = addDays(today, -60)
  return Object.fromEntries(Object.entries(sent).filter(([, d]) => d >= min))
}

/** Si hay muchas, se agrupan: más de 3 juntas se muestran como un resumen. */
export function toNotifications(list: Scheduled[]): { tag: string; title: string; body: string; url: string; urgent: boolean }[] {
  if (list.length <= 3) return list.map((s) => ({ tag: s.id, title: s.title, body: s.body, url: s.url, urgent: s.urgent }))
  return [{ tag: 'resumen', title: `Tenés ${list.length} avisos nuevos`, body: summaryBody(list), url: '/', urgent: list.some((s) => s.urgent) }]
}

const NOUN: Record<NotifyGroup, [string, string]> = {
  cobros: ['cobro', 'cobros'], pagos: ['pago', 'pagos'], cheques: ['cheque', 'cheques'], stock: ['de stock', 'de stock'], campo: ['de campo', 'de campo'],
  clima: ['de clima', 'de clima'], personal: ['de personal', 'de personal'], logistica: ['de logística', 'de logística'], precios: ['de precios', 'de precios'],
}

/** "4 cobros, 3 pagos y 2 de campo". */
export function summaryBody(list: Scheduled[]) {
  const count = new Map<NotifyGroup, number>()
  for (const s of list) count.set(s.group, (count.get(s.group) ?? 0) + 1)
  const parts = [...count].sort((a, b) => b[1] - a[1]).map(([g, n]) => `${n} ${NOUN[g][n === 1 ? 0 : 1]}`)
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} y ${parts.at(-1)}` : parts[0]
}
