import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BarChart3, Factory, Info, Repeat, Sprout } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { activityBreakdown, inRange, monthlySeries, periodRange, purchaseTotal, saleTotal, type Range } from '@/data/selectors'
import { lotStats } from '@/data/production'
import { Card, Delta, IconBox, KpiTile, PageHeader, StackBar, Tabs, Tip } from '@/components/ui'
import { BarsChart, EXPENSE, HBarList, INCOME, Legend, SERIES } from '@/components/charts'
import { CommercialChart } from '@/components/CommercialChart'
import { Waterfall } from '@/components/charts/money'
import { kg, money, money2, monthLabel, moneyShort, number, tons } from '@/lib/format'
import { cn, pctChange } from '@/lib/utils'
import type { DB } from '@/data/types'

/** Resumen comercial de un rango, separando producción propia y compra-venta. */
function commercial(db: DB, r: Range, ownCostPerKg: number) {
  const sales = db.sales.filter((s) => s.status !== 'Anulada' && inRange(s.date, r))
  const pur = db.purchases.filter((p) => inRange(p.date, r))
  const onionPur = pur.filter((p) => db.products.find((x) => x.id === p.productId)?.line === 'Cebolla')
  const buyKg = onionPur.reduce((a, p) => a + p.kg, 0)
  const buyCost = buyKg ? onionPur.reduce((a, p) => a + purchaseTotal(p), 0) / buyKg : 0
  const own = sales.filter((s) => s.activity === 'Producción propia')
  const resale = sales.filter((s) => s.activity === 'Reventa de cebolla')
  const sum = (xs: typeof sales) => ({ kg: xs.reduce((a, s) => a + s.kg, 0), amount: xs.reduce((a, s) => a + saleTotal(s), 0), exp: xs.reduce((a, s) => a + s.expenses, 0) })
  const o = sum(own)
  const rs = sum(resale)
  const all = sum(sales)
  return {
    sales: all.amount, kg: all.kg, count: sales.length, avgPrice: all.kg ? all.amount / all.kg : 0,
    own: { ...o, price: o.kg ? o.amount / o.kg : 0, cost: o.kg * ownCostPerKg, costKg: ownCostPerKg },
    resale: { ...rs, price: rs.kg ? rs.amount / rs.kg : 0, cost: rs.kg * buyCost, costKg: buyCost },
  }
}

