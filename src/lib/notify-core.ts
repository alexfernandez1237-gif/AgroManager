/**
 * Parte liviana de las notificaciones: categorías, preferencias y qué mostrar hoy.
 * No depende de los cálculos de avisos, así se puede cargar con la app sin sumar peso.
 */
import { addDays } from './format'

export type NotifyGroup = 'cobros' | 'pagos' | 'cheques' | 'stock' | 'campo' | 'clima' | 'personal' | 'logistica' | 'precios'

export const GROUPS: { key: NotifyGroup; label: string; hint: string }[] = [
  { key: 'cobros', label: 'Cobros', hint: 'Clientes con saldo vencido o que vence' },
  { key: 'pagos', label: 'Pagos', hint: 'Proveedores y compras por vencer' },
  { key: 'cheques', label: 'Cheques', hint: 'Para depositar, plazo por vencer, débitos, fondos y rechazados' },
  { key: 'stock', label: 'Stock', hint: 'Productos e insumos bajo el mínimo' },
  { key: 'campo', label: 'Campo', hint: 'Labores, riego, arrendamientos y hacienda' },
  { key: 'clima', label: 'Clima', hint: 'Heladas, lluvia fuerte, viento y calor' },
  { key: 'personal', label: 'Personal', hint: 'Jornales y liquidaciones sin pagar' },
  { key: 'logistica', label: 'Logística', hint: 'Cargas y papeles pendientes' },
  { key: 'precios', label: 'Precios', hint: 'Precio del día y referencias' },
]

export interface NotifyPrefs { enabled: boolean; groups: Record<NotifyGroup, boolean> }

export const DEFAULT_PREFS: NotifyPrefs = { enabled: false, groups: Object.fromEntries(GROUPS.map((g) => [g.key, g.key !== 'precios'])) as Record<NotifyGroup, boolean> }

/** Una notificación con la fecha (AAAA-MM-DD) desde la que corresponde mostrarla. */
export interface Scheduled { id: string; on: string; title: string; body: string; url: string; group: NotifyGroup; urgent: boolean }

// ───────────────────────── Preferencias y envío ─────────────────────────

export interface NotifyState { prefs: NotifyPrefs; schedule: Scheduled[]; sent: Record<string, string>; base: string }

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
