import { useMemo, useState, type ReactNode } from 'react'
import { Download, FileBarChart, Printer, Scale, Users, Truck, Package, LineChart } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { activityBreakdown, buildIndex, inRange, isInternal, monthlySeries, operatingResult, periodRange, productLabel, purchaseBalance, purchaseTotal, saleBalance, saleTotal } from '@/data/selectors'
import { ACTIVITIES } from '@/data/types'
import { Card, Button, PageHeader } from '@/components/ui'
import { date, diffDays, kg, money, money2, monthLabel } from '@/lib/format'
import { cn, downloadFile, toCSV } from '@/lib/utils'

type Key = 'resultados' | 'clientes' | 'proveedores' | 'productos' | 'flujo'
const REPORTS: { key: Key; title: string; desc: string; icon: ReactNode }[] = [
  { key: 'resultados', title: 'Estado de resultados', desc: 'Ingresos y egresos por actividad y categoría', icon: <Scale /> },
  { key: 'flujo', title: 'Flujo de caja mensual', desc: 'Ingresos, egresos y saldo acumulado', icon: <LineChart /> },
  { key: 'clientes', title: 'Cuentas corrientes · Clientes', desc: 'Saldos y antigüedad de deuda', icon: <Users /> },
  { key: 'proveedores', title: 'Cuentas corrientes · Proveedores', desc: 'Saldos a pagar y vencimientos', icon: <Truck /> },
  { key: 'productos', title: 'Compras y ventas por producto', desc: 'Kilos, precios promedio y margen por kg', icon: <Package /> },
]

interface Table { head: string[]; rows: (string | number)[][]; foot?: (string | number)[]; align?: ('l' | 'r')[]; csv: Record<string, string | number>[] }

