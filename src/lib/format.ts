const ars = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 })
const ars2 = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const num = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const num1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 })

// Negativos con el signo menos tipográfico (−), como en el resto de la app, y no con un guion.
// Entre "$" y el número va un espacio que no se corta: "$ 2.398.750" nunca queda partido en dos renglones.
const NB = '\u00a0'
export const money = (n: number) => ars.format(Math.round(n || 0) || 0).replace(/\s/g, NB).replace(/^-/, '−')
export const money2 = (n: number) => ars2.format(n || 0).replace(/\s/g, NB).replace(/^-/, '−')
export const number = (n: number) => num.format(n || 0)
export const kg = (n: number) => `${num.format(Math.round(n || 0))}${NB}kg`
export const tons = (n: number) => `${num1.format((n || 0) / 1000)}${NB}t`
export const pct = (n: number, digits = 1) =>
  `${n > 0 ? '+' : ''}${n.toLocaleString('es-AR', { maximumFractionDigits: digits, minimumFractionDigits: 0 })}%`

/** Variación sin signo para mostrar con una flecha: "12%", o "×15" si se multiplicó por 10 o más (un "1382%" no se lee). */
export function deltaText(d: number) {
  if (d >= 900) { const x = (d + 100) / 100; return `×${x.toLocaleString('es-AR', { maximumFractionDigits: x < 20 ? 1 : 0 })}` }
  const a = Math.abs(d)
  return `${a.toLocaleString('es-AR', { maximumFractionDigits: a >= 100 ? 0 : 1 })}%`
}

/** Importe compacto para ejes: $ 12,5 M */
export function moneyShort(n: number) {
  const a = Math.abs(n)
  const sign = n < 0 ? '−' : ''
  // Espacios que no se cortan: "$ 9,7 M" nunca queda partido entre dos renglones.
  const S = '\u00a0'
  if (a >= 1e9) return `${sign}$${S}${num1.format(a / 1e9)}${S}mil${S}M`
  if (a >= 1e8) return `${sign}$${S}${num.format(a / 1e6)}${S}M`
  if (a >= 1e6) return `${sign}$${S}${num1.format(a / 1e6)}${S}M`
  if (a >= 1e3) return `${sign}$${S}${num.format(a / 1e3)}${S}k`
  return `${sign}$${S}${num.format(a)}`
}

/** Versión compacta de un importe en pesos ya formateado ("$ 51.939.200" → "$ 51,9 M"); undefined si no es un importe o ya es corto. */
export function shortenMoney(text: string): string | undefined {
  const m = /^([-−]?)(US)?\$\s?([-−]?)([\d.]+)(?:,\d+)?$/.exec(text.trim())
  if (!m) return
  const n = Number(m[4].replace(/\./g, '')) * (m[1] || m[3] ? -1 : 1)
  if (!isFinite(n) || Math.abs(n) < 10_000) return
  // Dólares: el mismo formato compacto con su prefijo ("US$ 1,2 M").
  return m[2] ? moneyShort(n).replace('$', 'US$') : moneyShort(n)
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const MONTHS_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

export function parseDate(s: string) {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}
export function toISO(d: Date) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}
export const todayISO = () => toISO(new Date())
export function addDays(iso: string, days: number) {
  const d = parseDate(iso)
  d.setDate(d.getDate() + days)
  return toISO(d)
}
/** Suma meses sin desbordar: 31/01 + 1 mes = 28/02 (o 29/02), no 3/03. */
export function addMonths(iso: string, months: number) {
  const [y, m, d] = iso.split('-').map(Number)
  const target = new Date(y, (m || 1) - 1 + months, 1)
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(d || 1, last))
  return toISO(target)
}
export function diffDays(a: string, b: string) {
  return Math.round((parseDate(a).getTime() - parseDate(b).getTime()) / 86400000)
}
export function date(iso: string) {
  if (!iso) return '—'
  const d = parseDate(iso)
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
}
export function dateShort(iso: string) {
  const d = parseDate(iso)
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`
}
export function monthLabel(key: string, long = false) {
  const [y, m] = key.split('-').map(Number)
  return long ? `${MONTHS_LONG[m - 1]} ${y}` : `${MONTHS[m - 1]} ${String(y).slice(2)}`
}
export function longToday() {
  return new Date().toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

/** Etiqueta de día para líneas de tiempo: "Hoy", "Ayer" o "lunes 3 de noviembre". */
export function dayLabel(today: string) {
  return (iso: string) => {
    if (iso === today) return 'Hoy'
    if (iso === addDays(today, -1)) return 'Ayer'
    return parseDate(iso).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })
  }
}

/** "1 venta", "3 ventas", "1.250 bolsas". */
export const plural = (n: number, one: string, many: string) => `${n.toLocaleString('es-AR')} ${n === 1 ? one : many}`
