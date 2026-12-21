/**
 * Vista simple para el dueño: lo principal de la empresa en frases cortas y números redondeados
 * ("quedaron $ 3,2 millones a favor"), sin tablas ni términos contables.
 */
import type { DB } from '@/data/types'
import { buildIndex } from '@/data/selectors'
import { allDues, isCommitment } from '@/lib/dues'
import { lotStats } from '@/data/production'
import { groupResults, lotResults } from '@/lib/analysis'
import { herdTotals } from '@/lib/herd'
import { diffDays, parseDate, plural } from '@/lib/format'
import { buildReport, pctDelta, type ReportKind } from '@/lib/report'

// ───────────────────────── Números en palabras ─────────────────────────
const n1 = (x: number) => x.toLocaleString('es-AR', { maximumFractionDigits: 1 })

/** "$ 45,2 millones", "$ 850 mil", "US$ 12 mil". */
export function plainMoney(n: number, currency: 'ARS' | 'USD' = 'ARS'): string {
  const sign = n < 0 ? '−' : ''
  const a = Math.abs(n)
  const sym = currency === 'USD' ? 'US$' : '$'
  if (a >= 999_500) {
    const m = a / 1e6
    const s = m >= 100 ? Math.round(m).toLocaleString('es-AR') : n1(m)
    return `${sign}${sym} ${s} ${s === '1' ? 'millón' : 'millones'}`
  }
  if (a >= 1000) return `${sign}${sym} ${Math.round(a / 1000).toLocaleString('es-AR')} mil`
  return `${sign}${sym} ${Math.round(a).toLocaleString('es-AR')}`
}

/** "1,2 millones de kilos", "320 mil kilos", "950 kilos". */
export function plainKg(kg: number): string {
  const a = Math.abs(kg)
  if (a >= 999_500) { const s = n1(a / 1e6); return `${s} ${s === '1' ? 'millón' : 'millones'} de kilos` }
  if (a >= 1000) return `${Math.round(a / 1000).toLocaleString('es-AR')} mil kilos`
  return `${Math.round(a).toLocaleString('es-AR')} ${Math.round(a) === 1 ? 'kilo' : 'kilos'}`
}

/** "Ana, Pedro y Juan". */
export const listWords = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

/** "hoy", "mañana", "el jueves 17", "vencido hace 3 días". */
export function dayWords(iso: string, today: string): string {
  const d = diffDays(iso, today)
  if (d === 0) return 'hoy'
  if (d === 1) return 'mañana'
  if (d === -1) return 'ayer'
  const x = parseDate(iso)
  if (d > 1 && d < 7) return `el ${WEEKDAYS[x.getDay()]}`
  return `el ${WEEKDAYS[x.getDay()]} ${x.getDate()}`
}

/** Cómo nombrar el período en una frase. */
export function periodWords(kind: ReportKind, offset: number) {
  const W: Record<ReportKind, [string, string, string, string]> = {
    dia: ['hoy', 'ayer', 'ese día', 'el día anterior'],
    semana: ['esta semana', 'la semana pasada', 'esa semana', 'la semana anterior'],
    mes: ['este mes', 'el mes pasado', 'ese mes', 'el mes anterior'],
    anio: ['este año', 'el año pasado', 'ese año', 'el año anterior'],
  }
  const w = W[kind]
  const now = offset === 0 ? w[0] : offset === 1 ? w[1] : w[2]
  const prev = offset === 0 ? w[1] : w[3]
  return { now, prev }
}

// ───────────────────────── Resumen ─────────────────────────
export type Tone = 'good' | 'warn' | 'bad' | 'calm'
export interface Line { label: string; value: string; note?: string; tone?: Tone }

