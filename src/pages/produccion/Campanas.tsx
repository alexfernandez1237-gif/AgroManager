import { useMemo, useState } from 'react'
import { CalendarRange, Pencil, Plus } from 'lucide-react'
import { useStore } from '@/data/store'
import { fullLotStats } from '@/lib/analysis'
import { Badge, Button, Card, CardHeader, DataTable, Metric, PageHeader, Progress, Tip, type Column } from '@/components/ui'
import { CampaignForm } from '@/components/forms/production'
import { BarsChart, SERIES } from '@/components/charts'
import { date, diffDays, kg, money, money2, monthLabel, moneyShort, number, tons, plural } from '@/lib/format'
import { cn } from '@/lib/utils'
import { lotTone } from './Campos'
import { CampaignBudget } from '@/components/production/CampaignBudget'
import { LotHistory } from '@/components/production/LotHistory'

export function Campanas() {
  const { db, idx, today } = useStore()
  const stats = useMemo(() => fullLotStats(db, idx, today), [db, idx, today])
  const [sel, setSel] = useState(db.campaigns.find((c) => c.status === 'En curso')?.id ?? db.campaigns[0]?.id)
  const [form, setForm] = useState<{ id?: string } | null>(null)
  const [hist, setHist] = useState<string | null>(null)
  const summary = (cid: string) => {
    const ls = stats.filter((s) => s.lot.campaignId === cid)
    const ha = ls.reduce((s, l) => s + l.lot.hectares, 0)
    const cost = ls.reduce((s, l) => s + l.cost, 0)
    const harvested = ls.reduce((s, l) => s + l.harvestedKg, 0)
    const expected = ls.reduce((s, l) => s + l.expectedKg, 0)
    const revenue = ls.reduce((s, l) => s + l.estRevenue, 0)
    // Producción para comparar: lo cosechado en cada lote o, si todavía no se cosechó, lo esperado.
    const prod = ls.reduce((s, l) => s + (l.harvestedKg || l.expectedKg), 0)
    const pending = ls.some((l) => !l.harvestedKg && l.expectedKg > 0)
    // El rinde de lo cosechado se mide sobre los lotes que ya tienen cosecha, no sobre toda la superficie.
    const cut = ls.filter((l) => l.harvestedKg > 0)
    const harvestedHa = cut.reduce((s, l) => s + l.lot.hectares, 0)
    return { ls, ha, cost, harvested, harvestedHa, cutLots: cut.length, expected, revenue, prod, pending }
  }
  const camp = db.campaigns.find((c) => c.id === sel)
  const s = sel ? summary(sel) : null
  const progress = (c: { startDate: string; endDate: string }) => {
    if (!c.endDate) return 0
    const t = new Date(today).getTime(), a = new Date(c.startDate).getTime(), b = new Date(c.endDate).getTime()
    return Math.max(0, Math.min(100, ((t - a) / (b - a)) * 100))
  }
  type R = (typeof stats)[number] & { id: string }
  const cols: Column<R>[] = [
    { key: 'lot', header: 'Lote', sort: (r) => r.fieldName + r.lot.name, cell: (r) => <span className="font-medium text-ink whitespace-nowrap">{r.fieldName} · {r.lot.name}</span> },
    { key: 'crop', header: 'Cultivo', cell: (r) => <span className="whitespace-nowrap">{r.productName}</span>, hideBelow: 'sm' },
    { key: 'ha', header: 'Sup.', align: 'right', sort: (r) => r.lot.hectares, cell: (r) => `${r.lot.hectares} ha` },
    { key: 'cost', header: 'Costo', align: 'right', sort: (r) => r.cost, cell: (r) => <span className="whitespace-nowrap">{money(r.cost)}</span>, hideBelow: 'md' },
    { key: 'cha', header: 'Costo/ha', align: 'right', sort: (r) => r.costPerHa, cell: (r) => <span className="whitespace-nowrap">{money(r.costPerHa)}</span>, hideBelow: '2xl' },
    { key: 'kg', header: 'Cosechado / esperado', align: 'right', sort: (r) => r.harvestedKg, cell: (r) => <span className="whitespace-nowrap">{r.harvestedKg ? kg(r.harvestedKg) : '—'} <span className="text-muted">/ {tons(r.expectedKg)}</span></span>, hideBelow: 'lg' },
    { key: 'ckg', header: 'Costo/kg', align: 'right', sort: (r) => r.costPerKg, cell: (r) => <span className="whitespace-nowrap">{money2(r.costPerKg)}</span>, hideBelow: 'xl' },
    { key: 'margin', header: 'Margen est.', align: 'right', sort: (r) => r.margin, cell: (r) => <span className={cn('whitespace-nowrap font-medium', r.margin >= 0 ? 'text-positive' : 'text-negative')}>{moneyShort(r.margin)}</span>, hideBelow: 'md' },
    { key: 'status', header: 'Estado', cell: (r) => <Badge tone={lotTone(r.lot.status)} dot>{r.lot.status}</Badge> },
  ]
  return (
    <div>
      <PageHeader eyebrow={<><CalendarRange className="size-3.5" /> Producción</>} title="Campañas" description="Seguimiento de cada campaña agrícola: superficie, costos, cosecha y resultado estimado." actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setForm({})}>Nueva campaña</Button>} />
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 mb-6">
        {db.campaigns.map((c) => {
          const x = summary(c.id)
          return (
            <button key={c.id} onClick={() => setSel(c.id)} className={cn('text-left bg-surface border rounded-xl shadow-card p-5 transition-all cursor-pointer hover:shadow-pop', sel === c.id ? 'border-brand-400 ring-2 ring-brand-400/30' : 'border-line')}>
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="size-9 rounded-xl bg-brand-50 text-brand-700 grid place-items-center"><CalendarRange className="size-4.5" /></span>
                  <div>
                    <div className="text-[15px] font-semibold text-ink">{c.name}</div>
                    <div className="text-[12px] text-muted">{date(c.startDate)} — {c.endDate ? date(c.endDate) : 'sin fecha'}</div>
                  </div>
                </div>
                <Badge tone={c.status === 'En curso' ? 'positive' : c.status === 'Finalizada' ? 'neutral' : 'info'} dot>{c.status}</Badge>
              </div>
              <div className="grid grid-cols-3 gap-3 mt-4 text-[12px] text-muted">
                <div><div>Superficie</div><div className="text-[14px] text-ink font-semibold tabular">{number(x.ha)} ha</div></div>
                <div><div>Costos</div><div className="text-[14px] text-ink font-semibold tabular">{moneyShort(x.cost)}</div></div>
                <div><div>{x.harvested ? 'Cosechado' : 'Esperado'}</div><div className="text-[14px] text-ink font-semibold tabular">{tons(x.harvested || x.expected)}</div></div>
              </div>
              <Progress value={c.status === 'Finalizada' ? 100 : progress(c)} className="mt-4" />
            </button>
          )
        })}
      </div>
      {db.campaigns.length > 1 && (
        <Card className="mb-6 overflow-hidden">
          <div className="px-5 pt-5 pb-3">
            <h2 className="text-[15px] font-semibold text-ink">Comparación entre campañas</h2>
            <p className="text-[12.5px] text-muted mt-0.5">Producción real cuando hay cosecha; esperada cuando la campaña está en curso.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="bg-subtle text-[12px] text-muted">
                  <th className="sticky left-0 z-[1] bg-subtle text-left font-medium px-5 py-2.5 border-y border-line">Indicador</th>
                  {db.campaigns.map((c) => <th key={c.id} className="text-right font-medium px-5 py-2.5 border-y border-line whitespace-nowrap">{c.name}</th>)}
                </tr>
              </thead>
              <tbody>
                {([
                  ['Superficie', (x: ReturnType<typeof summary>) => `${number(x.ha)} ha`],
                  ['Lotes', (x: ReturnType<typeof summary>) => String(x.ls.length)],
                  ['Producción', (x: ReturnType<typeof summary>) => `${tons(x.prod)}${!x.pending ? '' : x.harvested ? ' (parte esp.)' : ' (esp.)'}`],
                  ['Rinde promedio', (x: ReturnType<typeof summary>) => (x.ha ? `${number(x.prod / x.ha)} kg/ha` : '—')],
                  ['Costo total', (x: ReturnType<typeof summary>) => money(x.cost)],
                  ['Costo por ha', (x: ReturnType<typeof summary>) => (x.ha ? money(x.cost / x.ha) : '—')],
                  ['Costo por kg', (x: ReturnType<typeof summary>) => (x.prod ? money2(x.cost / x.prod) : '—')],
                  ['Resultado estimado', (x: ReturnType<typeof summary>) => money(x.revenue - x.cost)],
                ] as [string, (x: ReturnType<typeof summary>) => string][]).map(([l, f]) => (
                  <tr key={l} className="group hover:bg-subtle/60">
                    <td className="sticky left-0 z-[1] bg-surface group-hover:bg-subtle px-5 py-2.5 border-b border-line/60 text-muted whitespace-nowrap max-sm:pr-3">{l}</td>
                    {db.campaigns.map((c) => <td key={c.id} className={cn('px-5 py-2.5 border-b border-line/60 text-right tabular font-medium whitespace-nowrap', c.id === sel ? 'text-ink' : 'text-ink-2')}>{f(summary(c.id))}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="px-5 py-3 text-[11.5px] text-faint">Costos con arrendamiento, canon de riego e indirectos, igual que en Análisis. En la campaña en curso son los cargados a la fecha; el resultado estimado usa el precio esperado de venta.</p>
        </Card>
      )}

      {camp && s && (
        <>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[16px] font-semibold text-ink">{camp.name}</h2>
            <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => setForm({ id: camp.id })}>Editar campaña</Button>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
            <Metric label="Superficie sembrada" value={`${number(s.ha)} ha`} sub={`${plural(s.ls.length, 'lote', 'lotes')}`} />
            <Metric label="Costo total imputado" value={money(s.cost)} sub={`${money(s.ha ? s.cost / s.ha : 0)} por ha`} />
            <Metric label={s.harvested ? 'Producción cosechada' : 'Producción esperada'} value={tons(s.harvested || s.expected)} sub={s.harvested ? (s.cutLots < s.ls.length ? `${s.expected ? `${Math.round((s.harvested / s.expected) * 100)} % de lo esperado · ` : ''}${plural(s.cutLots, 'lote', 'lotes')} con cosecha` : `Rinde prom. ${number(s.harvested / (s.harvestedHa || s.ha))} kg/ha`) : 'Según rinde esperado'} />
            <Metric label="Resultado estimado" value={money(s.revenue - s.cost)} tone={s.revenue - s.cost >= 0 ? 'positive' : 'negative'} sub={`Ingreso est. ${moneyShort(s.revenue)}`} />
          </div>
          <CampaignBudget camp={camp} lots={s.ls} progress={camp.status === 'Finalizada' ? 100 : progress(camp)} />
          <Card className="mb-5 overflow-hidden">
            <div className="px-5 pt-5 pb-2 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-semibold text-ink">Cronograma de lotes</h2>
                <p className="text-[12.5px] text-muted mt-0.5">Desde la siembra hasta la cosecha (o el cierre previsto de la campaña)</p>
              </div>
              <div className="hidden sm:flex gap-3 text-[12px] text-muted">
                <span className="inline-flex items-center gap-1.5"><span className="w-4 h-2 rounded-full bg-brand-200" />Ciclo</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-4 h-2 rounded-full bg-brand-600" />Cosecha</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-px h-3 bg-negative" />Hoy</span>
              </div>
            </div>
            <div className="px-5 pb-5">
              {(() => {
                const from = camp.startDate
                const to = camp.endDate || today
                const span = Math.max(1, diffDays(to, from))
                const pos = (d: string) => Math.max(0, Math.min(100, (diffDays(d, from) / span) * 100))
                const months: string[] = []
                const t0 = new Date(from + 'T00:00:00')
                for (let d = new Date(t0.getFullYear(), t0.getMonth() + 1, 1); d.toISOString().slice(0, 10) < to; d.setMonth(d.getMonth() + 1)) months.push(d.toISOString().slice(0, 10))
                return (
                  <div className="relative mt-3">
                    <div className="relative h-5 ml-[168px] text-[10.5px] text-faint">
                      {months.map((m) => <span key={m} className="absolute -translate-x-1/2" style={{ left: `${pos(m)}%` }}>{monthLabel(m.slice(0, 7))}</span>)}
                    </div>
                    <div className="relative">
                      <div className="absolute top-0 bottom-0 ml-[168px] w-[calc(100%-168px)] pointer-events-none">
                        {months.map((m) => <span key={m} className="absolute top-0 bottom-0 w-px bg-line/70" style={{ left: `${pos(m)}%` }} />)}
                        {today >= from && today <= to && <span className="absolute top-0 bottom-0 w-px bg-negative/70" style={{ left: `${pos(today)}%` }} />}
                      </div>
                      {s.ls.map((r) => {
                        const hv = db.harvests.filter((h) => h.lotId === r.lot.id).map((h) => h.date).sort()
                        const start = r.lot.sowingDate
                        const end = hv.length ? hv[hv.length - 1] : to
                        return (
                          <div key={r.lot.id} className="flex items-center h-9">
                            <div className="w-[168px] pr-3 text-[12.5px] truncate"><span className="text-ink font-medium">{r.fieldName.split(' ').pop()} {r.lot.name.replace('Lote ', 'L')}</span> <span className="text-muted">{r.productName.replace('Cebolla ', '')}</span></div>
                            <div className="relative flex-1 h-full">
                              {start ? (
                                <Tip className="absolute top-1/2 -translate-y-1/2 h-3" style={{ left: `${pos(start)}%`, width: `${Math.max(1, pos(end) - pos(start))}%` }}
                                  content={<>{r.fieldName} · {r.lot.name}<br />Siembra {date(start)} · {hv.length ? `cosecha ${date(hv[0])} a ${date(end)}` : `cierre previsto ${date(to)}`}</>}>
                                  <span className="block w-full h-full rounded-full bg-brand-200 relative overflow-hidden">
                                    {hv.length > 0 && <span className="absolute inset-y-0 rounded-full bg-brand-600" style={{ left: `${((pos(hv[0]) - pos(start)) / Math.max(1, pos(end) - pos(start))) * 100}%`, right: 0 }} />}
                                  </span>
                                </Tip>
                              ) : <span className="absolute top-1/2 -translate-y-1/2 left-0 text-[11.5px] text-faint">Sin fecha de siembra · {r.lot.status}</span>}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })()}
            </div>
          </Card>
          <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
            <Card className="xl:col-span-3 overflow-hidden">
              <CardHeader title="Lotes de la campaña" subtitle="Margen estimado = kg cosechados (o esperados) × precio esperado − costo completo (con arrendamiento, canon e indirectos). Tocá un lote para ver su historia." />
              <DataTable rows={s.ls.map((r) => ({ ...r, id: r.lot.id }))} columns={cols} pageSize={12} onRowClick={(r) => setHist(r.lot.id)} />
            </Card>
            <Card className="xl:col-span-2">
              <CardHeader title="Costo por hectárea" subtitle="Por lote" />
              <div className="px-3 pb-4">
                <BarsChart allTicks data={s.ls.map((r) => ({ key: `${r.fieldName.split(' ').pop()?.slice(0, 4)}. ${r.lot.name.replace('Lote ', 'L')}`, v: r.costPerHa }))} xKey="key" series={[{ key: 'v', label: 'Costo/ha', color: SERIES[0] }]} height={260} />
              </div>
            </Card>
          </div>
        </>
      )}
      {form && <CampaignForm id={form.id} onClose={() => setForm(null)} />}
      {hist && <LotHistory id={hist} onClose={() => setHist(null)} />}
    </div>
  )
}
