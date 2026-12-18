import { useMemo, useState } from 'react'
import { useStore } from '@/data/store'
import { monthlySeries, productLabel, purchaseTotal, saleTotal } from '@/data/selectors'
import { FilterSelect, Tabs } from '@/components/ui'
import { BarsChart, Legend, LinesChart, MirrorBars, SERIES } from '@/components/charts'
import { kg, money2, monthLabel, moneyShort, number } from '@/lib/format'

/** Comparación visual de compras y ventas: kilos, precio por kg e importes. */
export function CommercialChart({ focus, onMonth }: { focus: 'ventas' | 'compras'; onMonth?: (month: string, which: 'ventas' | 'compras') => void }) {
  const { db, today } = useStore()
  const [tab, setTab] = useState<'kilos' | 'precio' | 'importe'>('kilos')
  // Producto por defecto para el precio: el más vendido (no un id de la demo).
  const top = useMemo(() => {
    const kgBy = new Map<string, number>()
    for (const s of db.sales) if (s.status !== 'Anulada') kgBy.set(s.productId, (kgBy.get(s.productId) ?? 0) + s.kg)
    return [...kgBy].sort((a, b) => b[1] - a[1])[0]?.[0] ?? db.products[0]?.id ?? ''
  }, [db.sales, db.products])
  const [prodSel, setProd] = useState('')
  const prod = prodSel && db.products.some((p) => p.id === prodSel) ? prodSel : top
  const series = useMemo(() => monthlySeries(db, 12, today), [db, today])

  const prices = useMemo(() => series.map(({ key }) => {
    const ss = db.sales.filter((s) => s.productId === prod && s.status !== 'Anulada' && s.date.startsWith(key))
    const ps = db.purchases.filter((p) => p.productId === prod && p.date.startsWith(key))
    const skg = ss.reduce((a, s) => a + s.kg, 0)
    const pkg = ps.reduce((a, p) => a + p.kg, 0)
    return {
      key,
      venta: skg ? ss.reduce((a, s) => a + saleTotal(s), 0) / skg : null,
      compra: pkg ? ps.reduce((a, p) => a + purchaseTotal(p), 0) / pkg : null,
    }
  }), [db, prod, series])

  const amounts = useMemo(() => series.map(({ key }) => {
    const ss = db.sales.filter((s) => s.status !== 'Anulada' && s.date.startsWith(key))
    return {
      key,
      propia: ss.filter((s) => s.activity === 'Producción propia').reduce((a, s) => a + saleTotal(s), 0),
      reventa: ss.filter((s) => s.activity === 'Reventa de cebolla').reduce((a, s) => a + saleTotal(s), 0),
      otros: ss.filter((s) => s.activity !== 'Producción propia' && s.activity !== 'Reventa de cebolla').reduce((a, s) => a + saleTotal(s), 0),
      compras: db.purchases.filter((p) => p.date.startsWith(key)).reduce((a, p) => a + purchaseTotal(p), 0),
    }
  }), [db, series])

  const up = focus === 'ventas' ? { key: 'kgVendidos', label: 'Vendido', color: SERIES[0] } : { key: 'kgComprados', label: 'Comprado', color: SERIES[1] }
  const down = focus === 'ventas' ? { key: 'kgComprados', label: 'Comprado', color: SERIES[1] } : { key: 'kgVendidos', label: 'Vendido', color: SERIES[0] }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4">
        <Tabs value={tab} onChange={setTab} items={[{ value: 'kilos', label: 'Kilos' }, { value: 'precio', label: 'Precio por kg' }, { value: 'importe', label: 'Importes' }]} />
        {tab === 'precio' && <FilterSelect label="Producto" value={prod} onChange={(v) => setProd(v)} options={db.products.map((p) => ({ value: p.id, label: productLabel(p) }))} />}
      </div>
      <div className="px-5 mt-3">
        {tab === 'kilos' && <Legend items={[{ label: `${up.label} (arriba)`, color: up.color }, { label: `${down.label} (abajo)`, color: down.color }]} />}
        {onMonth && tab !== 'precio' && <p className="text-[11.5px] text-faint mt-1">Tocá una barra para ver las operaciones de ese mes.</p>}
        {tab === 'precio' && <Legend items={[{ label: 'Precio de venta', color: SERIES[0] }, { label: 'Costo de compra (con flete)', color: SERIES[1] }]} />}
        {tab === 'importe' && (focus === 'ventas'
          ? <Legend items={[{ label: 'Producción propia', color: SERIES[0] }, { label: 'Reventa', color: SERIES[1] }, { label: 'Otros', color: SERIES[2] }]} />
          : <Legend items={[{ label: 'Compras (incluye flete y gastos)', color: SERIES[1] }]} />)}
      </div>
      <div className="px-2 pb-3 pt-1">
        {tab === 'kilos' && <MirrorBars data={series} xKey="key" xFormat={(v) => monthLabel(v)} up={up} down={down} yFormat={(v) => `${number(v / 1000)} t`} valueFormat={kg} height={300} onBarClick={onMonth ? (r, w) => onMonth(r.key, (w === 'up') === (focus === 'ventas') ? 'ventas' : 'compras') : undefined} />}
        {tab === 'precio' && <LinesChart data={prices} xKey="key" xFormat={(v) => monthLabel(v)} yFormat={(v) => `$\u00a0${number(v)}`} valueFormat={money2} series={[{ key: 'venta', label: 'Venta', color: SERIES[0] }, { key: 'compra', label: 'Compra', color: SERIES[1], dashed: true }]} height={300} />}
        {tab === 'importe' && (focus === 'ventas'
          ? <BarsChart stacked data={amounts} xKey="key" xFormat={(v) => monthLabel(v)} yFormat={moneyShort} series={[{ key: 'propia', label: 'Producción propia', color: SERIES[0] }, { key: 'reventa', label: 'Reventa', color: SERIES[1] }, { key: 'otros', label: 'Otros', color: SERIES[2] }]} height={300} onBarClick={onMonth ? (r) => onMonth(r.key, 'ventas') : undefined} />
          : <BarsChart data={amounts} xKey="key" xFormat={(v) => monthLabel(v)} yFormat={moneyShort} series={[{ key: 'compras', label: 'Compras', color: SERIES[1] }]} height={250} />)}
      </div>
    </div>
  )
}