export function ownerSummary(db: DB, kind: ReportKind, offset: number, today: string) {
  const r = buildReport(db, kind, offset, today)
  const w = periodWords(kind, offset)
  const same = kind === 'dia' ? '' : r.range.partial ? ', en los mismos días' : ''
  const bolsaKg = db.settings.units?.bolsa25Kg || 25

  // ¿Cómo venimos? (plata que entró y salió)
  const net = r.income - r.expense
  const netPrev = r.incomePrev - r.expensePrev
  let light: { tone: Tone; title: string; text: string }
  if (!r.income && !r.expense) light = { tone: 'calm', title: 'Sin movimientos de plata', text: `${cap(w.now)} no entró ni salió plata.` }
  else if (net >= 0) light = { tone: 'good', title: 'Vamos bien', text: `${cap(w.now)} entró más plata de la que salió: quedaron ${plainMoney(net)} a favor.` }
  else if (-net <= Math.max(r.income, 1) * 0.15) light = { tone: 'warn', title: 'Bastante parejo', text: `${cap(w.now)} salió un poco más de lo que entró: ${plainMoney(-net)} de diferencia.` }
  else light = { tone: 'bad', title: 'Ojo con los gastos', text: `${cap(w.now)} salió más plata de la que entró: ${plainMoney(-net)} de diferencia.` }
  const lightPrev = r.incomePrev || r.expensePrev
    ? `${cap(w.prev)}${same}, ${netPrev >= 0 ? `quedaron ${plainMoney(netPrev)} a favor` : `salieron ${plainMoney(-netPrev)} más de lo que entró`}.`
    : undefined
  const topExpenses = r.expenses.slice(0, 3).map((e) => ({ label: e.name, value: plainMoney(e.value) }))

  // La plata que hay
  const ars = r.accounts.filter((a) => a.currency !== 'USD').reduce((t, a) => t + a.balance, 0)
  const usd = r.accounts.filter((a) => a.currency === 'USD').reduce((t, a) => t + a.balance, 0)
  const asOf = offset === 0 ? 'Hoy hay' : 'Al final de ese período había'
  const cashText = `${asOf} ${plainMoney(ars)} en pesos${usd ? ` y ${plainMoney(usd, 'USD')} en dólares` : ''}, entre caja, bancos y cheques.`
  const accounts: Line[] = r.accounts.filter((a) => Math.abs(a.balance) >= 1).map((a) => ({ label: a.name, value: plainMoney(a.balance, a.currency === 'USD' ? 'USD' : 'ARS'), tone: a.balance < 0 ? 'bad' : undefined }))

  // Ventas
  const d = pctDelta(r.sales.amount, r.sales.amountPrev)
  const salesText = r.sales.count
    ? `${cap(w.now)} se ${r.sales.count === 1 ? 'hizo 1 venta' : `hicieron ${plural(r.sales.count, 'venta', 'ventas')}`}: ${plainKg(r.sales.kg)} por ${plainMoney(r.sales.amount)}.`
    : `${cap(w.now)} no hubo ventas.`
  // "el mes pasado" → "lo del mes pasado"; "ayer" → "lo de ayer".
  const of = (x: string) => (x.startsWith('el ') ? `lo del ${x.slice(3)}` : `lo de ${x}`)
  const ratio = r.sales.amountPrev ? r.sales.amount / r.sales.amountPrev : 0
  const salesCompare = !r.sales.count || d === null ? undefined
    : ratio >= 3 ? `Es ${Math.round(ratio)} veces ${of(w.prev)}${same}.`
    : ratio >= 2 ? `Es más del doble de ${of(w.prev)}${same}.`
    : Math.abs(d) < 3 ? `Casi lo mismo que ${w.prev}${same}.`
    : `Es ${Math.round(Math.abs(d))} % ${d > 0 ? 'más' : 'menos'} que ${w.prev}${same}.`
  const bolsa = r.sales.avg * bolsaKg
  const salesPrice = r.sales.kg ? `En promedio, $\u00a0${(Math.round(bolsa / 10) * 10).toLocaleString('es-AR')} la bolsa de ${bolsaKg} kilos.` : undefined
  const topClients = r.sales.top.slice(0, 3).map((c) => ({ label: c.name, value: plainMoney(c.amount), note: plainKg(c.kg) }))

  // Lo que nos deben y lo que debemos (siempre a hoy)
  const idx = buildIndex(db)
  const dues = r.isCurrent ? allDues(db, idx, today) : []
  const debtors = group(dues.filter((x) => x.kind === 'cobro'))
  const creditors = group(dues.filter((x) => x.kind !== 'cobro' && !isCommitment(x)))
  const commitments = group(dues.filter((x) => x.kind !== 'cobro' && isCommitment(x)))
  // En un período pasado se cuenta cómo quedó al cierre, en pasado.
  const past = !r.isCurrent
  const owedText = r.receivables >= 1 ? `${past ? 'Al final de ese período nos debían' : 'Nos deben'} ${plainMoney(r.receivables)}.` : past ? 'Al final de ese período nadie nos debía plata.' : 'Nadie nos debe plata.'
  const overdueText = r.overdueIn && r.overdueIn >= 1 ? `De eso, ${plainMoney(r.overdueIn)} ya se tendría que haber cobrado.` : undefined
  const oweText = (r.payables >= 1 ? `Nosotros ${past ? 'debíamos' : 'debemos'} ${plainMoney(r.payables)}.` : past ? 'No le debíamos plata a nadie.' : 'No le debemos plata a nadie.') + (r.commitments >= 1 ? ` Aparte, ${past ? 'había' : 'hay'} ${plainMoney(r.commitments)} de canon de riego y arriendos para pagar.` : '')

  // Próximos días
  const soon = r.next7.map((x) => ({
    label: `${cap(dayWords(x.dueDate, today))}: ${x.kind === 'cobro' ? (x.number.includes('consignación a liquidar') ? `liquidar la consignación de ${x.party}` : `cobrar a ${x.party}`) : x.kind === 'canon' ? `pagar el riego${x.number.includes(' · ') ? ` de ${x.number.split(' · ').pop()}` : ''}` : `pagarle a ${x.party}`}`,
    value: (x.number.includes('consignación a liquidar') ? 'unos ' : '') + plainMoney(x.balance),
    tone: (x.kind === 'cobro' ? 'good' : 'warn') as Tone,
  }))

  // En el galpón
  // La cebolla y las hortalizas se piensan en bolsas; los granos, en toneladas.
  const grain = new Set(db.products.filter((p) => p.crop === 'Cereal' || p.crop === 'Oleaginosa' || p.crop === 'Forrajera').map((p) => p.id))
  const stock: Line[] = [...r.stock].sort((a, b) => b.kg - a.kg).map((s) => ({
    label: s.name, value: plainKg(s.kg),
    note: grain.has(s.id) ? `${n1(s.kg / 1000)} toneladas` : s.kg >= bolsaKg ? `${Math.round(s.kg / bolsaKg).toLocaleString('es-AR')} bolsas de ${bolsaKg} kg` : undefined,
    tone: s.low ? 'warn' : undefined,
  }))
  const stockKg = r.stock.reduce((t, s) => t + s.kg, 0)
  const stockText = stockKg ? `${past ? 'Al final de ese período había' : 'Hay'} ${plainKg(stockKg)} guardados.` : past ? 'Al final de ese período no había mercadería guardada.' : 'No hay mercadería guardada.'
  const lowStock = r.stock.filter((s) => s.low).map((s) => s.name)

  // El campo
  const camp = db.campaigns.find((c) => c.status === 'En curso')
  let field: { name: string; text: string; harvest: string; outlook?: string; tone?: Tone; pct: number } | undefined
  if (camp) {
    const lots = lotStats(db, idx).filter((s) => s.lot.campaignId === camp.id)
    const ha = lots.reduce((t, l) => t + l.lot.hectares, 0)
    const exp = lots.reduce((t, l) => t + l.expectedKg, 0)
    const got = lots.reduce((t, l) => t + l.harvestedKg, 0)
    const pct = exp ? Math.min(100, Math.round((got / exp) * 100)) : 0
    const res = groupResults(lotResults(db, today, camp.id), () => ({ key: 't', label: 't' }))[0]
    const m = res?.margin
    field = {
      name: camp.name,
      text: `${n1(ha)} hectáreas sembradas en ${lots.length} ${lots.length === 1 ? 'lote' : 'lotes'}.`,
      harvest: got ? `Se cosecharon ${plainKg(got)}, el ${pct} % de lo que se espera sacar.` : 'Todavía no se empezó a cosechar.',
      outlook: m ? (m.usd >= 0 ? `Con los precios de hoy, se espera ganar unos ${plainMoney(m.usd, 'USD')} en la campaña.` : `Con los precios de hoy, la campaña daría una pérdida de unos ${plainMoney(-m.usd, 'USD')}.`) : undefined,
      tone: m ? (m.usd >= 0 ? 'good' : 'bad') : undefined,
      pct,
    }
  }
  const herd = (db.herdMoves?.length ?? 0) ? herdTotals(db, r.range.to).total : 0

  // Avisos (como mucho tres, en palabras)
  const alerts: string[] = []
  if (r.overdueIn && r.overdueIn >= 1) {
    // El más atrasado es el que más tiene vencido, no el que más debe en total.
    const late = new Map<string, number>()
    for (const x of dues) if (x.kind === 'cobro' && x.overdue) late.set(x.party, (late.get(x.party) ?? 0) + x.balance)
    const worst = [...late].sort((a, b) => b[1] - a[1])[0]
    alerts.push(`Hay ${plainMoney(r.overdueIn)} de ventas vencidas sin cobrar${worst && worst[1] >= 1 ? ` (el más atrasado es ${worst[0]}, con ${plainMoney(worst[1])})` : ''}.`)
  }
  if (offset === 0 && ars < 0) alerts.push('La plata en pesos está en rojo: se gastó más de lo que hay.')
  if (lowStock.length) alerts.push(`${past ? 'Quedaba' : 'Queda'} poco de ${listWords(lowStock)}.`)
  if (r.cheques?.short && r.cheques.short >= 1) alerts.push(`Para los cheques que se debitan esta semana faltan ${plainMoney(r.cheques.short)} en el banco.`)
  if (r.cheques?.closing) alerts.push(r.cheques.closing === 1 ? 'Hay un cheque que hay que depositar ya: se le termina el plazo.' : `Hay ${r.cheques.closing} cheques que hay que depositar ya: se les termina el plazo.`)
  const bigPay = soon.filter((x) => x.tone === 'warn')
  if (bigPay.length) alerts.push(`En los próximos días hay ${bigPay.length === 1 ? 'un pago' : `${bigPay.length} pagos`} para hacer.`)

  return {
    range: r.range, words: w, partial: r.range.partial, isCurrent: r.isCurrent,
    light: { ...light, prev: lightPrev, income: r.income, expense: r.expense, net },
    cash: { text: cashText, ars, usd, accounts },
    sales: { text: salesText, compare: salesCompare, price: salesPrice, top: topClients, count: r.sales.count },
    expenses: topExpenses,
    debts: { owed: owedText, overdue: overdueText, owe: oweText, debtors, creditors, commitments },
    soon,
    stock: { text: stockText, items: stock },
    field, herd,
    alerts: alerts.slice(0, 3),
  }
}
export type OwnerSummary = ReturnType<typeof ownerSummary>

