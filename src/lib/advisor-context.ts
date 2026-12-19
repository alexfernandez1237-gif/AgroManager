/**
 * Resumen de los datos del negocio, en texto, para el asesor con IA.
 * Lo justo para contestar bien (plata, deudas, stock, lotes, ventas, gastos, precios y avisos)
 * sin mandar nombres de personas de más ni el detalle de cada movimiento.
 */
import type { DB } from '@/data/types'
import { accountBalance, buildIndex, expensesByCategory, latestRate, monthlySeries, payablesAt, productLabel, receivablesAt, saleTotal, stockByProduct, stockLevels, totalCash } from '@/data/selectors'
import { addDays } from './format'
import { allDues, commitmentsAt } from './dues'
import { lotResults } from './analysis'
import { chequeSummary } from './cheques'
import { collectAlerts } from './notify'

const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const n1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 })
const $ = (v: number) => `$ ${n0.format(Math.round(v))}`
const kg = (v: number) => `${n0.format(Math.round(v))} kg`

export function advisorContext(db: DB, today: string): string {
  const idx = buildIndex(db)
  const rate = latestRate(db, today)
  const out: string[] = []
  const line = (s = '') => out.push(s)
  const section = (t: string) => { line(); line(`## ${t}`) }

  line(`Empresa: ${db.settings.companyName}. Ubicación: ${db.settings.address || db.settings.location?.label || 'sin dato'}.`)
  line(`Fecha de hoy: ${today}. Montos en pesos argentinos salvo que diga US$. Dólar de referencia cargado: ${rate ? $(rate) : 'sin dato'}.`)
  line(`Actividades del negocio: ${(db.settings.businessRoles ?? []).join(', ') || 'sin definir'}.`)

  section('Plata disponible')
  line(`Total en caja, bancos y cheques en cartera: ${$(totalCash(db, today))}.`)
  for (const a of db.accounts) {
    const b = accountBalance(db, a.id, today)
    if (Math.abs(b) < 1) continue
    line(`- ${a.name} (${a.kind}): ${a.currency === 'USD' ? `US$ ${n0.format(b)}` : $(b)}`)
  }
  const ch = chequeSummary(db.cheques ?? [], today, rate)
  line(`Cheques recibidos en cartera: ${ch.inWallet.length}. Cheques propios emitidos sin debitar: ${ch.issued.length}.`)

  section('Deudas y compromisos')
  line(`Nos deben (clientes): ${$(receivablesAt(db, today))}. Debemos (proveedores y otros): ${$(payablesAt(db, today))}. Arriendos y canon de riego a pagar: ${$(commitmentsAt(db, today))}.`)
  const dues = allDues(db, idx, today).filter((d) => d.overdue || d.dueDate <= addDays(today, 30)).sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  const cobros = dues.filter((d) => d.kind === 'cobro'), pagos = dues.filter((d) => d.kind !== 'cobro')
  const dueLine = (d: (typeof dues)[number]) => `- ${d.dueDate}${d.overdue ? ' (vencido)' : ''}: ${d.what ?? (d.kind === 'cobro' ? 'Cobro' : 'Pago')} ${d.party ? `— ${d.party}` : ''}: ${$(d.balance)}`
  if (cobros.length) { line('Cobros vencidos o en los próximos 30 días:'); cobros.slice(0, 15).forEach((d) => line(dueLine(d))) }
  if (pagos.length) { line('Pagos vencidos o en los próximos 30 días:'); pagos.slice(0, 15).forEach((d) => line(dueLine(d))) }

  section('Últimos 12 meses (caja y operaciones)')
  line('Mes | Ingresos | Egresos | Resultado de caja | Ventas | Kg vendidos | Compras | Kg comprados')
  for (const r of monthlySeries(db, 12, today)) line(`${r.key} | ${$(r.ingresos)} | ${$(r.egresos)} | ${$(r.resultado)} | ${$(r.ventas)} | ${n0.format(r.kgVendidos)} | ${$(r.compras)} | ${n0.format(r.kgComprados)}`)

  section('Gastos por categoría')
  const y = { from: addDays(today, -365), to: today }, q = { from: addDays(today, -90), to: today }
  const q3 = new Map(expensesByCategory(db, q).map((c) => [c.id, c.value]))
  for (const c of expensesByCategory(db, y).slice(0, 15)) line(`- ${c.name}: ${$(c.value)} en 12 meses (${$(q3.get(c.id) ?? 0)} en los últimos 90 días)`)

  section('Stock actual')
  const stock = stockByProduct(stockLevels(db, { asOf: today }))
  for (const p of db.products) {
    const s = stock.get(p.id) ?? 0
    if (Math.abs(s) < 1 && !p.minStockKg) continue
    line(`- ${productLabel(p)}: ${kg(s)}${p.minStockKg ? ` (mínimo deseado ${kg(p.minStockKg)})` : ''}`)
  }

  section('Ventas por producto (últimos 12 meses)')
  const byProd = new Map<string, { kg: number; amount: number; clients: Map<string, number> }>()
  for (const s of db.sales) {
    if (s.status === 'Anulada' || s.date < y.from || s.date > today) continue
    const x = byProd.get(s.productId) ?? { kg: 0, amount: 0, clients: new Map() }
    x.kg += s.kg; x.amount += saleTotal(s)
    const c = idx.byId.client.get(s.clientId)?.name ?? '—'
    x.clients.set(c, (x.clients.get(c) ?? 0) + saleTotal(s))
    byProd.set(s.productId, x)
  }
  for (const [pid, x] of [...byProd].sort((a, b) => b[1].amount - a[1].amount)) {
    const top = [...x.clients].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c, v]) => `${c} ${$(v)}`).join('; ')
    line(`- ${productLabel(idx.byId.product.get(pid))}: ${kg(x.kg)} por ${$(x.amount)} (promedio ${$(x.kg ? x.amount / x.kg : 0)}/kg). Principales clientes: ${top}`)
  }

  section('Precio promedio de venta por mes (por kg, últimos 24 meses)')
  const monthly = new Map<string, Map<string, { kg: number; amount: number }>>()
  for (const s of db.sales) {
    if (s.status === 'Anulada' || s.date < addDays(today, -730) || s.date > today) continue
    const m = monthly.get(s.productId) ?? new Map()
    const k = s.date.slice(0, 7), x = m.get(k) ?? { kg: 0, amount: 0 }
    x.kg += s.kg; x.amount += saleTotal(s); m.set(k, x); monthly.set(s.productId, m)
  }
  for (const [pid, m] of monthly) line(`- ${productLabel(idx.byId.product.get(pid))}: ${[...m].sort().map(([k, x]) => `${k} ${$(x.amount / x.kg)}`).join(', ')}`)
  const market = [...(db.marketPrices ?? [])].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20)
  if (market.length) {
    line('Precios de mercado cargados (los más recientes):')
    for (const p of market) line(`- ${p.date} ${p.market} — ${productLabel(idx.byId.product.get(p.productId))}${p.caliber ? ` ${/calibre/i.test(p.caliber) ? p.caliber : `calibre ${p.caliber}`}` : ''}: ${p.currency === 'USD' ? 'US$' : '$'} ${n1.format(p.price)} por ${p.unit} (${p.unitKg} kg)`)
  }

  section('Lotes: rinde, costo y margen')
  line('Campaña | Campo | Lote | Cultivo | Ha | Estado | Kg (cosechados o estimados) | Kg/ha | Costo total | Costo/ha | Costo/kg | Precio esperado/kg | Margen | Rinde de equilibrio kg/ha')
  for (const r of lotResults(db, today)) {
    line([r.campaign, r.field, r.lot.name, r.product, n1.format(r.ha), r.lot.status, `${n0.format(r.kg)}${r.estimated ? ' (estimado)' : ''}`, n0.format(r.yieldHa), $(r.cost.ars), $(r.costHa.ars), $(r.costKg.ars),
      r.price ? `${$(r.price.ars)} (${r.price.source})` : 'sin dato', r.margin ? $(r.margin.ars) : 'sin dato', r.breakevenYield ? n0.format(r.breakevenYield) : 'sin dato'].join(' | '))
  }

  section('Avisos pendientes de la app')
  const alerts = collectAlerts(db, today)
  for (const a of alerts.slice(0, 20)) line(`- [${a.severity === 'critical' ? 'urgente' : a.severity === 'warning' ? 'atención' : 'info'}] ${a.title}: ${a.detail}`)
  if (alerts.length > 20) line(`(y ${alerts.length - 20} avisos más)`)

  return out.join('\n')
}
