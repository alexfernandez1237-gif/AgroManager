import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { useStore } from '@/data/store'
import { lotStats, ownAvgPrice } from '@/data/production'
import { Button, Card, CardHeader, Metric, PageHeader, Tabs } from '@/components/ui'
import { BarsChart, Donut, Legend, SERIES, OTHER } from '@/components/charts'
import { kg, money, money2, moneyShort, number, tons } from '@/lib/format'
import { cn, downloadFile, toCSV } from '@/lib/utils'
import { productLabel } from '@/data/selectors'

export function Costos() {
  const { db, idx } = useStore()
  const [camp, setCamp] = useState(db.campaigns.find((c) => c.status === 'Finalizada')?.id ?? db.campaigns[0]?.id ?? '')
  const all = useMemo(() => lotStats(db, idx), [db, idx])
  const ls = all.filter((s) => s.lot.campaignId === camp)
  const cats = useMemo(() => {
    const m = new Map<string, number>()
    for (const s of ls) for (const [k, v] of s.costByCategory) m.set(k, (m.get(k) ?? 0) + v)
    return [...m.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
  }, [ls])
  const topCats = cats.slice(0, 5).map((c) => c.name)
  const chart = ls.map((s) => {
    const row: Record<string, string | number> = { key: `${s.fieldName} · ${s.lot.name.replace('Lote ', 'L')}` }
    let other = 0
    for (const [k, v] of s.costByCategory) { if (topCats.includes(k)) row[k] = v / s.lot.hectares; else other += v / s.lot.hectares }
    row['Otros'] = other
    return row
  })
  const ha = ls.reduce((s, l) => s + l.lot.hectares, 0)
  const cost = ls.reduce((s, l) => s + l.cost, 0)
  const harvested = ls.reduce((s, l) => s + l.harvestedKg, 0)
  const expected = ls.reduce((s, l) => s + l.expectedKg, 0)
  const prices = ownAvgPrice(db)
  const finished = harvested > 0

  return (
    <div>
      <PageHeader
        title="Costos de producción"
        description="Costos directos imputados a cada lote (insumos, labores, riego y jornales) y rendimientos obtenidos."
        actions={<Button icon={<Download className="size-4" />} onClick={() => downloadFile('costos_por_lote.csv', toCSV(ls.map((s) => ({ Lote: `${s.fieldName} ${s.lot.name}`, Cultivo: s.productName, Ha: s.lot.hectares, 'Costo total': Math.round(s.cost), 'Costo/ha': Math.round(s.costPerHa), 'Kg cosechados': s.harvestedKg, 'Rinde kg/ha': Math.round(s.yieldKgHa), 'Costo/kg': Math.round(s.costPerKg * 100) / 100, ...Object.fromEntries([...s.costByCategory].map(([k, v]) => [k, Math.round(v)])) }))))}>Exportar</Button>}
      />
      <Tabs className="mb-5" value={camp} onChange={setCamp} items={db.campaigns.map((c) => ({ value: c.id, label: c.name }))} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Metric label="Costo total" value={money(cost)} sub={`${ls.length} lotes · ${number(ha)} ha`} />
        <Metric label="Costo promedio por ha" value={money(ha ? cost / ha : 0)} />
        <Metric label={finished ? 'Costo por kg producido' : 'Costo por kg (esperado)'} value={money2(finished ? cost / harvested : expected ? cost / expected : 0)} sub={finished ? `${tons(harvested)} cosechadas` : `${tons(expected)} esperadas`} />
        <Metric label="Rinde promedio" value={finished ? `${number(harvested / ha)} kg/ha` : '—'} sub={finished ? `vs. ${number(expected / ha)} esperado` : 'Campaña sin cosecha'} tone={finished && harvested >= expected ? 'positive' : undefined} />
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6 mb-6">
        <Card className="xl:col-span-3">
          <CardHeader title="Costo por hectárea y por lote" subtitle="Composición por categoría · pesos por hectárea" />
          <Legend className="px-5 mb-2" items={[...topCats, 'Otros'].map((c, i) => ({ label: c, color: c === 'Otros' ? OTHER : SERIES[i] }))} />
          <div className="px-3 pb-4">
            <BarsChart allTicks stacked data={chart} xKey="key" series={[...topCats, 'Otros'].map((c, i) => ({ key: c, label: c, color: c === 'Otros' ? OTHER : SERIES[i] }))} height={280} />
          </div>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader title="Distribución de costos" subtitle="Total de la campaña" />
          <div className="px-5 pb-5">{cats.length ? <Donut stacked data={cats} height={170} /> : <p className="text-muted text-[13px] text-center py-10">Sin costos imputados.</p>}</div>
        </Card>
      </div>
      <Card className="overflow-hidden">
        <CardHeader title="Rendimientos y rentabilidad por lote" subtitle="Ingreso estimado = kg cosechados (o esperados) × precio promedio de venta de producción propia" />
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="bg-subtle text-[11.5px] uppercase tracking-[0.04em] text-muted">
                {['Lote', 'Cultivo', 'Ha', 'Costo/ha', 'Rinde kg/ha', 'Cumplimiento', 'Costo/kg', 'Precio venta/kg', 'Margen estimado'].map((h, i) => (
                  <th key={h} className={cn('font-medium px-4 py-2.5 border-b border-line whitespace-nowrap', i > 1 ? 'text-right' : 'text-left', (i === 1 || i === 7) && 'hidden lg:table-cell')}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ls.map((s) => {
                const pct = s.harvestedKg ? (s.yieldKgHa / s.lot.expectedYieldKgHa) * 100 : null
                const price = prices.get(s.lot.productId) ?? 0
                return (
                  <tr key={s.lot.id} className="hover:bg-subtle">
                    <td className="px-4 py-3 border-b border-line/70 font-medium text-ink whitespace-nowrap">{s.fieldName} · {s.lot.name}</td>
                    <td className="px-4 py-3 border-b border-line/70 hidden lg:table-cell whitespace-nowrap">{productLabel(idx.byId.product.get(s.lot.productId))}</td>
                    <td className="px-4 py-3 border-b border-line/70 text-right tabular">{s.lot.hectares}</td>
                    <td className="px-4 py-3 border-b border-line/70 text-right tabular whitespace-nowrap">{money(s.costPerHa)}</td>
                    <td className="px-4 py-3 border-b border-line/70 text-right tabular">{s.harvestedKg ? number(s.yieldKgHa) : <span className="text-faint">{number(s.lot.expectedYieldKgHa)} esp.</span>}</td>
                    <td className={cn('px-4 py-3 border-b border-line/70 text-right tabular', pct !== null && (pct >= 100 ? 'text-positive' : 'text-warning'))}>{pct !== null ? `${number(pct)}%` : '—'}</td>
                    <td className="px-4 py-3 border-b border-line/70 text-right tabular whitespace-nowrap">{money2(s.costPerKg)}</td>
                    <td className="px-4 py-3 border-b border-line/70 text-right tabular hidden lg:table-cell whitespace-nowrap">{price ? money2(price) : '—'}</td>
                    <td className={cn('px-4 py-3 border-b border-line/70 text-right tabular font-medium whitespace-nowrap', s.margin >= 0 ? 'text-positive' : 'text-negative')}>{moneyShort(s.margin)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="px-5 py-3 text-[12px] text-muted">Total cosechado en la campaña: {kg(harvested)}. Los jornales se imputan por lo devengado aunque estén pendientes de pago.</p>
      </Card>
    </div>
  )
}
