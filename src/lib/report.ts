import type { Currency, DB } from '@/data/types'
import { formatMoney, suggestedRate } from '@/lib/currency'
import {
  accountBalance, buildIndex, crewJobTotal, settlementSalaryPart, expensesByCategory, flows, inRange, operatingResult, productLabel,
  purchaseTotal, saleBalance, saleTotal, stockByProduct, stockLevels, totalCash, type Range, type Conv } from '@/data/selectors'
import { allDues, commitmentsAt, payablesWithHerd, receivablesWithHerd } from '@/lib/dues'
import { chequeEvents, chequeFunds } from '@/lib/cheques'
import { addDays, deltaText, diffDays, parseDate, toISO } from '@/lib/format'

export type ReportKind = 'dia' | 'semana' | 'mes' | 'anio'
export const REPORT_KINDS: { value: ReportKind; label: string; title: string; prev: string }[] = [
  { value: 'dia', label: 'Día', title: 'Reporte diario', prev: 'el día anterior' },
  { value: 'semana', label: 'Semana', title: 'Reporte semanal', prev: 'la semana anterior' },
  { value: 'mes', label: 'Mes', title: 'Reporte mensual', prev: 'el mes anterior' },
  { value: 'anio', label: 'Año', title: 'Reporte anual', prev: 'el año anterior' },
]

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

/** Rango del período elegido. offset 0 = el actual (hasta hoy), 1 = el anterior, etc. */
export function reportRange(kind: ReportKind, offset: number, today: string): Range & { label: string; partial: boolean } {
  const t = parseDate(today)
  let from: Date, to: Date, label: string
  if (kind === 'dia') {
    from = to = parseDate(addDays(today, -offset))
    label = from.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  } else if (kind === 'semana') {
    const monday = addDays(today, -((t.getDay() + 6) % 7) - 7 * offset)
    from = parseDate(monday); to = parseDate(addDays(monday, 6))
    label = `Semana del ${from.getDate()} de ${MONTHS[from.getMonth()]} al ${to.getDate()} de ${MONTHS[to.getMonth()]}`
  } else if (kind === 'mes') {
    from = new Date(t.getFullYear(), t.getMonth() - offset, 1); to = new Date(from.getFullYear(), from.getMonth() + 1, 0)
    label = `${MONTHS[from.getMonth()][0].toUpperCase()}${MONTHS[from.getMonth()].slice(1)} ${from.getFullYear()}`
  } else {
    from = new Date(t.getFullYear() - offset, 0, 1); to = new Date(from.getFullYear(), 11, 31)
    label = `Año ${from.getFullYear()}`
  }
  const f = toISO(from), e = toISO(to)
  const partial = e > today
  return { from: f, to: partial ? today : e, label: label[0].toUpperCase() + label.slice(1), partial }
}

/** Período anterior equivalente, con la misma cantidad de días que el actual (comparación justa si el actual está en curso). */
function previousRange(kind: ReportKind, cur: Range, offset: number, today: string): Range {
  const prev = reportRange(kind, offset + 1, today)
  const days = diffDays(cur.to, cur.from)
  return { from: prev.from, to: addDays(prev.from, days) < prev.to ? addDays(prev.from, days) : prev.to }
}

export const pctDelta = (a: number, b: number) => (b ? ((a - b) / Math.abs(b)) * 100 : null)

/** Pasa pesos de una fecha a la moneda del reporte, con el tipo de cambio vigente en esa fecha. */
export function converter(db: DB, currency: Currency): Conv {
  if (currency === 'ARS') return (x) => x
  return (ars, date) => { const r = suggestedRate(db.fxRates, date); return r ? ars / r : 0 }
}