/** Suma por persona o empresa, de mayor a menor. */
function group(xs: { party: string; balance: number; overdue: boolean }[], n = 4): Line[] {
  const m = new Map<string, { v: number; late: number }>()
  for (const x of xs) { const g = m.get(x.party) ?? { v: 0, late: 0 }; g.v += x.balance; if (x.overdue) g.late += x.balance; m.set(x.party, g) }
  const all = [...m].sort((a, b) => b[1].v - a[1].v)
  // Si hay más de n, los últimos se juntan en "Y N más" para que la lista sume lo mismo que el texto.
  let shown = all.length > n ? all.slice(0, n - 1) : all
  // Que el más atrasado no quede escondido en el resto.
  const worst = [...all].sort((a, b) => b[1].late - a[1].late)[0]
  if (worst && worst[1].late >= 1 && !shown.includes(worst)) shown = [...shown.slice(0, -1), worst]
  const rest = all.filter((x) => !shown.includes(x))
  const line = (label: string, g: { v: number; late: number }): Line => ({ label, value: plainMoney(g.v), note: g.late >= 1 ? `${plainMoney(g.late)} vencido` : undefined, tone: g.late >= 1 ? 'warn' : undefined })
  const out = shown.map(([label, g]) => line(label, g))
  if (rest.length) out.push(line(`Y ${rest.length} más`, rest.reduce((t, [, g]) => ({ v: t.v + g.v, late: t.late + g.late }), { v: 0, late: 0 })))
  return out
}

