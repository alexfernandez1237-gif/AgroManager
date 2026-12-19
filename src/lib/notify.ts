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
import { buildIndex, pendingConsignment, computeAlerts, type Alert } from '@/data/selectors'
import { allDues } from '@/lib/dues'
import { landAlerts } from './land'
import { fieldworkAlerts } from './fieldwork'
import { laborAlerts } from './labor'
import { commercialAlerts } from './commercial'
import { packAlerts } from './packing'
import { logisticsAlerts } from './logistics'
import { herdAlerts } from './herd'
import { priceAlerts } from './prices'
import { chequeEvents, chequeAlerts } from './cheques'
import type { WeatherAlert } from './weather'
import type { NotifyGroup, Scheduled } from './notify-core'
import { addDays, diffDays, money } from './format'

export type AlertSource = 'base' | 'cheq' | 'land' | 'field' | 'labor' | 'com' | 'pack' | 'log' | 'herd' | 'price'

export const ALERT_SOURCES: Record<AlertSource, (db: DB, today: string) => Alert[]> = {
  base: computeAlerts, cheq: chequeAlerts, land: landAlerts, field: fieldworkAlerts, labor: laborAlerts,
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

export * from './notify-core'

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
  for (const d of allDues(db, idx, today)) {
    // Una consignación sin liquidar no tiene fecha de cobro cierta: no se avisa como vencimiento.
    if (d.overdue || d.dueDate < today || d.dueDate > horizon || consigned.has(d.refId)) continue
    if (d.kind === 'cobro') out.push({ id: `d:${d.id}:${d.dueDate}`, on: addDays(d.dueDate, -1), title: `Cobro de ${d.party}`, body: `${d.number} vence ${fmtDay(d.dueDate, addDays(d.dueDate, -1))} · ${money(d.balance)}`, url: d.to ?? `/clientes/${d.partyId}`, group: 'cobros', urgent: false })
    if (d.kind === 'pago') out.push({ id: `d:${d.id}:${d.dueDate}`, on: addDays(d.dueDate, -1), title: `Pago a ${d.party}`, body: `${d.number} vence ${fmtDay(d.dueDate, addDays(d.dueDate, -1))} · ${money(d.balance)}`, url: d.to ?? `/proveedores/${d.partyId}`, group: 'pagos', urgent: false })
    // Canon de riego y cuotas de arrendamiento: también se avisan el día anterior (los jornales no tienen vencimiento).
    if (d.kind === 'canon' || d.kind === 'arrendamiento') out.push({ id: `d:${d.id}:${d.dueDate}`, on: addDays(d.dueDate, -1), title: `${d.kind === 'canon' ? 'Canon de riego' : 'Arrendamiento'}: ${d.party}`, body: `${d.number} vence ${fmtDay(d.dueDate, addDays(d.dueDate, -1))} · ${money(d.balance)}`, url: d.to ?? '/agenda', group: 'campo', urgent: false })
  }
  // Cheques: el día anterior a que se puedan depositar, al último día del plazo de 30 días y al débito de uno propio.
  // (El mismo día llegan por los avisos: "Depositar…", "Depositar ya…", "Fondos para…".)
  for (const e of chequeEvents(db, today)) {
    if (e.date <= today || e.date > horizon) continue
    const on = addDays(e.date, -1)
    const amount = money(e.amount)
    const url = `/cheques?id=${e.chequeId}`
    if (e.type === 'depositar') out.push({ id: `c:${e.id}:${e.date}`, on, title: `Mañana ya podés depositar el ${e.title.replace('Depositar ', '')}`, body: `${e.detail} · ${amount}`, url, group: 'cheques', urgent: false })
    if (e.type === 'plazo') out.push({ id: `c:${e.id}:${e.date}`, on, title: `Mañana es el último día para depositar el ${e.title.split(' el ').pop()}`, body: `${e.detail.split(' · ')[0]} · ${amount}`, url, group: 'cheques', urgent: true })
    if (e.type === 'debito') out.push({ id: `c:${e.id}:${e.date}`, on, title: `Mañana ${e.title.charAt(0).toLowerCase()}${e.title.slice(1)}`, body: `Revisá que haya fondos · ${amount}`, url, group: 'cheques', urgent: true })
  }
  for (const w of weather) {
    if (w.date < today) continue
    out.push({ id: `w:${w.date}:${w.kind}`, on: addDays(w.date, -1) < today ? today : addDays(w.date, -1), title: `${w.text.split(' (')[0]} ${fmtDay(w.date, today)}`, body: w.text, url: '/', group: 'clima', urgent: w.kind === 'helada' })
  }
  // Un solo aviso por id (los avisos del día y la agenda pueden coincidir).
  return [...new Map(out.map((s) => [s.id, s])).values()]
}