export function buildReport(db: DB, kind: ReportKind, offset: number, today: string, currency: Currency = 'ARS') {
  const range = reportRange(kind, offset, today)
  const prev = previousRange(kind, range, offset, today)
  const idx = buildIndex(db, range.to)
  const conv = converter(db, currency)
  const at = (ars: number) => conv(ars, range.to)
  const f = flows(db, range, conv), fp = flows(db, prev, conv)
  const result = operatingResult(db, range, conv), resultPrev = operatingResult(db, prev, conv)

  const sales = db.sales.filter((s) => s.status !== 'Anulada' && inRange(s.date, range))
  const salesPrev = db.sales.filter((s) => s.status !== 'Anulada' && inRange(s.date, prev))
  const salesAmt = sales.reduce((a, s) => a + conv(saleTotal(s), s.date), 0)
  const salesKg = sales.reduce((a, s) => a + s.kg, 0)
  const byClient = new Map<string, { amount: number; kg: number }>()
  for (const s of sales) { const x = byClient.get(s.clientId) ?? { amount: 0, kg: 0 }; x.amount += conv(saleTotal(s), s.date); x.kg += s.kg; byClient.set(s.clientId, x) }
  const topClients = [...byClient].sort((a, b) => b[1].amount - a[1].amount).slice(0, 5).map(([id, x]) => ({ name: idx.byId.client.get(id)?.name ?? '—', ...x }))
  const byProduct = new Map<string, { amount: number; kg: number }>()
  for (const s of sales) { const x = byProduct.get(s.productId) ?? { amount: 0, kg: 0 }; x.amount += conv(saleTotal(s), s.date); x.kg += s.kg; byProduct.set(s.productId, x) }
  const salesByProduct = [...byProduct].sort((a, b) => b[1].amount - a[1].amount).map(([id, x]) => ({ name: productLabel(idx.byId.product.get(id)), ...x }))

  const purchases = db.purchases.filter((p) => inRange(p.date, range))
  const purchAmt = purchases.reduce((a, p) => a + conv(purchaseTotal(p), p.date), 0)
  const purchKg = purchases.reduce((a, p) => a + p.kg, 0)

  const harvestKg = db.harvests.filter((h) => inRange(h.date, range)).reduce((a, h) => a + h.kg, 0)
  const crewCost = db.crewJobs.filter((j) => inRange(j.date, range)).reduce((a, j) => a + conv(crewJobTotal(j), j.date), 0) +
    (db.settlements ?? []).filter((x) => inRange(x.date, range)).reduce((a, x) => a + conv(settlementSalaryPart(x), x.date), 0)

  const dues = allDues(db, buildIndex(db), today)
  const overdueIn = at(dues.filter((d) => d.kind === 'cobro' && d.overdue).reduce((a, d) => a + d.balance, 0))
  const next7Conv = (xs: typeof dues) => xs.map((d) => ({ ...d, balance: at(d.balance) }))
  const next7 = dues.filter((d) => !d.overdue && d.dueDate >= today && diffDays(d.dueDate, today) <= 7)
  // Cheques de esta semana: los que ya se pueden depositar (aunque sean de antes) y los propios que se debitan.
  const week = chequeEvents(db, today).filter((e) => e.type !== 'plazo' && diffDays(e.date, today) <= 7)
  const sumEv = (t: 'depositar' | 'debito') => { const xs = week.filter((e) => e.type === t); return { count: xs.length, amount: at(xs.reduce((s, e) => s + e.amount, 0)) } }
  const closing = chequeEvents(db, today).filter((e) => e.type === 'plazo' && diffDays(e.date, today) <= 7)
  const isCurrent = offset === 0

  const levels = stockByProduct(stockLevels(db, { asOf: range.to }))
  const stock = db.products.map((p) => ({ id: p.id, name: productLabel(p), kg: levels.get(p.id) ?? 0, low: p.minStockKg > 0 && (levels.get(p.id) ?? 0) < p.minStockKg })).filter((x) => x.kg > 0 || x.low)

  return {
    kind, range, prev, title: REPORT_KINDS.find((k) => k.value === kind)!.title, prevLabel: REPORT_KINDS.find((k) => k.value === kind)!.prev,
    currency,
    cash: at(totalCash(db, range.to)),
    accounts: db.accounts.map((a) => ({ name: a.name, balance: accountBalance(db, a.id, range.to), currency: a.currency })),
    income: f.income, incomePrev: fp.income, expense: f.expense, expensePrev: fp.expense,
    result, resultPrev,
    sales: { count: sales.length, amount: salesAmt, kg: salesKg, avg: salesKg ? salesAmt / salesKg : 0, amountPrev: salesPrev.reduce((a, s) => a + conv(saleTotal(s), s.date), 0), byProduct: salesByProduct, top: topClients, collectedPending: sales.reduce((a, s) => a + saleBalance(s, idx), 0) },
    purchases: { count: purchases.length, amount: purchAmt, kg: purchKg, avg: purchKg ? purchAmt / purchKg : 0 },
    expenses: expensesByCategory(db, range, conv).slice(0, 6),
    receivables: at(receivablesWithHerd(db, range.to)), payables: at(payablesWithHerd(db, range.to)), commitments: at(commitmentsAt(db, range.to)),
    overdueIn: isCurrent ? overdueIn : null,
    next7: isCurrent ? next7Conv(next7) : [],
    cheques: isCurrent ? { deposit: sumEv('depositar'), debit: sumEv('debito'), closing: closing.length, short: at(chequeFunds(db, today).reduce((s, f) => s + f.short, 0)) } : undefined,
    harvestKg, crewCost, stock,
    isCurrent,
  }
}
export type Report = ReturnType<typeof buildReport>

