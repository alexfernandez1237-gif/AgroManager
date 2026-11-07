import { useMemo, useState } from 'react'
import { AlertTriangle, ArrowDownToLine, ArrowUpFromLine, Boxes, Download, PackageCheck, SlidersHorizontal, Warehouse } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { inRange, periodRange, productLabel, stockAt, stockByProduct, stockLevels, stockMoves, type StockMove } from '@/data/selectors'
import {
  Badge, Button, Card, CardHeader, DataTable, Field, FilterSelect, Input, Metric, Modal, NumberInput, PageHeader, Progress, SearchInput, Select,
  Tabs, Toolbar, useToast, type Column,
} from '@/components/ui'
import { BarsChart, Legend, SERIES } from '@/components/charts'
import { date, kg, number, tons } from '@/lib/format'
import { cn, downloadFile, matches, toCSV, uid } from '@/lib/utils'
import { useForm, num, required } from '@/lib/useForm'

function AdjustmentForm({ onClose }: { onClose: () => void }) {
  const { db, insert, today } = useStore()
  const toast = useToast()
  const levels = useMemo(() => stockLevels(db), [db])
  const f = useForm({ productId: db.products[0]?.id ?? '', locationId: db.locations[0]?.id ?? '', direction: 'out' as 'in' | 'out', kg: '' as number | '', reason: '', date: today })
  const v = f.values
  const available = stockAt(levels, v.productId, v.locationId)
  const save = () => {
    const ok = f.validate({
      kg: (x) => (num(x) <= 0 ? 'Ingresá una cantidad mayor a cero' : v.direction === 'out' && num(x) > available ? `No podés descontar más de ${kg(available)}` : undefined),
      reason: required('El motivo'),
    })
    if (!ok) return
    insert('adjustments', { id: uid('aj-'), date: v.date, productId: v.productId, locationId: v.locationId, kg: v.direction === 'in' ? num(v.kg) : -num(v.kg), reason: v.reason.trim() })
    toast({ tone: 'success', title: 'Ajuste de stock registrado', description: `${v.direction === 'in' ? '+' : '−'}${kg(num(v.kg))} · ${productLabel(db.products.find((p) => p.id === v.productId))}` })
    onClose()
  }
  return (
    <Modal open onClose={onClose} title="Ajuste de stock" description="Registrá mermas, descartes o diferencias de inventario." icon={<SlidersHorizontal className="size-4.5" />}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save}>Registrar ajuste</Button></>}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Producto"><Select value={v.productId} onChange={(e) => f.set('productId', e.target.value)}>{db.products.map((p) => <option key={p.id} value={p.id}>{productLabel(p)}</option>)}</Select></Field>
        <Field label="Ubicación" hint={`Disponible: ${kg(available)}`}><Select value={v.locationId} onChange={(e) => f.set('locationId', e.target.value)}>{db.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
        <Field label="Tipo de ajuste">
          <Tabs value={v.direction} onChange={(x) => f.set('direction', x)} items={[{ value: 'out', label: 'Salida (merma)' }, { value: 'in', label: 'Entrada' }]} />
        </Field>
        <Field label="Cantidad" required error={f.errors.kg}><NumberInput value={v.kg} onChange={(x) => f.set('kg', x)} suffix="kg" invalid={!!f.errors.kg} /></Field>
        <Field label="Fecha"><Input type="date" value={v.date} max={today} onChange={(e) => f.set('date', e.target.value)} /></Field>
        <Field label="Motivo" required error={f.errors.reason}><Input value={v.reason} onChange={(e) => f.set('reason', e.target.value)} placeholder="Ej.: Descarte por podredumbre" invalid={!!f.errors.reason} /></Field>
      </div>
    </Modal>
  )
}

