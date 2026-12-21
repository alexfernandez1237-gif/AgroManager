import { useMemo, useState } from 'react'
import { Plus, Target, X } from 'lucide-react'
import { useStore } from '@/data/store'
import type { LotStats } from '@/data/production'
import type { Campaign } from '@/data/types'
import { Button, Card, CardHeader, NumberInput, Select } from '@/components/ui'
import { FitValue } from '@/components/ui/FitValue'
import { money, moneyShort } from '@/lib/format'
import { cn } from '@/lib/utils'

const LABOR = 'Mano de obra y cuadrillas'
/** Rubros que ya entran completos al empezar la campaña (lo pactado): no se extrapolan al proyectar. */
const FIXED = /^(Arrendamiento|Canon de riego)/

/**
 * Presupuesto vs. gastado por rubro para una campaña. El gasto sale de los costos
 * imputados a sus lotes (gastos con lote + jornales). La proyección al cierre
 * extrapola el ritmo de gasto según el avance del calendario de la campaña (salvo arrendamiento y canon,
 * que ya entran completos).
 */
export function CampaignBudget({ camp, lots, progress }: { camp: Campaign; lots: LotStats[]; progress: number }) {
  const { db, update } = useStore()
  const [adding, setAdding] = useState('')
  const budget = camp.budget ?? {}
  const spent = useMemo(() => {
    const m = new Map<string, number>()
    for (const l of lots) for (const [k, v] of l.costByCategory) m.set(k, (m.get(k) ?? 0) + v)
    return m
  }, [lots])
  const rubros = [...new Set([...Object.keys(budget), ...spent.keys()])].sort((a, b) => (spent.get(b) ?? 0) - (spent.get(a) ?? 0))
  const options = [...new Set([LABOR, ...db.categories.filter((c) => c.type === 'egreso').map((c) => c.name)])].filter((n) => !rubros.includes(n))
  const set = (k: string, v: number | null) => {
    const next = { ...budget }
    if (v === null) delete next[k]
    else next[k] = v
    update('campaigns', camp.id, { budget: next })
  }
  // Si hay rubros presupuestados, se compara sólo contra esos; si no, se muestra el total gastado.
  const budgeted = rubros.filter((k) => (budget[k] ?? 0) > 0)
  const totB = budgeted.reduce((s, k) => s + budget[k], 0)
  const totAll = rubros.reduce((s, k) => s + (spent.get(k) ?? 0), 0)
  const totS = totB ? budgeted.reduce((s, k) => s + (spent.get(k) ?? 0), 0) : totAll
  const canProject = camp.status === 'En curso' && progress >= 10 && progress < 100
  const fixed = (totB ? budgeted : rubros).filter((k) => FIXED.test(k)).reduce((t, k) => t + (spent.get(k) ?? 0), 0)
  const proj = canProject ? fixed + (totS - fixed) / (progress / 100) : null
  const bar = (b: number, s: number) => {
    if (!b) return null
    const pct = (s / b) * 100
    const tone = pct > 100 ? 'bg-negative' : pct > 85 ? 'bg-warning' : 'bg-brand-500'
    return (
      <div className="relative h-2 rounded-full bg-ink/[0.06] overflow-hidden">
        <div className={cn('absolute inset-y-0 left-0 rounded-full transition-[width] duration-700', tone)} style={{ width: `${Math.min(100, pct)}%` }} />
        {canProject && <span className="absolute inset-y-0 w-px bg-ink/50" style={{ left: `${Math.min(100, progress)}%` }} title="Avance de la campaña" />}
      </div>
    )
  }
  return (
    <Card className="mb-5">
      <CardHeader title={<span className="inline-flex items-center gap-2"><Target className="size-4 text-brand-600" /> Presupuesto vs. costo imputado</span>}
        subtitle={canProject ? `La campaña lleva ${Math.round(progress)}% del calendario; la rayita marca dónde deberías estar.` : 'Cargá cuánto pensás gastar en cada rubro y compará con lo imputado a los lotes.'} />
      <div className="px-5 pb-5">
        <div className="grid grid-cols-3 gap-3 mb-4 text-[12px] text-muted [&>div]:min-w-0">
          <div><div>Presupuestado</div><div className="text-[16px] font-semibold text-ink tabular">{totB ? <FitValue value={money(totB)} /> : '—'}</div></div>
          <div><div>{totB && budgeted.length < rubros.length ? 'Imputado en esos rubros' : 'Imputado'}</div><div className={cn('text-[16px] font-semibold tabular', totB && totS > totB ? 'text-negative' : 'text-ink')}><FitValue value={money(totS)} /></div>{totB > 0 && <div className="text-faint">{Math.round((totS / totB) * 100)}% del presupuesto{budgeted.length < rubros.length ? ` · total ${moneyShort(totAll)}` : ''}</div>}</div>
          <div><div>Proyección al cierre</div><div className={cn('text-[16px] font-semibold tabular', proj && totB && proj > totB ? 'text-warning' : 'text-ink')}>{proj ? <FitValue value={money(proj)} /> : '—'}</div>{proj && totB > 0 && <div className={proj > totB ? 'text-warning' : 'text-positive'}>{proj > totB ? `se pasaría ${moneyShort(proj - totB)}` : `sobrarían ${moneyShort(totB - proj)}`}</div>}</div>
        </div>
        <div className="flex flex-col divide-y divide-line/70">
          {rubros.map((k) => {
            const b = budget[k] ?? 0, s = spent.get(k) ?? 0
            return (
              <div key={k} className="grid grid-cols-[1fr_auto] sm:grid-cols-[minmax(0,1.3fr)_150px_minmax(0,1.5fr)_28px] items-center gap-x-3 gap-y-1.5 py-2.5">
                <div className="text-[13px] text-ink truncate">{k}</div>
                <div className="sm:order-none order-3 col-span-2 sm:col-span-1"><NumberInput value={b || ''} onChange={(v) => set(k, v === '' ? 0 : v)} prefix="$" placeholder="Sin presupuesto" /></div>
                <div className="col-span-2 sm:col-span-1 order-4 sm:order-none">
                  {bar(b, s)}
                  <div className="flex justify-between text-[11.5px] mt-1 text-muted tabular"><span>{money(s)} imputado</span><span className={cn(b > 0 && s > b && 'text-negative font-medium')}>{b ? (s > b ? `excedido ${moneyShort(s - b)}` : `quedan ${moneyShort(b - s)}`) : ''}</span></div>
                </div>
                <button type="button" onClick={() => set(k, null)} disabled={!(k in budget)} aria-label={`Quitar presupuesto de ${k}`} className="row-start-1 col-start-2 sm:row-auto sm:col-auto size-7 grid place-items-center rounded-full text-faint hover:text-ink hover:bg-ink/[0.05] disabled:opacity-0 cursor-pointer"><X className="size-3.5" /></button>
              </div>
            )
          })}
        </div>
        {options.length > 0 && (
          <div className="flex gap-2 mt-3 max-w-md">
            <Select aria-label="Agregar rubro" value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="Agregar rubro…">{options.map((o) => <option key={o} value={o}>{o}</option>)}</Select>
            <Button size="sm" icon={<Plus className="size-3.5" />} disabled={!adding} onClick={() => { set(adding, 0); setAdding('') }}>Agregar</Button>
          </div>
        )}
      </div>
    </Card>
  )
}