let $ = (n: number) => '$ ' + Math.round(n).toLocaleString('es-AR')
const kgs = (n: number) => Math.round(n).toLocaleString('es-AR') + ' kg'
const arrow = (a: number, b: number) => { const d = pctDelta(a, b); return d === null ? '' : ` (${d >= 0 ? '▲' : '▼'} ${deltaText(Math.round(d))} vs. anterior)` }

/** Texto del reporte para mandar por WhatsApp (con *negritas* de WhatsApp). */
export function reportText(r: Report, company: string) {
  $ = (n: number) => formatMoney(n, r.currency)
  const L: string[] = []
  L.push(`*${company} — ${r.title}*`)
  L.push(`${r.range.label}${r.range.partial ? ' (hasta hoy)' : ''}${r.currency === 'USD' ? ' · en dólares' : ''}`)
  L.push('')
  L.push(`💰 *Plata en caja y bancos:* ${$(r.cash)}`)
  L.push(`⬇️ Entró: ${$(r.income)}${arrow(r.income, r.incomePrev)}`)
  L.push(`⬆️ Salió: ${$(r.expense)}${arrow(r.expense, r.expensePrev)}`)
  L.push(`📊 *Resultado del período:* ${$(r.result)}${r.result >= 0 ? ' de ganancia' : ' de pérdida'}`)
  L.push('')
  L.push(`🧅 *Ventas:* ${r.sales.count} · ${kgs(r.sales.kg)} · ${$(r.sales.amount)}${r.sales.kg ? ` · promedio ${$(r.sales.avg)}/kg` : ''}`)
  if (r.sales.top.length) L.push(`   Mejores clientes: ${r.sales.top.slice(0, 3).map((c) => `${c.name} (${$(c.amount)})`).join(', ')}`)
  if (r.purchases.count) L.push(`🛒 *Compras:* ${r.purchases.count} · ${kgs(r.purchases.kg)} · ${$(r.purchases.amount)}`)
  if (r.harvestKg) L.push(`🚜 Cosecha: ${kgs(r.harvestKg)}`)
  if (r.crewCost) L.push(`👷 Mano de obra: ${$(r.crewCost)}`)
  if (r.expenses.length) L.push(`💸 Principales gastos: ${r.expenses.slice(0, 3).map((e) => `${e.name} ${$(e.value)}`).join(', ')}`)
  L.push('')
  L.push(`📥 Nos deben: ${$(r.receivables)}${r.overdueIn ? ` (${$(r.overdueIn)} vencido)` : ''}`)
  L.push(`📤 Debemos: ${$(r.payables)}`)
  if (r.commitments >= 1) L.push(`🧾 Canon de riego y arriendos a pagar: ${$(r.commitments)}`)
  if (r.cheques && (r.cheques.deposit.count || r.cheques.debit.count)) {
    const c = r.cheques
    L.push(`🧾 Cheques esta semana: ${[c.deposit.count && `para depositar ${c.deposit.count} por ${$(c.deposit.amount)}`, c.debit.count && `se ${c.debit.count === 1 ? 'debita 1' : `debitan ${c.debit.count}`} por ${$(c.debit.amount)}`].filter(Boolean).join(' · ')}${c.closing ? ` ⚠️ ${c.closing === 1 ? '1 está' : `${c.closing} están`} por vencer el plazo` : ''}${c.short >= 1 ? ` ⚠️ faltan ${$(c.short)} en el banco` : ''}`)
  }
  if (r.next7.length) L.push(`📅 Vence esta semana: ${r.next7.slice(0, 6).map((d) => `${dueWhat(d)} ${$(d.balance)}`).join('; ')}${r.next7.length > 6 ? ` y ${r.next7.length - 6} más` : ''}`)
  if (r.stock.length) L.push(`📦 Stock: ${r.stock.map((s) => `${s.name} ${kgs(s.kg)}${s.low ? ' ⚠️ bajo' : ''}`).join(', ')}`)
  return L.join('\n')
}

/** Qué hay que hacer con un vencimiento, en palabras: «cobrar a…», «pagar a…» o, el canon, «pagar el riego de <campo> (<consorcio>)». */
export function dueWhat(d: { kind: string; party: string; number: string }): string {
  if (d.kind === 'cobro') return d.number.includes('consignación a liquidar') ? `liquidar la consignación de ${d.party} (importe estimado)` : `cobrar a ${d.party}`
  if (d.kind === 'canon') {
    const field = d.number.includes(' · ') ? d.number.split(' · ').pop() : ''
    return field ? `pagar el riego de ${field} (${d.party})` : `pagar el riego (${d.party})`
  }
  return `pagar a ${d.party}`
}
