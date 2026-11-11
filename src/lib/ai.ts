import type { DB } from '@/data/types'
import {
  accountBalance, expensesByCategory, kpis, monthlySeries, productLabel, purchaseTotal, saleTotal,
  stockByProduct, stockLevels, upcomingDues, type Index,
} from '@/data/selectors'
import { addDays } from '@/lib/format'
import { lotStats } from '@/data/production'

export interface AiStatus { ready: boolean; model: string }
export interface AiDraft {
  understood: boolean; type: 'ingreso' | 'egreso'; date: string; amount: number; description: string; category: string
  account: string; method: string; party: string; receipt: string; notes: string; doubts: string
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`)
  return j as T
}

export async function aiStatus(): Promise<AiStatus | null> {
  try { const r = await fetch('/api/ai/status'); return r.ok ? await r.json() : null } catch { return null }
}

export function aiDraft(db: DB, today: string, input: { text?: string; image?: { mediaType: string; data: string } }) {
  return post<{ draft: AiDraft }>('/api/ai/draft', {
    ...input,
    context: {
      today,
      categories: db.categories.map((c) => ({ name: c.name, type: c.type })),
      accounts: db.accounts.map((a) => a.name),
      parties: [...db.suppliers, ...db.clients].map((p) => p.name).slice(0, 500),
    },
  }).then((r) => r.draft)
}

export function aiAsk(question: string, summary: string, history: { role: 'user' | 'assistant'; content: string }[]) {
  return post<{ answer: string }>('/api/ai/ask', { question, summary, history }).then((r) => r.answer)
}

/** Lee un archivo de imagen y lo achica (máx. 1600 px) para mandarlo como base64. */
export async function imageToBase64(file: File): Promise<{ mediaType: string; data: string }> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  const url = c.toDataURL('image/jpeg', 0.85)
  return { mediaType: 'image/jpeg', data: url.slice(url.indexOf(',') + 1) }
}

const $ = (n: number) => '$ ' + Math.round(n).toLocaleString('es-AR')

/**
 * Resumen en texto de los números de la empresa, para que el asistente responda preguntas.
 * Es lo único que se envía: agregados y principales saldos, no la base completa.
 */
export function buildSummary(db: DB, idx: Index, today: string) {
  const L: string[] = []
  L.push(`Empresa: ${db.settings.companyName}. Fecha de hoy: ${today}.`)
  for (const [label, p] of [['Últimos 30 días', '30d'], ['Últimos 90 días', '90d'], ['Ejercicio en curso', 'ytd']] as const) {
    const k = kpis(db, p, today)
    L.push(`${label} (${k.range.from} a ${k.range.to}): ingresos ${$(k.income.value)} (período anterior ${$(k.income.prev)}), egresos ${$(k.expense.value)} (anterior ${$(k.expense.prev)}), resultado operativo devengado ${$(k.result.value)}.`)
  }
  const k = kpis(db, '30d', today)
  L.push(`Dinero disponible hoy: ${$(k.cash.value)}. Por cobrar: ${$(k.receivables.value)}. Por pagar: ${$(k.payables.value)}.`)
  L.push('Saldos por cuenta: ' + db.accounts.map((a) => `${a.name} ${$(accountBalance(db, a.id, today))}`).join('; ') + '.')
  L.push('\nÚltimos 12 meses (mes: cobros | pagos | ventas facturadas | compras | kg vendidos | kg comprados):')
  for (const m of monthlySeries(db, 12, today)) L.push(`${m.key}: ${$(m.ingresos)} | ${$(m.egresos)} | ${$(m.ventas)} | ${$(m.compras)} | ${Math.round(m.kgVendidos)} | ${Math.round(m.kgComprados)}`)
  const r90 = kpis(db, '90d', today).range
  L.push('\nEgresos por categoría, últimos 90 días: ' + expensesByCategory(db, r90).slice(0, 15).map((c) => `${c.name} ${$(c.value)}`).join('; ') + '.')
  const dues = upcomingDues(db, idx, today)
  const top = (kind: string) => {
    const m = new Map<string, { b: number; o: number }>()
    for (const d of dues.filter((x) => x.kind === kind)) { const x = m.get(d.party) ?? { b: 0, o: 0 }; x.b += d.balance; if (d.overdue) x.o += d.balance; m.set(d.party, x) }
    return [...m.entries()].sort((a, b) => b[1].b - a[1].b).slice(0, 12).map(([n, x]) => `${n} ${$(x.b)}${x.o ? ` (vencido ${$(x.o)})` : ''}`).join('; ') || 'nada'
  }
  L.push(`\nClientes que deben: ${top('cobro')}.`)
  L.push(`Proveedores a pagar: ${top('pago')}.`)
  L.push(`Jornales pendientes: ${top('jornal')}.`)
  L.push('Próximos vencimientos (30 días): ' + (dues.filter((d) => !d.overdue && d.dueDate <= addDays(today, 30)).slice(0, 15).map((d) => `${d.dueDate} ${d.kind} ${d.party} ${$(d.balance)}`).join('; ') || 'ninguno') + '.')
  const stock = stockByProduct(stockLevels(db))
  L.push('\nStock actual: ' + db.products.map((p) => `${productLabel(p)} ${Math.round(stock.get(p.id) ?? 0).toLocaleString('es-AR')} kg (mínimo ${p.minStockKg.toLocaleString('es-AR')})`).join('; ') + '.')
  const from = addDays(today, -90)
  const byClient = new Map<string, { kg: number; t: number }>()
  for (const s of db.sales) { if (s.status === 'Anulada' || s.date < from) continue; const n = idx.byId.client.get(s.clientId)?.name ?? '—'; const x = byClient.get(n) ?? { kg: 0, t: 0 }; x.kg += s.kg; x.t += saleTotal(s); byClient.set(n, x) }
  L.push('Mejores clientes últimos 90 días: ' + [...byClient.entries()].sort((a, b) => b[1].t - a[1].t).slice(0, 10).map(([n, x]) => `${n} ${$(x.t)} (${Math.round(x.kg).toLocaleString('es-AR')} kg, ${$(x.t / x.kg)}/kg)`).join('; ') + '.')
  const byProd = new Map<string, { kg: number; t: number }>()
  for (const p of db.purchases) { if (p.date < from) continue; const n = productLabel(idx.byId.product.get(p.productId)); const x = byProd.get(n) ?? { kg: 0, t: 0 }; x.kg += p.kg; x.t += purchaseTotal(p); byProd.set(n, x) }
  L.push('Compras últimos 90 días por producto: ' + ([...byProd.entries()].map(([n, x]) => `${n} ${$(x.t)} (${Math.round(x.kg).toLocaleString('es-AR')} kg, ${$(x.t / x.kg)}/kg con flete)`).join('; ') || 'ninguna') + '.')
  const ls = lotStats(db, idx)
  for (const c of db.campaigns) {
    const cl = ls.filter((l) => l.lot.campaignId === c.id)
    if (!cl.length) continue
    L.push(`\nCampaña ${c.name} (${c.status}, ${c.startDate} a ${c.endDate || 'sin fecha'}): ${cl.length} lotes, ${cl.reduce((s, l) => s + l.lot.hectares, 0)} ha, costo ${$(cl.reduce((s, l) => s + l.cost, 0))}, cosechado ${Math.round(cl.reduce((s, l) => s + l.harvestedKg, 0)).toLocaleString('es-AR')} kg, esperado ${Math.round(cl.reduce((s, l) => s + l.expectedKg, 0)).toLocaleString('es-AR')} kg.`)
    if (c.budget && Object.keys(c.budget).length) L.push('  Presupuesto por rubro: ' + Object.entries(c.budget).map(([r, v]) => `${r} ${$(v)}`).join('; '))
    for (const l of cl) L.push(`  ${l.fieldName} ${l.lot.name}: ${l.productName}, ${l.lot.hectares} ha, ${l.lot.status}, costo ${$(l.cost)} (${$(l.costPerHa)}/ha), rinde ${l.harvestedKg ? Math.round(l.yieldKgHa) + ' kg/ha real' : l.lot.expectedYieldKgHa + ' kg/ha esperado'}.`)
  }
  return L.join('\n')
}
