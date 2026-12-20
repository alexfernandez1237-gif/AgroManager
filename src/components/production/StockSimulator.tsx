import { useMemo, useState } from 'react'
import { Area, AreaChart, CartesianGrid, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { FlaskConical } from 'lucide-react'
import { useStore } from '@/data/store'
import { productLabel, purchaseTotal, saleTotal, type Index } from '@/data/selectors'
import { fullLotStats } from '@/lib/analysis'
import type { DB } from '@/data/types'
import { Card, CardHeader, FilterSelect, NumberInput } from '@/components/ui'
import { ChartTooltip } from '@/components/charts/recharts'
import { addDays, kg, money, money2, moneyShort, number, plural } from '@/lib/format'
import { cn } from '@/lib/utils'
import { DOT, NEGATIVE, POSITIVE } from '@/lib/palette'

/** Costo promedio por kg: compras de los últimos 180 días o, si no hay, costo de producción propia. */
function costBasis(db: DB, idx: Index, productId: string, today: string) {
  const from = addDays(today, -180)
  const ps = db.purchases.filter((p) => p.productId === productId && p.date >= from)
  const pk = ps.reduce((s, p) => s + p.kg, 0)
  if (pk) return { value: ps.reduce((s, p) => s + purchaseTotal(p), 0) / pk, source: `promedio de ${plural(ps.length, 'compra', 'compras')} de los últimos 6 meses (con flete)` }
  const ls = fullLotStats(db, idx, today).filter((l) => l.lot.productId === productId && l.harvestedKg > 0)
  const hk = ls.reduce((s, l) => s + l.harvestedKg, 0)
  if (hk) return { value: ls.reduce((s, l) => s + l.cost, 0) / hk, source: `costo completo de producción propia (${plural(ls.length, 'lote', 'lotes')} cosechados, con arrendamiento y canon)` }
  return { value: 0, source: 'sin compras ni cosechas con costo: cargalo a mano' }
}

type Scenario = { price: number; merma: number; gastos: number; cost: number | '' }

/**
 * Simulador "¿qué pasa si…?": cuánto vale el stock de hoy y qué margen deja según el precio
 * de venta, la merma y los gastos de venta. No guarda nada: es para pensar escenarios.
 */
export function StockSimulator({ byProduct }: { byProduct: Map<string, number> }) {
  const { db, idx, today } = useStore()
  const withStock = db.products.filter((p) => (byProduct.get(p.id) ?? 0) > 0).sort((a, b) => (byProduct.get(b.id) ?? 0) - (byProduct.get(a.id) ?? 0))
  const [pid, setPid] = useState(withStock[0]?.id ?? db.products[0]?.id ?? '')
  const stockKg = byProduct.get(pid) ?? 0
  const basis = useMemo(() => costBasis(db, idx, pid, today), [db, idx, pid, today])
  const lastSale = useMemo(() => {
    const ss = db.sales.filter((s) => s.productId === pid && s.status !== 'Anulada' && s.date >= addDays(today, -60))
    const k = ss.reduce((s, x) => s + x.kg, 0)
    return k ? ss.reduce((s, x) => s + saleTotal(x), 0) / k : 0
  }, [db, pid, today])
  const base = lastSale || basis.value * 1.3 || 100
  const [state, setState] = useState<Record<string, Scenario>>({})
  const sc: Scenario = state[pid] ?? { price: Math.round(base), merma: 5, gastos: 0, cost: '' }
  const set = (patch: Partial<Scenario>) => setState((s) => ({ ...s, [pid]: { ...sc, ...patch } }))
  const cost = sc.cost === '' ? basis.value : sc.cost
  const sellKg = stockKg * (1 - sc.merma / 100)
  const margin = (price: number) => sellKg * (price - sc.gastos) - stockKg * cost
  const revenue = sellKg * sc.price
  const m = margin(sc.price)
  const breakEven = sellKg ? (stockKg * cost) / sellKg + sc.gastos : 0
  const lo = Math.max(1, Math.round(base * 0.4))
  const hi = Math.max(lo + 10, Math.round(base * 2))
  const curve = Array.from({ length: 41 }, (_, i) => { const p = lo + ((hi - lo) * i) / 40; return { p: Math.round(p), m: Math.round(margin(p)) } })
  const mx = Math.max(...curve.map((c) => c.m)), mn = Math.min(...curve.map((c) => c.m))
  const zero = mx <= 0 ? 0 : mn >= 0 ? 100 : (mx / (mx - mn)) * 100
  const marks = [lastSale ? { label: 'Últimas ventas', v: lastSale } : null].filter((x): x is { label: string; v: number } => !!x)
  const chip = 'text-[11.5px] px-2 py-0.5 rounded-full cursor-pointer tabular'

  return (
    <Card className="mb-6">
      <CardHeader title={<span className="inline-flex items-center gap-2"><FlaskConical className="size-4 text-brand-600" /> ¿Qué pasa si…? Simulador de precio</span>}
        subtitle="Mové el precio y mirá cuánto deja el stock que tenés hoy. Es sólo un escenario: no guarda nada."
        actions={<FilterSelect required label="Producto" value={pid} onChange={(v) => v && setPid(v)} options={db.products.map((p) => ({ value: p.id, label: `${productLabel(p)} · ${kg(byProduct.get(p.id) ?? 0)}` }))} />} />
      <div className="px-5 pb-5 grid grid-cols-1 lg:grid-cols-[minmax(0,340px)_1fr] gap-6">
        <div className="flex flex-col gap-4">
          <div>
            <div className="flex justify-between items-baseline text-[12.5px] text-muted mb-1"><span>Precio de venta</span><b className="text-ink text-[15px] tabular">{money(sc.price)}/kg</b></div>
            <input type="range" min={lo} max={hi} step={1} value={sc.price} onChange={(e) => set({ price: +e.target.value })} className="w-full accent-[var(--color-brand-600)] cursor-pointer" aria-label="Precio de venta por kg" />
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {marks.map((x) => <button key={x.label} type="button" onClick={() => set({ price: Math.round(x.v) })} className={cn(chip, 'bg-ink/[0.05] text-ink-2 hover:bg-ink/[0.09]')}>{x.label}: {money(x.v)}</button>)}
              {breakEven > 0 && <button type="button" onClick={() => set({ price: Math.ceil(breakEven) })} className={cn(chip, 'bg-warning-soft text-warning')}>Sin ganar ni perder: {money2(breakEven)}</button>}
            </div>
          </div>
          <div>
            <div className="flex justify-between text-[12.5px] text-muted mb-1"><span>Merma esperada</span><b className="text-ink tabular">{number(sc.merma)}%</b></div>
            <input type="range" min={0} max={30} step={1} value={sc.merma} onChange={(e) => set({ merma: +e.target.value })} className="w-full accent-[var(--color-brand-600)] cursor-pointer" aria-label="Merma esperada" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-[12.5px] text-muted flex flex-col gap-1">Gastos de venta<NumberInput value={sc.gastos || ''} onChange={(v) => set({ gastos: v === '' ? 0 : v })} prefix="$" suffix="/kg" /></label>
            <label className="text-[12.5px] text-muted flex flex-col gap-1">Costo por kg<NumberInput value={sc.cost} onChange={(v) => set({ cost: v })} prefix="$" placeholder={number(Math.round(basis.value))} /></label>
          </div>
          <p className="text-[11.5px] text-faint -mt-2">Costo usado: {sc.cost === '' ? basis.source : 'cargado a mano'}.</p>
        </div>
        <div className="min-w-0">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
            {([
              ['Stock hoy', kg(stockKg), `${kg(sellKg)} vendibles`],
              ['Te ingresarían', moneyShort(revenue), `a ${money(sc.price)}/kg`],
              ['Costo del stock', moneyShort(stockKg * cost), `${money2(cost)}/kg`],
              ['Margen', moneyShort(m), revenue ? `${number(Math.round((m / revenue) * 100))}% sobre la venta` : '—'],
            ] as const).map(([l, v, sub], i) => (
              <div key={l} className={cn('rounded-xl border p-3', i === 3 ? (m >= 0 ? 'border-positive/30 bg-positive-soft/50' : 'border-negative/30 bg-negative-soft/50') : 'border-line')}>
                <div className="text-[11.5px] text-muted">{l}</div>
                <div className={cn('text-[17px] font-semibold tabular', i === 3 ? (m >= 0 ? 'text-positive' : 'text-negative') : 'text-ink')}>{v}</div>
                <div className="text-[11px] text-faint leading-snug line-clamp-2">{sub}</div>
              </div>
            ))}
          </div>
          <ResponsiveContainer width="100%" height={180}>
            <AreaChart data={curve} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="simfill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={POSITIVE} stopOpacity={0.28} />
                  <stop offset={`${zero}%`} stopColor={POSITIVE} stopOpacity={0.04} />
                  <stop offset={`${zero}%`} stopColor={NEGATIVE} stopOpacity={0.04} />
                  <stop offset="100%" stopColor={NEGATIVE} stopOpacity={0.24} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--color-line)" />
              <XAxis dataKey="p" type="number" domain={[lo, hi]} tickFormatter={(v) => `$${number(v)}`} tick={{ fontSize: 11, fill: 'var(--color-faint)' }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={moneyShort} width={64} tick={{ fontSize: 11, fill: 'var(--color-faint)' }} axisLine={false} tickLine={false} />
              <Tooltip content={<ChartTooltip labelFormat={(v) => `Precio ${money(Number(v))}/kg`} />} />
              <ReferenceLine y={0} stroke="var(--color-muted)" strokeDasharray="3 3" />
              <Area type="linear" dataKey="m" name="Margen" stroke={POSITIVE} strokeWidth={2} fill="url(#simfill)" isAnimationActive={false} />
              <ReferenceDot x={sc.price} y={Math.round(m)} r={5} fill={m >= 0 ? POSITIVE : NEGATIVE} stroke={DOT} strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </Card>
  )
}