export function Estadisticas() {
  const { db, idx, today } = useStore()
  const { period } = useUI()
  const { current, previous, label } = periodRange(period, today)
  const [tab, setTab] = useState<'comercial' | 'produccion' | 'finanzas'>('comercial')
  const dataStart = useMemo(() => db.movements.reduce((m, x) => (x.date < m ? x.date : m), today), [db.movements, today])
  const comparable = previous.from >= dataStart

  const stats = useMemo(() => lotStats(db, idx), [db, idx])
  const campaigns = db.campaigns.map((c) => {
    const ls = stats.filter((s) => s.lot.campaignId === c.id)
    const ha = ls.reduce((s, l) => s + l.lot.hectares, 0)
    const cost = ls.reduce((s, l) => s + l.cost, 0)
    const harvested = ls.reduce((s, l) => s + l.harvestedKg, 0)
    const expected = ls.reduce((s, l) => s + l.expectedKg, 0)
    const byCat = new Map<string, number>()
    for (const l of ls) for (const [k, v] of l.costByCategory) byCat.set(k, (byCat.get(k) ?? 0) + v)
    return { c, ha, cost, harvested, expected, prod: harvested || expected, revenue: ls.reduce((s, l) => s + l.estRevenue, 0), byCat }
  })
  const finished = campaigns.find((x) => x.c.status === 'Finalizada' && x.harvested)
  const ownCostPerKg = finished ? finished.cost / finished.harvested : 0

  const cur = useMemo(() => commercial(db, current, ownCostPerKg), [db, current, ownCostPerKg])
  const prev = useMemo(() => commercial(db, previous, ownCostPerKg), [db, previous, ownCostPerKg])
  const d = (a: number, b: number) => (comparable ? pctChange(a, b) : null)
  const series = useMemo(() => monthlySeries(db, 12, today), [db, today])

  const topClients = useMemo(() => {
    const m = new Map<string, { v: number; kg: number; n: number }>()
    for (const s of db.sales.filter((x) => x.status !== 'Anulada' && inRange(x.date, current))) { const x = m.get(s.clientId) ?? { v: 0, kg: 0, n: 0 }; x.v += saleTotal(s); x.kg += s.kg; x.n++; m.set(s.clientId, x) }
    return [...m].sort((a, b) => b[1].v - a[1].v).slice(0, 6).map(([id, x]) => ({ key: id, label: <Link to={`/clientes/${id}`} className="hover:underline">{idx.byId.client.get(id)?.name}</Link>, value: x.v, sub: `${x.n} ventas · ${tons(x.kg)}` }))
  }, [db.sales, current, idx])

  const acts = useMemo(() => activityBreakdown(db, current).sort((a, b) => b.income + b.expense - a.income - a.expense), [db, current])

  const lines = [
    { key: 'own', title: 'Producción propia', icon: <Sprout />, tone: 'positive' as const, x: cur.own, costLabel: finished ? `Costo de producción ${finished.c.name.replace('Campaña ', '')}` : 'Sin campaña cosechada' },
    { key: 'resale', title: 'Compra-venta de cebolla', icon: <Repeat />, tone: 'info' as const, x: cur.resale, costLabel: 'Costo de compra del período (con flete)' },
  ]

  return (
    <div>
      <PageHeader
        eyebrow={<><BarChart3 className="size-3.5" /> Análisis</>}
        title="Estadísticas"
        description={`Comparativas, tendencias y rentabilidad estimada · ${label.toLowerCase()}${comparable ? ' vs. período anterior' : ''}.`}
        actions={<Tabs value={tab} onChange={setTab} items={[{ value: 'comercial', label: 'Comercial' }, { value: 'produccion', label: 'Producción' }, { value: 'finanzas', label: 'Finanzas' }]} />}
      />

      {tab === 'comercial' && (
        <div className="flex flex-col gap-5 animate-fade-in">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiTile label="Facturación" value={money(cur.sales)} delta={d(cur.sales, prev.sales)} spark={series.map((s) => s.ventas)} sparkColor={SERIES[0]} foot={`${cur.count} ventas`} />
            <KpiTile label="Kilos vendidos" value={tons(cur.kg)} delta={d(cur.kg, prev.kg)} spark={series.map((s) => s.kgVendidos)} sparkColor={SERIES[1]} foot={`${kg(cur.count ? cur.kg / cur.count : 0)} por venta`} />
            <KpiTile label="Precio promedio" value={money2(cur.avgPrice)} delta={d(cur.avgPrice, prev.avgPrice)} foot="por kg, todos los productos" />
            <KpiTile label="Diferencia de reventa" value={money2(cur.resale.price - cur.resale.costKg)} tone={cur.resale.price - cur.resale.costKg >= 0 ? 'positive' : 'negative'} delta={d(cur.resale.price - cur.resale.costKg, prev.resale.price - prev.resale.costKg)} foot="precio venta − costo compra, por kg" hint="Diferencia entre el precio promedio de venta de cebolla de reventa y el costo promedio de compra de cebolla del período (incluye flete y gastos)." />
          </div>

          <div>
            <div className="flex items-center gap-2 mb-3">
              <h2 className="text-[15px] font-semibold text-ink">Producción propia vs. compra-venta</h2>
              <Tip content="Estimación: el costo de lo producido usa el costo por kg de la última campaña cosechada; el de reventa, el costo promedio de compra del período."><Info className="size-3.5 text-faint" /></Tip>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {lines.map((l) => {
                const margin = l.x.amount - l.x.cost - l.x.exp
                const pct = l.x.amount ? (margin / l.x.amount) * 100 : 0
                return (
                  <Card key={l.key} padded>
                    <div className="flex items-center gap-3 mb-4">
                      <IconBox tone={l.tone}>{l.icon}</IconBox>
                      <div className="flex-1"><div className="text-[14.5px] font-semibold text-ink">{l.title}</div><div className="text-[12px] text-muted">{l.costLabel}</div></div>
                      <div className="text-right"><div className="text-[11.5px] text-muted">Margen estimado</div><div className={cn('text-[18px] font-semibold tabular', margin >= 0 ? 'text-positive' : 'text-negative')}>{moneyShort(margin)}</div></div>
                    </div>
                    <div className="grid grid-cols-3 gap-3 text-[12px] mb-4">
                      <div><div className="text-muted">Vendido</div><div className="text-[15px] font-semibold tabular text-ink">{tons(l.x.kg)}</div></div>
                      <div><div className="text-muted">Precio / kg</div><div className="text-[15px] font-semibold tabular text-ink">{money2(l.x.price)}</div></div>
                      <div><div className="text-muted">Costo / kg</div><div className="text-[15px] font-semibold tabular text-ink">{l.x.costKg ? money2(l.x.costKg) : '—'}</div></div>
                    </div>
                    {l.x.amount > 0 ? (
                      <StackBar format={moneyShort} columns={1} height={10} segments={[
                        { label: 'Costo de la mercadería', value: l.x.cost, color: SERIES[2] },
                        { label: 'Gastos de venta (fletes)', value: l.x.exp, color: SERIES[4] },
                        { label: 'Margen', value: Math.max(0, margin), color: SERIES[0] },
                      ].filter((x) => x.value > 0)} />
                    ) : <p className="text-[13px] text-muted py-4">Sin ventas de esta línea en el período.</p>}
                    {l.x.amount > 0 && <div className="mt-3 text-[12px] text-muted">Margen sobre ventas: <b className={cn('tabular', pct >= 0 ? 'text-positive' : 'text-negative')}>{number(pct)}%</b></div>}
                  </Card>
                )
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            <Card className="xl:col-span-2 overflow-hidden"><div className="px-5 pt-5"><h3 className="text-[15px] font-semibold text-ink">Tendencias comerciales</h3><p className="text-[12.5px] text-muted">Últimos 12 meses</p></div><CommercialChart focus="ventas" /></Card>
            <Card padded><h3 className="text-[15px] font-semibold text-ink">Principales clientes</h3><p className="text-[12.5px] text-muted mb-4">{label}</p>{topClients.length ? <HBarList items={topClients} /> : <p className="text-muted text-[13px] py-8 text-center">Sin ventas en el período.</p>}</Card>
          </div>
        </div>
      )}

      {tab === 'produccion' && (
        <div className="flex flex-col gap-5 animate-fade-in">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {campaigns.map(({ c, ha, cost, harvested, prod }, i) => {
              const other = c.status === 'Finalizada' ? campaigns[i - 1] : undefined
              return (
                <Card key={c.id} padded>
                  <div className="flex items-center gap-3 mb-4">
                    <IconBox tone={c.status === 'En curso' ? 'positive' : 'neutral'}><Sprout /></IconBox>
                    <div className="flex-1"><div className="text-[15px] font-semibold text-ink">{c.name}</div><div className="text-[12px] text-muted">{c.status} · {number(ha)} ha</div></div>
                    {c.status !== 'Finalizada' && <span className="text-[11.5px] text-faint text-right">Costos acumulados y producción esperada.<br />La comparación estará disponible al cerrar la campaña.</span>}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-[12px]">
                    {[
                      { l: harvested ? 'Producción' : 'Producción esp.', v: tons(prod), a: prod, b: other?.prod },
                      { l: 'Rinde', v: `${number(ha ? prod / ha / 1000 : 0)} t/ha`, a: ha ? prod / ha : 0, b: other && other.ha ? other.prod / other.ha : undefined },
                      { l: 'Costo / ha', v: moneyShort(ha ? cost / ha : 0), a: ha ? cost / ha : 0, b: other && other.ha ? other.cost / other.ha : undefined, inv: true },
                      { l: 'Costo / kg', v: money2(prod ? cost / prod : 0), a: prod ? cost / prod : 0, b: other && other.prod ? other.cost / other.prod : undefined, inv: true },
                    ].map((m) => (
                      <div key={m.l}><div className="text-muted">{m.l}</div><div className="text-[16px] font-semibold tabular text-ink">{m.v}</div>{m.b !== undefined && <Delta className="mt-1" value={pctChange(m.a, m.b)} inverse={m.inv} />}</div>
                    ))}
                  </div>
                </Card>
              )
            })}
          </div>
          <Card padded>
            <h3 className="text-[15px] font-semibold text-ink">Costo por hectárea según categoría</h3>
            <p className="text-[12.5px] text-muted mb-3">Comparación entre campañas (los costos de la campaña en curso son acumulados a la fecha)</p>
            {(() => {
              const cats = [...new Set(campaigns.flatMap((x) => [...x.byCat.keys()]))]
              const data = cats.map((cat) => ({ key: cat, ...Object.fromEntries(campaigns.map((x) => [x.c.id, x.ha ? (x.byCat.get(cat) ?? 0) / x.ha : 0])) }))
              return (
                <>
                  <Legend className="mb-2" items={campaigns.map((x, i) => ({ label: x.c.name, color: SERIES[i] }))} />
                  <BarsChart allTicks data={data} xKey="key" xFormat={(v) => v.split(' y ')[0]} series={campaigns.map((x, i) => ({ key: x.c.id, label: x.c.name, color: SERIES[i] }))} height={260} />
                </>
              )
            })()}
          </Card>
          <p className="text-[12px] text-faint flex items-center gap-1.5"><Factory className="size-3.5" />Detalle por lote en <Link to="/produccion/costos" className="text-brand-700 hover:underline">Costos de producción</Link>.</p>
        </div>
      )}

      {tab === 'finanzas' && (
        <div className="flex flex-col gap-5 animate-fade-in">
          <Card padded>
            <h3 className="text-[15px] font-semibold text-ink">Cascada del resultado</h3>
            <p className="text-[12.5px] text-muted mb-2">{label} · de las ventas al resultado, paso a paso</p>
            <Waterfall db={db} range={current} />
          </Card>
          <Card padded>
            <h3 className="text-[15px] font-semibold text-ink">Ingresos y costos por actividad</h3>
            <p className="text-[12.5px] text-muted mb-5">{label} · movimientos de caja</p>
            <div className="flex flex-col gap-5">
              {acts.map((a) => {
                const max = Math.max(1, ...acts.map((x) => Math.max(x.income, x.expense)))
                return (
                  <div key={a.activity} className="grid grid-cols-1 md:grid-cols-[200px_1fr_140px] items-center gap-x-5 gap-y-1.5">
                    <div className="text-[13.5px] font-medium text-ink">{a.activity}</div>
                    <div className="flex flex-col gap-1">
                      {[{ v: a.income, c: INCOME, l: 'Ingresos' }, { v: a.expense, c: EXPENSE, l: 'Egresos' }].map((b) => (
                        <Tip key={b.l} className="w-full" content={`${b.l}: ${money(b.v)}`}>
                          <div className="w-full flex items-center gap-2">
                            <div className="flex-1 h-2.5 rounded-full bg-ink/[0.04] overflow-hidden"><div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${(b.v / max) * 100}%`, background: b.c }} /></div>
                            <span className="w-16 text-right text-[11.5px] text-muted tabular">{moneyShort(b.v)}</span>
                          </div>
                        </Tip>
                      ))}
                    </div>
                    <div className={cn('md:text-right text-[14px] font-semibold tabular', a.result >= 0 ? 'text-positive' : 'text-negative')}>{a.result >= 0 ? '+' : '−'} {moneyShort(Math.abs(a.result))}</div>
                  </div>
                )
              })}
            </div>
            <Legend className="mt-5" items={[{ label: 'Ingresos', color: INCOME }, { label: 'Egresos', color: EXPENSE }]} />
          </Card>
          <Card padded>
            <h3 className="text-[15px] font-semibold text-ink">Resultado de caja mensual</h3>
            <p className="text-[12.5px] text-muted mb-3">Ingresos − egresos, últimos 12 meses</p>
            <Legend className="mb-2" items={[{ label: 'Superávit', color: SERIES[0] }, { label: 'Déficit', color: SERIES[2] }]} />
            <BarsChart data={series.map((s) => ({ ...s, pos: Math.max(0, s.resultado), neg: Math.min(0, s.resultado) }))} xKey="key" xFormat={(v) => monthLabel(v)} series={[{ key: 'pos', label: 'Superávit', color: SERIES[0] }, { key: 'neg', label: 'Déficit', color: SERIES[2] }]} stacked height={250} />
          </Card>
        </div>
      )}
    </div>
  )
}