/** El resumen como mensaje de WhatsApp (en frases, igual que en pantalla). */
export function ownerText(s: OwnerSummary, company: string): string {
  const L = [`*${company}* — ${s.range.label}${s.partial ? ' (hasta hoy)' : ''}`, '']
  L.push(`*${s.light.title}.* ${s.light.text}`)
  if (s.light.prev) L.push(s.light.prev)
  L.push('', `💰 ${s.cash.text}`)
  L.push('', `🧅 ${s.sales.text}${s.sales.compare ? ` ${s.sales.compare}` : ''}`)
  // Lo vencido ya va en los avisos del final: no se repite acá.
  const lateAlert = s.alerts.some((a) => a.includes('vencidas sin cobrar'))
  L.push('', `📥 ${s.debts.owed}${s.debts.overdue && !lateAlert ? ` ${s.debts.overdue}` : ''} ${s.debts.owe}`)
  if (s.stock.items.length) L.push('', `📦 ${s.stock.text}`)
  if (s.field) L.push('', `🌱 ${s.field.name}: ${s.field.harvest.charAt(0).toLowerCase()}${s.field.harvest.slice(1)}${s.field.outlook ? ` ${s.field.outlook}` : ''}`)
  if (s.alerts.length) L.push('', ...s.alerts.map((a) => `⚠️ ${a}`))
  return L.join('\n')
}

/** Fecha larga para el saludo: "jueves 10 de diciembre". */
export function longDay(iso: string) {
  return parseDate(iso).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })
}
