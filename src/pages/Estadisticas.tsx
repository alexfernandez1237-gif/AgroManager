import { useMemo, useState } from 'react'
import { useStore } from '@/data/store'
import { monthlySeries, productLabel, purchaseTotal, saleTotal } from '@/data/selectors'
import { Card, CardHeader, FilterSelect, Metric, PageHeader } from '@/components/ui'
import { BarsChart, HBarList, Legend, LinesChart, SERIES } from '@/components/charts'
import { kg, money, money2, monthLabel, number, tons } from '@/lib/format'

export function Estadisticas() {
  const { db, idx, today } = useStore()
  const [prod, setProd] = useState('p-val')
  const series = useMemo(() => monthlySeries(db, 12, today), [db, today])
  const keys = series.map((s) => s.key)

  const prices = useMemo(() => keys.map((k) => {
    const ss = db.sales.filter((s) => s.productId === prod && s.status !== 'Anulada' && s.date.startsWith(k))
    const ps = db.purchases.filter((p) => p.productId === prod && p.date.startsWith(k))
    const skg = ss.reduce((a, s) => a + s.kg, 0), pkg = ps.reduce((a, p) => a + p.kg, 0)
    return { key: k, venta: skg ? ss.reduce((a, s) => a + saleTotal(s), 0) / skg : null, compra: pkg ? ps.reduce((a, p) => a + p.kg * p.pricePerKg, 0) / pkg : null }
  }), [db, prod, keys])

  const lastYear = db.sales.filter((s) => s.status !== 'Anulada' && s.date >= keys[0])
  const topClients = useMemo(() => {
    const m = new Map<string, { v: number; kg: number; n: number }>()
    for (const s of lastYear) { const x = m.get(s.clientId) ?? { v: 0, kg: 0, n: 0 }; x.v += saleTotal(s); x.kg += s.kg; x.n++; m.set(s.clientId, x) }
    return [...m].sort((a, b) => b[1].v - a[1].v).slice(0, 6).map(([id, x]) => ({ key: id, label: idx.byId.client.get(id)?.name ?? '', value: x.v, sub: `${x.n} ventas · ${tons(x.kg)}` }))
  }, [lastYear, idx])
  const totalSales = lastYear.reduce((a, s) => a + saleTotal(s), 0)
  const totalKg = lastYear.reduce((a, s) => a + s.kg, 0)
  const resale = db.sales.filter((s) => s.activity === 'Reventa de cebolla' && s.status !== 'Anulada' && s.date >= keys[0])
  const resaleKg = resale.reduce((a, s) => a + s.kg, 0)
  const resaleRev = resale.reduce((a, s) => a + saleTotal(s), 0)
  const onionPurch = db.purchases.filter((p) => idx.byId.product.get(p.productId)?.line === 'Cebolla' && p.date >= keys[0])
  const purchCostKg = onionPurch.reduce((a, p) => a + purchaseTotal(p), 0) / Math.max(1, onionPurch.reduce((a, p) => a + p.kg, 0))

  return (
    <div>
      <PageHeader title="Estadísticas" description="Tendencias de precios, volúmenes y clientes de los últimos 12 meses." />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Metric label="Facturación 12 meses" value={money(totalSales)} sub={`${lastYear.length} ventas`} />
        <Metric label="Volumen vendido" value={tons(totalKg)} sub={`${number(totalKg / 12 / 1000)} t por mes promedio`} />
        <Metric label="Ticket promedio" value={money(lastYear.length ? totalSales / lastYear.length : 0)} sub={`${kg(lastYear.length ? totalKg / lastYear.length : 0)} por venta`} />
        <Metric label="Margen bruto reventa / kg" value={money2(resaleKg ? resaleRev / resaleKg - purchCostKg : 0)} sub="Precio venta − costo compra (con flete)" tone="positive" />
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 mb-6">
        <Card>
          <CardHeader title="Precio promedio por kg" subtitle="Compra vs. venta, por mes" actions={<FilterSelect label="Producto" value={prod} onChange={(v) => setProd(v || 'p-val')} options={db.products.map((p) => ({ value: p.id, label: productLabel(p) }))} />} />
          <div className="px-5 -mt-1 mb-1"><Legend items={[{ label: 'Venta', color: SERIES[0] }, { label: 'Compra', color: SERIES[1] }]} /></div>
          <div className="px-3 pb-4">
            <LinesChart data={prices} xKey="key" xFormat={(v) => monthLabel(v)} yFormat={(v) => `$ ${number(v)}`} valueFormat={money2} series={[{ key: 'venta', label: 'Venta', color: SERIES[0] }, { key: 'compra', label: 'Compra', color: SERIES[1], dashed: true }]} height={250} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Kilogramos vendidos y comprados" subtitle="Por mes" actions={<Legend items={[{ label: 'Vendidos', color: SERIES[0] }, { label: 'Comprados', color: SERIES[1] }]} />} />
          <div className="px-3 pb-4">
            <BarsChart data={series} xKey="key" xFormat={(v) => monthLabel(v)} yFormat={(v) => `${number(v / 1000)} t`} valueFormat={kg} series={[{ key: 'kgVendidos', label: 'Vendidos', color: SERIES[0] }, { key: 'kgComprados', label: 'Comprados', color: SERIES[1] }]} height={250} />
          </div>
        </Card>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <Card>
          <CardHeader title="Principales clientes" subtitle="Facturación últimos 12 meses" />
          <div className="px-5 pb-5"><HBarList items={topClients} /></div>
        </Card>
        <Card>
          <CardHeader title="Resultado de caja mensual" subtitle="Ingresos − egresos" />
          <div className="px-3 pb-4">
            <BarsChart data={series.map((s) => ({ ...s, pos: Math.max(0, s.resultado), neg: Math.min(0, s.resultado) }))} xKey="key" xFormat={(v) => monthLabel(v)} series={[{ key: 'pos', label: 'Superávit', color: SERIES[0] }, { key: 'neg', label: 'Déficit', color: SERIES[2] }]} stacked height={250} />
          </div>
        </Card>
      </div>
    </div>
  )
}