export function Stock() {
  const { db, idx, today } = useStore()
  const { period, open } = useUI()
  const { current, label } = periodRange(period === 'all' ? '12m' : period, today)
  const [tab, setTab] = useState<'productos' | 'ubicaciones' | 'movimientos'>('productos')
  const [adjust, setAdjust] = useState(false)
  const [q, setQ] = useState('')
  const [prod, setProd] = useState('')
  const [loc, setLoc] = useState('')
  const [kind, setKind] = useState('')

  const levels = useMemo(() => stockLevels(db), [db])
  const byProduct = useMemo(() => stockByProduct(levels), [levels])
  const moves = useMemo(() => stockMoves(db, idx), [db, idx])
  const total = [...byProduct.values()].reduce((s, v) => s + v, 0)
  const periodMoves = moves.filter((m) => inRange(m.date, current))
  const entries = periodMoves.filter((m) => m.direction === 'Entrada').reduce((s, m) => s + m.kg, 0)
  const exits = periodMoves.filter((m) => m.direction === 'Salida').reduce((s, m) => s + m.kg, 0)
  const low = db.products.filter((p) => (byProduct.get(p.id) ?? 0) < p.minStockKg)

  const chartData = db.products.map((p) => {
    const row: Record<string, string | number> = { key: p.name === 'Cebolla' ? `Cebolla ${p.variety.split(' ')[0].toLowerCase()}` : p.name }
    for (const l of db.locations) row[l.id] = Math.max(0, stockAt(levels, p.id, l.id))
    return row
  })

  const moveRows = moves.filter((m) => (!prod || m.productId === prod) && (!loc || m.locationId === loc) && (!kind || m.kind === kind) && matches(q, m.ref, m.detail, productLabel(idx.byId.product.get(m.productId))))
  const moveCols: Column<StockMove>[] = [
    { key: 'date', header: 'Fecha', sort: (m) => m.date, cell: (m) => <span className="text-muted whitespace-nowrap">{date(m.date)}</span> },
    { key: 'kind', header: 'Tipo', sort: (m) => m.kind, cell: (m) => <Badge tone={m.kind === 'Venta' ? 'brand' : m.kind === 'Compra' ? 'info' : m.kind === 'Cosecha' ? 'positive' : 'neutral'}>{m.kind}</Badge> },
    { key: 'ref', header: 'Referencia', cell: (m) => <div className="min-w-[180px]"><div className="text-ink font-medium">{m.ref}</div><div className="text-[12px] text-muted line-clamp-1">{m.detail}</div></div> },
    { key: 'product', header: 'Producto', sort: (m) => productLabel(idx.byId.product.get(m.productId)), cell: (m) => <span className="whitespace-nowrap">{productLabel(idx.byId.product.get(m.productId))}</span> },
    { key: 'loc', header: 'Ubicación', cell: (m) => <span className="whitespace-nowrap text-muted">{idx.byId.location.get(m.locationId)?.name}</span>, hideBelow: 'lg' },
    { key: 'kg', header: 'Cantidad', align: 'right', sort: (m) => (m.direction === 'Entrada' ? m.kg : -m.kg), cell: (m) => <span className={cn('font-medium whitespace-nowrap', m.direction === 'Entrada' ? 'text-positive' : 'text-ink')}>{m.direction === 'Entrada' ? '+' : '−'} {kg(m.kg)}</span> },
  ]

  return (
    <div>
      <PageHeader
        title="Stock"
        description="El stock se calcula automáticamente: cosechas + compras − ventas ± ajustes."
        actions={
          <>
            <Button icon={<Download className="size-4" />} onClick={() => downloadFile('stock.csv', toCSV(db.products.flatMap((p) => db.locations.map((l) => ({ Producto: p.name, Variedad: p.variety, Ubicación: l.name, Kg: Math.round(stockAt(levels, p.id, l.id)) }))).filter((r) => r.Kg !== 0)))}>Exportar</Button>
            <Button icon={<SlidersHorizontal className="size-4" />} onClick={() => setAdjust(true)}>Ajuste de stock</Button>
          </>
        }
      />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Metric icon={<Boxes />} label="Stock total disponible" value={tons(total)} sub={`${number(total)} kg en ${db.locations.length} ubicaciones`} />
        <Metric icon={<ArrowDownToLine />} label={`Entradas · ${label.toLowerCase()}`} value={tons(entries)} sub="Cosechas, compras y ajustes" tone="positive" />
        <Metric icon={<ArrowUpFromLine />} label={`Salidas · ${label.toLowerCase()}`} value={tons(exits)} sub="Ventas y mermas" />
        <Metric icon={<AlertTriangle />} label="Productos bajo mínimo" value={low.length} tone={low.length ? 'warning' : undefined} sub={low.length ? low.map((p) => p.variety).join(', ') : 'Todo en orden'} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6 mb-6">
        <Card className="xl:col-span-3">
          <CardHeader title="Mercadería disponible por ubicación" subtitle="Kilogramos actuales" />
          <Legend className="px-5 mb-2" items={db.locations.map((l, i) => ({ label: l.name, color: SERIES[i] }))} />
          <div className="px-3 pb-4">
            <BarsChart allTicks stacked data={chartData} xKey="key" yFormat={(v) => `${number(v / 1000)} t`} valueFormat={kg} series={db.locations.map((l, i) => ({ key: l.id, label: l.name, color: SERIES[i] }))} height={250} />
          </div>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader title="Nivel vs. stock mínimo" subtitle="Alerta cuando baja del mínimo configurado" />
          <ul className="px-5 pb-5 flex flex-col gap-3.5">
            {db.products.map((p) => {
              const v = byProduct.get(p.id) ?? 0
              const ratio = p.minStockKg ? v / (p.minStockKg * 3) : 1
              const isLow = v < p.minStockKg
              return (
                <li key={p.id}>
                  <div className="flex items-baseline justify-between text-[13px] mb-1.5">
                    <span className="text-ink-2">{productLabel(p)} {isLow && <Badge tone="warning" className="ml-1">Bajo</Badge>}</span>
                    <span className="tabular font-medium">{kg(v)} <span className="text-faint font-normal">/ mín. {number(p.minStockKg)}</span></span>
                  </div>
                  <Progress value={ratio * 100} tone={isLow ? 'warning' : 'brand'} />
                </li>
              )
            })}
          </ul>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <Toolbar>
          <Tabs value={tab} onChange={setTab} items={[{ value: 'productos', label: 'Productos y variedades' }, { value: 'ubicaciones', label: 'Ubicaciones' }, { value: 'movimientos', label: 'Movimientos', count: moves.length }]} />
          {tab === 'movimientos' && <SearchInput value={q} onChange={setQ} placeholder="Buscar referencia…" className="w-full sm:w-60 sm:ml-auto" />}
        </Toolbar>
        {tab === 'productos' && (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="bg-subtle text-[11.5px] uppercase tracking-[0.04em] text-muted">
                  <th className="text-left font-medium px-4 py-2.5 border-b border-line">Producto</th>
                  <th className="text-left font-medium px-4 py-2.5 border-b border-line">Variedad</th>
                  <th className="text-left font-medium px-4 py-2.5 border-b border-line hidden md:table-cell">Origen</th>
                  {db.locations.map((l) => <th key={l.id} className="text-right font-medium px-4 py-2.5 border-b border-line hidden lg:table-cell whitespace-nowrap">{l.name.replace('Galpón ', '')}</th>)}
                  <th className="text-right font-medium px-4 py-2.5 border-b border-line">Total</th>
                </tr>
              </thead>
              <tbody>
                {db.products.map((p) => {
                  const v = byProduct.get(p.id) ?? 0
                  return (
                    <tr key={p.id} className="hover:bg-subtle cursor-pointer" onClick={() => { setProd(p.id); setTab('movimientos') }}>
                      <td className="px-4 py-3 border-b border-line/70 font-medium text-ink">{p.name}</td>
                      <td className="px-4 py-3 border-b border-line/70">{p.variety}</td>
                      <td className="px-4 py-3 border-b border-line/70 hidden md:table-cell"><Badge tone={p.own ? 'positive' : 'info'}>{p.own ? 'Propia y reventa' : 'Compra a terceros'}</Badge></td>
                      {db.locations.map((l) => <td key={l.id} className="px-4 py-3 border-b border-line/70 text-right tabular hidden lg:table-cell text-muted">{stockAt(levels, p.id, l.id) ? kg(stockAt(levels, p.id, l.id)) : '—'}</td>)}
                      <td className={cn('px-4 py-3 border-b border-line/70 text-right tabular font-semibold', v < p.minStockKg ? 'text-warning' : 'text-ink')}>{kg(v)}</td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr className="bg-subtle">
                  <td colSpan={2} className="px-4 py-3 font-medium">Total</td>
                  <td className="hidden md:table-cell" />
                  {db.locations.map((l) => <td key={l.id} className="px-4 py-3 text-right tabular hidden lg:table-cell font-medium">{kg(db.products.reduce((s, p) => s + stockAt(levels, p.id, l.id), 0))}</td>)}
                  <td className="px-4 py-3 text-right tabular font-semibold">{kg(total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        {tab === 'ubicaciones' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4">
            {db.locations.map((l) => {
              const items = db.products.map((p) => ({ p, v: stockAt(levels, p.id, l.id) })).filter((x) => x.v > 0)
              const tot = items.reduce((s, x) => s + x.v, 0)
              return (
                <div key={l.id} className="rounded-xl border border-line p-4">
                  <div className="flex items-center gap-2.5 mb-3">
                    <span className="size-8 rounded-lg bg-brand-50 text-brand-700 grid place-items-center"><Warehouse className="size-4" /></span>
                    <div>
                      <div className="text-[13.5px] font-medium text-ink">{l.name}</div>
                      <div className="text-[12px] text-muted">{l.kind}</div>
                    </div>
                  </div>
                  <div className="text-[22px] font-semibold tabular mb-3">{kg(tot)}</div>
                  <ul className="flex flex-col gap-1.5 text-[13px]">
                    {items.map((x) => <li key={x.p.id} className="flex justify-between"><span className="text-ink-2">{productLabel(x.p)}</span><span className="tabular">{kg(x.v)}</span></li>)}
                    {!items.length && <li className="text-muted flex items-center gap-1.5"><PackageCheck className="size-4" /> Sin mercadería</li>}
                  </ul>
                </div>
              )
            })}
          </div>
        )}
        {tab === 'movimientos' && (
          <>
            <Toolbar className="bg-subtle/60">
              <FilterSelect label="Producto" value={prod} onChange={setProd} options={db.products.map((p) => ({ value: p.id, label: productLabel(p) }))} />
              <FilterSelect label="Ubicación" value={loc} onChange={setLoc} options={db.locations.map((l) => ({ value: l.id, label: l.name }))} />
              <FilterSelect label="Tipo" value={kind} onChange={setKind} options={['Cosecha', 'Compra', 'Venta', 'Ajuste'].map((k) => ({ value: k, label: k }))} />
              <span className="ml-auto text-[12.5px] text-muted">{moveRows.length} movimientos</span>
            </Toolbar>
            <DataTable key={`${prod}${loc}${kind}${q}`} rows={moveRows} columns={moveCols} pageSize={15} defaultSort={{ key: 'date', dir: 'desc' }}
              onRowClick={(m) => (m.kind === 'Venta' ? open({ kind: 'view-sale', id: m.id }) : m.kind === 'Compra' ? open({ kind: 'view-purchase', id: m.id }) : undefined)} />
          </>
        )}
      </Card>
      {adjust && <AdjustmentForm onClose={() => setAdjust(false)} />}
    </div>
  )
}