export function Informes() {
  const { db, today } = useStore()
  const { period } = useUI()
  const [sel, setSel] = useState<Key>('resultados')
  const { current, label } = periodRange(period, today)
  const idx = useMemo(() => buildIndex(db), [db])

  const report = useMemo<Table>(() => {
    if (sel === 'resultados') {
      const acts = activityBreakdown(db, current)
      const rows: (string | number)[][] = []
      for (const a of ACTIVITIES) {
        const r = acts.find((x) => x.activity === a)
        if (!r) continue
        rows.push([a, money(r.income), money(r.expense), money(r.result)])
      }
      const cats = new Map<string, { t: string; v: number }>()
      for (const m of db.movements) if (inRange(m.date, current) && !isInternal(m)) { const c = idx.byId.category.get(m.categoryId); const x = cats.get(m.categoryId) ?? { t: c?.type ?? '', v: 0 }; x.v += m.amount; cats.set(m.categoryId, x) }
      rows.push(['', '', '', ''])
      for (const [id, x] of [...cats].sort((a, b) => (a[1].t === b[1].t ? b[1].v - a[1].v : a[1].t === 'ingreso' ? -1 : 1))) rows.push([`   ${idx.byId.category.get(id)?.name}`, x.t === 'ingreso' ? money(x.v) : '', x.t === 'egreso' ? money(x.v) : '', ''])
      const inc = acts.reduce((s, a) => s + a.income, 0), exp = acts.reduce((s, a) => s + a.expense, 0)
      return {
        head: ['Actividad / categoría', 'Ingresos', 'Egresos', 'Resultado'], rows, align: ['l', 'r', 'r', 'r'],
        foot: ['Total (criterio caja)', money(inc), money(exp), money(inc - exp)],
        csv: acts.map((a) => ({ Actividad: a.activity, Ingresos: a.income, Egresos: a.expense, Resultado: a.result })),
      }
    }
    if (sel === 'flujo') {
      const s = monthlySeries(db, 12, today)
      let acc = 0
      const rows = s.map((r) => { acc += r.resultado; return [monthLabel(r.key, true), money(r.ingresos), money(r.egresos), money(r.resultado), money(acc)] })
      return { head: ['Mes', 'Ingresos', 'Egresos', 'Neto', 'Acumulado'], rows, align: ['l', 'r', 'r', 'r', 'r'], foot: ['Total', money(s.reduce((a, r) => a + r.ingresos, 0)), money(s.reduce((a, r) => a + r.egresos, 0)), money(acc), ''], csv: s.map((r) => ({ Mes: r.key, Ingresos: r.ingresos, Egresos: r.egresos, Neto: r.resultado })) }
    }
    if (sel === 'clientes' || sel === 'proveedores') {
      const isC = sel === 'clientes'
      const parties = isC ? db.clients : db.suppliers
      const buckets = (items: { due: string; bal: number }[]) => {
        const b = [0, 0, 0, 0]
        for (const i of items) { if (i.bal <= 0) continue; const d = diffDays(today, i.due); b[d <= 0 ? 0 : d <= 30 ? 1 : d <= 60 ? 2 : 3] += i.bal }
        return b
      }
      const data = parties.map((p) => {
        const items = isC
          ? db.sales.filter((s) => s.clientId === p.id).map((s) => ({ due: s.dueDate, bal: saleBalance(s, idx), total: saleTotal(s) }))
          : db.purchases.filter((x) => x.supplierId === p.id).map((x) => ({ due: x.dueDate, bal: purchaseBalance(x, idx), total: purchaseTotal(x) }))
        const b = buckets(items)
        return { name: p.name, total: items.reduce((s, i) => s + i.total, 0), bal: items.reduce((s, i) => s + i.bal, 0), b }
      }).filter((r) => r.total > 0).sort((a, b) => b.bal - a.bal)
      const sumB = [0, 1, 2, 3].map((i) => data.reduce((s, r) => s + r.b[i], 0))
      return {
        head: [isC ? 'Cliente' : 'Proveedor', isC ? 'Facturado' : 'Comprado', 'Saldo', 'A vencer', '1-30 días', '31-60 días', '+60 días'],
        rows: data.map((r) => [r.name, money(r.total), money(r.bal), ...r.b.map((x) => (x ? money(x) : '—'))]), align: ['l', 'r', 'r', 'r', 'r', 'r', 'r'],
        foot: ['Total', money(data.reduce((s, r) => s + r.total, 0)), money(data.reduce((s, r) => s + r.bal, 0)), ...sumB.map(money)],
        csv: data.map((r) => ({ Nombre: r.name, Total: r.total, Saldo: r.bal, 'A vencer': r.b[0], '1-30': r.b[1], '31-60': r.b[2], '+60': r.b[3] })),
      }
    }
    const data = db.products.map((p) => {
      const ps = db.purchases.filter((x) => x.productId === p.id && inRange(x.date, current))
      const ss = db.sales.filter((x) => x.productId === p.id && x.status !== 'Anulada' && inRange(x.date, current))
      const pk = ps.reduce((a, x) => a + x.kg, 0), pa = ps.reduce((a, x) => a + purchaseTotal(x), 0)
      const sk = ss.reduce((a, x) => a + x.kg, 0), sa = ss.reduce((a, x) => a + saleTotal(x), 0)
      return { name: productLabel(p), pk, pa, sk, sa, pp: pk ? pa / pk : 0, sp: sk ? sa / sk : 0 }
    })
    return {
      head: ['Producto', 'Kg comprados', 'Costo prom./kg', 'Kg vendidos', 'Precio prom./kg', 'Facturación', 'Dif. por kg'],
      rows: data.map((r) => [r.name, kg(r.pk), r.pp ? money2(r.pp) : '—', kg(r.sk), r.sp ? money2(r.sp) : '—', money(r.sa), r.pp && r.sp ? money2(r.sp - r.pp) : '—']), align: ['l', 'r', 'r', 'r', 'r', 'r', 'r'],
      foot: ['Total', kg(data.reduce((s, r) => s + r.pk, 0)), '', kg(data.reduce((s, r) => s + r.sk, 0)), '', money(data.reduce((s, r) => s + r.sa, 0)), ''],
      csv: data.map((r) => ({ Producto: r.name, 'Kg comprados': r.pk, 'Monto compras': Math.round(r.pa), 'Kg vendidos': r.sk, 'Monto ventas': Math.round(r.sa) })),
    }
  }, [sel, db, idx, current, today])

  const rep = REPORTS.find((r) => r.key === sel)!
  const periodic = sel === 'resultados' || sel === 'productos'
  return (
    <div>
      <PageHeader eyebrow={<><FileBarChart className="size-3.5" /> Análisis</>} title="Informes" description="Reportes listos para consultar, imprimir o exportar a Excel (CSV). Elegí un informe a la izquierda." />
      <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-6">
        <div className="flex lg:flex-col gap-2 overflow-x-auto no-scrollbar no-print">
          {REPORTS.map((r) => (
            <button key={r.key} onClick={() => setSel(r.key)} className={cn('text-left flex items-start gap-3 rounded-xl border px-3.5 py-3 transition-colors cursor-pointer shrink-0 w-[240px] lg:w-auto', sel === r.key ? 'border-brand-300 bg-brand-50/60' : 'border-line bg-surface hover:border-line-strong')}>
              <span className={cn('size-8 rounded-lg grid place-items-center shrink-0 [&>svg]:size-4', sel === r.key ? 'bg-brand-600 text-on-brand' : 'bg-ink/[0.045] text-muted')}>{r.icon}</span>
              <span>
                <span className="block text-[13.5px] font-medium text-ink">{r.title}</span>
                <span className="block text-[12px] text-muted">{r.desc}</span>
              </span>
            </button>
          ))}
        </div>
        <Card className="overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 border-b border-line">
            <div className="flex items-center gap-3">
              <FileBarChart className="size-5 text-brand-600" />
              <div>
                <div className="text-[15px] font-semibold text-ink">{rep.title}</div>
                <div className="text-[12.5px] text-muted">{db.settings.companyName} · {periodic ? `${label} (${date(current.from === '1900-01-01' ? '2000-01-01' : current.from)} al ${date(current.to)})` : sel === 'flujo' ? 'Últimos 12 meses' : `Al ${date(today)}`}</div>
              </div>
            </div>
            <div className="flex gap-2 no-print">
              <Button size="sm" icon={<Printer className="size-3.5" />} onClick={() => window.print()}>Imprimir</Button>
              <Button size="sm" variant="primary" icon={<Download className="size-3.5" />} onClick={() => downloadFile(`${sel}_${today}.csv`, toCSV(report.csv))}>Exportar CSV</Button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="bg-subtle text-[11.5px] uppercase tracking-[0.04em] text-muted">
                  {report.head.map((h, i) => <th key={h} className={cn('font-medium px-4 py-2.5 border-b border-line whitespace-nowrap', report.align?.[i] === 'r' ? 'text-right' : 'text-left')}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {report.rows.map((r, i) => (
                  <tr key={i} className="hover:bg-subtle/60">
                    {r.map((c, j) => <td key={j} className={cn('px-4 py-2.5 border-b border-line/60 whitespace-pre tabular', report.align?.[j] === 'r' ? 'text-right' : 'text-left', j === 0 && !String(c).startsWith(' ') ? 'font-medium text-ink' : 'text-ink-2')}>{c}</td>)}
                  </tr>
                ))}
              </tbody>
              {report.foot && (
                <tfoot>
                  <tr className="bg-subtle font-semibold text-ink">
                    {report.foot.map((c, j) => <td key={j} className={cn('px-4 py-3 tabular whitespace-nowrap', report.align?.[j] === 'r' ? 'text-right' : 'text-left')}>{c}</td>)}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          {sel === 'resultados' && (
            <div className="px-5 py-4 border-t border-line text-[13px] flex flex-wrap gap-x-6 gap-y-1">
              <span className="text-muted">Resultado operativo estimado (devengado): <b className={operatingResult(db, current) >= 0 ? 'text-positive' : 'text-negative'}>{money(operatingResult(db, current))}</b></span>
              <span className="text-faint">Datos de demostración</span>
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
