import { useMemo, useState } from 'react'
import { CalendarRange, Pencil, Plus } from 'lucide-react'
import { useStore } from '@/data/store'
import { lotStats } from '@/data/production'
import { Badge, Button, Card, CardHeader, DataTable, Metric, PageHeader, Progress, type Column } from '@/components/ui'
import { CampaignForm } from '@/components/forms/production'
import { BarsChart, SERIES } from '@/components/charts'
import { date, kg, money, moneyShort, number, tons } from '@/lib/format'
import { cn } from '@/lib/utils'
import { lotTone } from './Campos'

export function Campanas() {
  const { db, idx, today } = useStore()
  const stats = useMemo(() => lotStats(db, idx), [db, idx])
  const [sel, setSel] = useState(db.campaigns.find((c) => c.status === 'En curso')?.id ?? db.campaigns[0]?.id)
  const [form, setForm] = useState<{ id?: string } | null>(null)
  const summary = (cid: string) => {
    const ls = stats.filter((s) => s.lot.campaignId === cid)
    const ha = ls.reduce((s, l) => s + l.lot.hectares, 0)
    const cost = ls.reduce((s, l) => s + l.cost, 0)
    const harvested = ls.reduce((s, l) => s + l.harvestedKg, 0)
    const expected = ls.reduce((s, l) => s + l.expectedKg, 0)
    const revenue = ls.reduce((s, l) => s + l.estRevenue, 0)
    return { ls, ha, cost, harvested, expected, revenue }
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
    { key: 'cost', header: 'Costo', align: 'right', sort: (r) => r.cost, cell: (r) => money(r.cost), hideBelow: 'md' },
    { key: 'cha', header: 'Costo/ha', align: 'right', sort: (r) => r.costPerHa, cell: (r) => money(r.costPerHa), hideBelow: 'lg' },
    { key: 'kg', header: 'Cosechado / esperado', align: 'right', sort: (r) => r.harvestedKg, cell: (r) => <span className="whitespace-nowrap">{r.harvestedKg ? kg(r.harvestedKg) : '—'} <span className="text-muted">/ {tons(r.expectedKg)}</span></span>, hideBelow: 'lg' },
    { key: 'status', header: 'Estado', cell: (r) => <Badge tone={lotTone(r.lot.status)} dot>{r.lot.status}</Badge> },
  ]
  return (
    <div>
      <PageHeader title="Campañas" description="Seguimiento de cada campaña agrícola: superficie, costos, cosecha y resultado estimado." actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setForm({})}>Nueva campaña</Button>} />
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 mb-6">
        {db.campaigns.map((c) => {
          const x = summary(c.id)
          return (
            <button key={c.id} onClick={() => setSel(c.id)} className={cn('text-left bg-surface border rounded-xl shadow-card p-5 transition-all cursor-pointer hover:shadow-pop', sel === c.id ? 'border-brand-400 ring-2 ring-brand-400/30' : 'border-line')}>
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="size-9 rounded-lg bg-brand-50 text-brand-700 grid place-items-center"><CalendarRange className="size-4.5" /></span>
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
      {camp && s && (
        <>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[16px] font-semibold text-ink">{camp.name}</h2>
            <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => setForm({ id: camp.id })}>Editar campaña</Button>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
            <Metric label="Superficie sembrada" value={`${number(s.ha)} ha`} sub={`${s.ls.length} lotes`} />
            <Metric label="Costo total imputado" value={money(s.cost)} sub={`${money(s.ha ? s.cost / s.ha : 0)} por ha`} />
            <Metric label={s.harvested ? 'Producción cosechada' : 'Producción esperada'} value={tons(s.harvested || s.expected)} sub={s.harvested ? `Rinde prom. ${number(s.harvested / s.ha)} kg/ha` : 'Según rinde esperado'} />
            <Metric label="Resultado estimado" value={money(s.revenue - s.cost)} tone={s.revenue - s.cost >= 0 ? 'positive' : 'negative'} sub={`Ingreso est. ${moneyShort(s.revenue)}`} />
          </div>
          <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
            <Card className="xl:col-span-3 overflow-hidden">
              <CardHeader title="Lotes de la campaña" />
              <DataTable rows={s.ls.map((r) => ({ ...r, id: r.lot.id }))} columns={cols} pageSize={12} />
            </Card>
            <Card className="xl:col-span-2">
              <CardHeader title="Costo por hectárea" subtitle="Por lote" />
              <div className="px-3 pb-4">
                <BarsChart allTicks data={s.ls.map((r) => ({ key: `${r.fieldName.split(' ').pop()} ${r.lot.name.replace('Lote ', 'L')}`, v: r.costPerHa }))} xKey="key" series={[{ key: 'v', label: 'Costo/ha', color: SERIES[0] }]} height={260} />
              </div>
            </Card>
          </div>
        </>
      )}
      {form && <CampaignForm id={form.id} onClose={() => setForm(null)} />}
    </div>
  )
}
