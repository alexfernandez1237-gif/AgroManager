import { POSITIVE, WARNING } from '@/lib/palette'
import { ExportButtons } from '@/components/ExportButtons'
import { stockDoc } from '@/lib/exports'
import { StockSimulator } from '@/components/production/StockSimulator'
import { useMemo, useState } from 'react'
import { AlertTriangle, ArrowDownToLine, ArrowUpFromLine, Boxes, PackageCheck, ShoppingCart, SlidersHorizontal, Receipt, Tractor, Warehouse } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { inRange, periodRange, productLabel, stockAt, stockByProduct, stockLevels, stockMoves, stockSeries, type StockMove } from '@/data/selectors'
import {
  Badge, Button, Card, DataTable, EmptyState, Field, FilterSelect, IconBox, Input, LevelGauge, Modal, NumberInput, PageHeader, SearchInput, Select,
  StackBar, Tabs, Timeline, Toolbar, useToast, type Column, type IconTone, type TimelineItem,
} from '@/components/ui'
import { AreaTrend, SERIES } from '@/components/charts'
import { date, dateShort, dayLabel, kg, number, tons, plural } from '@/lib/format'
import { cn, matches, uid } from '@/lib/utils'
import { useForm, num, required } from '@/lib/useForm'

function AdjustmentForm({ onClose }: { onClose: () => void }) {
  const { db, insert, today } = useStore()
  const toast = useToast()
  const levels = useMemo(() => stockLevels(db), [db])
  // Arranca en el producto y la ubicación con más stock; al cambiar de producto, va a donde más hay.
  const locFor = (pid: string) => [...db.locations].sort((a, b) => stockAt(levels, pid, b.id) - stockAt(levels, pid, a.id))[0]?.id ?? ''
  const pid0 = [...db.products].sort((a, b) => Math.max(...db.locations.map((l) => stockAt(levels, b.id, l.id)), 0) - Math.max(...db.locations.map((l) => stockAt(levels, a.id, l.id)), 0))[0]?.id ?? ''
  const f = useForm({ productId: pid0, locationId: locFor(pid0), direction: 'out' as 'in' | 'out', kg: '' as number | '', reason: '', date: today })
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
        <Field label="Producto"><Select value={v.productId} onChange={(e) => { f.set('productId', e.target.value); if (stockAt(levels, e.target.value, v.locationId) <= 0) f.set('locationId', locFor(e.target.value)) }}>{db.products.map((p) => <option key={p.id} value={p.id}>{productLabel(p)}</option>)}</Select></Field>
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
  const [tab, setTab] = useState<'movimientos' | 'productos' | 'ubicaciones'>('movimientos')
  const [view, setView] = useState<'lista' | 'tabla'>('lista')
  const [adjust, setAdjust] = useState(false)
  const [q, setQ] = useState('')
  const [prod, setProd] = useState('')
  const [loc, setLoc] = useState('')
  const [kind, setKind] = useState('')
  const [trendProd, setTrendProd] = useState('')
  const [limit, setLimit] = useState(15)

  const levels = useMemo(() => stockLevels(db), [db])
  const byProduct = useMemo(() => stockByProduct(levels), [levels])
  const moves = useMemo(() => stockMoves(db, idx), [db, idx])
  const series = useMemo(() => stockSeries(db, 26, today), [db, today])
  const total = [...byProduct.values()].reduce((s, v) => s + v, 0)
  const periodMoves = moves.filter((m) => inRange(m.date, current))
  const entries = periodMoves.filter((m) => m.direction === 'Entrada').reduce((s, m) => s + m.kg, 0)
  const exits = periodMoves.filter((m) => m.direction === 'Salida').reduce((s, m) => s + m.kg, 0)
  const low = db.products.filter((p) => (byProduct.get(p.id) ?? 0) < p.minStockKg)
  const byKind = (k: StockMove['kind'], d: StockMove['direction']) => periodMoves.filter((m) => m.kind === k && m.direction === d).reduce((s, m) => s + m.kg, 0)
  const maxLevel = Math.max(1, ...db.products.map((p) => Math.max(byProduct.get(p.id) ?? 0, p.minStockKg * 2)))

  const moveRows = moves.filter((m) => (!prod || m.productId === prod) && (!loc || m.locationId === loc) && (!kind || m.kind === kind) && matches(q, m.ref, m.detail, productLabel(idx.byId.product.get(m.productId))))
  const moveCols: Column<StockMove>[] = [
    { key: 'date', header: 'Fecha', sort: (m) => m.date, cell: (m) => <span className="text-muted whitespace-nowrap">{date(m.date)}</span> },
    { key: 'kind', header: 'Tipo', sort: (m) => m.kind, cell: (m) => <Badge tone={m.kind === 'Venta' ? 'brand' : m.kind === 'Compra' ? 'info' : m.kind === 'Cosecha' ? 'positive' : 'neutral'}>{m.kind}</Badge> },
    { key: 'ref', header: 'Referencia', cell: (m) => <div className="min-w-[180px]"><div className="text-ink font-medium">{m.ref}</div><div className="text-[12px] text-muted line-clamp-1">{m.detail}</div></div> },
    { key: 'product', header: 'Producto', sort: (m) => productLabel(idx.byId.product.get(m.productId)), cell: (m) => <span className="whitespace-nowrap">{productLabel(idx.byId.product.get(m.productId))}</span> },
    { key: 'loc', header: 'Ubicación', cell: (m) => <span className="whitespace-nowrap text-muted">{idx.byId.location.get(m.locationId)?.name}</span>, hideBelow: 'lg' },
    { key: 'kg', header: 'Cantidad', align: 'right', sort: (m) => (m.direction === 'Entrada' ? m.kg : -m.kg), cell: (m) => <span className={cn('font-medium whitespace-nowrap', m.direction === 'Entrada' ? 'text-positive' : 'text-ink')}>{m.direction === 'Entrada' ? '+' : '−'} {kg(m.kg)}</span> },
  ]
  const kindVisual: Record<StockMove['kind'], { tone: IconTone; icon: React.ReactNode }> = {
    Cosecha: { tone: 'positive', icon: <Tractor /> }, Compra: { tone: 'info', icon: <ShoppingCart /> }, Venta: { tone: 'brand', icon: <Receipt /> }, Ajuste: { tone: 'neutral', icon: <SlidersHorizontal /> },
  }
  const timeline: TimelineItem[] = moveRows.slice(0, limit).map((m) => ({
    id: m.id + m.kind, date: m.date, ...kindVisual[m.kind],
    title: <>{m.kind} <b className="font-medium">{m.ref !== m.kind ? m.ref : ''}</b> · {productLabel(idx.byId.product.get(m.productId))}</>,
    sub: `${m.detail} · ${idx.byId.location.get(m.locationId)?.name}`,
    amount: <span className={m.direction === 'Entrada' ? 'text-positive' : 'text-ink'}>{m.direction === 'Entrada' ? '+' : '−'} {kg(m.kg)}</span>,
    onClick: m.kind === 'Venta' ? () => open({ kind: 'view-sale', id: m.id }) : m.kind === 'Compra' ? () => open({ kind: 'view-purchase', id: m.id }) : undefined,
  }))

  return (
    <div>
      <PageHeader
        title="Stock"
        description="Existencias calculadas automáticamente: cosechas + compras − ventas ± ajustes. Tocá un producto para ver sus movimientos."
        actions={
          <>
            <ExportButtons size="md" build={() => stockDoc(db, today)} />
            <Button variant="primary" icon={<SlidersHorizontal className="size-4" />} onClick={() => setAdjust(true)}>Ajuste de stock</Button>
          </>
        }
      />

      {/* Resumen */}
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3 mb-5">
        <div>
          <div className="text-[12.5px] text-muted">Mercadería disponible</div>
          <div className="text-[30px] font-semibold tracking-[-0.03em] tabular leading-tight">{tons(total)}</div>
        </div>
        <div className="h-10 w-px bg-line hidden sm:block" />
        <div className="flex items-center gap-2.5"><IconBox tone="positive" size="sm"><ArrowDownToLine /></IconBox><div><div className="text-[12px] text-muted">Entradas · {label.toLowerCase()}</div><div className="text-[16px] font-semibold tabular text-positive">+ {tons(entries)}</div></div></div>
        <div className="flex items-center gap-2.5"><IconBox tone="warning" size="sm"><ArrowUpFromLine /></IconBox><div><div className="text-[12px] text-muted">Salidas · {label.toLowerCase()}</div><div className="text-[16px] font-semibold tabular">− {tons(exits)}</div></div></div>
        <div className="flex items-center gap-2.5"><IconBox tone={low.length ? 'warning' : 'neutral'} size="sm"><AlertTriangle /></IconBox><div><div className="text-[12px] text-muted">Bajo mínimo</div><div className={cn('text-[16px] font-semibold', low.length ? 'text-warning' : 'text-ink')}>{low.length ? low.map((p) => p.variety).join(', ') : 'Ninguno'}</div></div></div>
      </div>

      {/* Niveles por producto */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mb-6 stagger">
        {db.products.map((p) => {
          const v = byProduct.get(p.id) ?? 0
          const isLow = v < p.minStockKg
          const locs = db.locations.filter((l) => stockAt(levels, p.id, l.id) > 0)
          const active = prod === p.id
          return (
            <button key={p.id} onClick={() => { setProd(active ? '' : p.id); setTab('movimientos') }} className={cn('lift text-left rounded-2xl border bg-surface p-4 shadow-card cursor-pointer flex gap-3', active ? 'border-brand-400 ring-2 ring-brand-400/25' : 'border-line/80 hover:border-line-strong')}>
              <LevelGauge value={v} max={maxLevel} min={p.minStockKg} color={isLow ? WARNING : POSITIVE} height={92} width={22} />
              <div className="min-w-0 flex-1 flex flex-col">
                <div className="text-[12px] text-muted">{p.name}</div>
                <div className="text-[13.5px] font-medium text-ink leading-tight truncate">{p.variety}</div>
                <div className={cn('text-[19px] font-semibold tabular mt-auto', isLow ? 'text-warning' : 'text-ink')}>{tons(v)}</div>
                <div className="text-[11px] text-faint truncate">{isLow ? `Bajo mínimo (${tons(p.minStockKg)})` : plural(locs.length, 'ubicación', 'ubicaciones')}</div>
              </div>
            </button>
          )
        })}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 mb-7">
        <Card className="xl:col-span-2 overflow-hidden">
          <div className="px-5 pt-5 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold text-ink">Evolución del stock</h2>
              <p className="text-[12.5px] text-muted mt-0.5">Existencias al cierre de cada semana · últimos 6 meses</p>
            </div>
            <FilterSelect label="Producto" value={trendProd} onChange={setTrendProd} options={db.products.map((p) => ({ value: p.id, label: productLabel(p) }))} />
          </div>
          <div className="px-2 pt-3 pb-3">
            <AreaTrend data={series} xKey="date" xFormat={dateShort} labelFormat={(v) => `Semana al ${date(v)}`} yFormat={(v) => `${number(v / 1000)} t`} valueFormat={kg} series={[{ key: trendProd || 'total', label: trendProd ? productLabel(idx.byId.product.get(trendProd)) : 'Stock total', color: SERIES[0] }]} height={240} />
          </div>
        </Card>
        <Card padded>
          <h2 className="text-[15px] font-semibold text-ink">Entradas y salidas</h2>
          <p className="text-[12.5px] text-muted mb-4">{label}</p>
          <div className="flex flex-col gap-5">
            <div>
              <div className="flex justify-between text-[12.5px] mb-2"><span className="text-muted">Entradas</span><span className="font-semibold tabular text-positive">+ {kg(entries)}</span></div>
              <StackBar height={10} format={kg} segments={[
                { label: 'Cosechas', value: byKind('Cosecha', 'Entrada'), color: SERIES[0] },
                { label: 'Compras', value: byKind('Compra', 'Entrada'), color: SERIES[1] },
                { label: 'Ajustes (+)', value: byKind('Ajuste', 'Entrada'), color: 'var(--color-faint)' },
              ].filter((x) => x.value > 0)} columns={1} />
            </div>
            <div>
              <div className="flex justify-between text-[12.5px] mb-2"><span className="text-muted">Salidas</span><span className="font-semibold tabular">− {kg(exits)}</span></div>
              <StackBar height={10} format={kg} segments={[
                { label: 'Ventas', value: byKind('Venta', 'Salida'), color: SERIES[2] },
                { label: 'Mermas y ajustes', value: byKind('Ajuste', 'Salida'), color: 'var(--color-faint)' },
              ].filter((x) => x.value > 0)} columns={1} />
            </div>
            <div className="rounded-xl bg-subtle border border-line px-3 py-2.5 text-[12.5px] flex justify-between">
              <span className="text-muted">Variación neta</span>
              <span className={cn('font-semibold tabular', entries - exits >= 0 ? 'text-positive' : 'text-negative')}>{entries - exits >= 0 ? '+' : '−'} {kg(Math.abs(entries - exits))}</span>
            </div>
          </div>
        </Card>
      </div>

      <StockSimulator byProduct={byProduct} />

      <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
        <Tabs value={tab} onChange={setTab} items={[{ value: 'movimientos', label: 'Movimientos', count: moves.length }, { value: 'productos', label: 'Productos y variedades' }, { value: 'ubicaciones', label: 'Ubicaciones' }]} />
        {tab === 'movimientos' && <Tabs value={view} onChange={setView} items={[{ value: 'lista', label: 'Lista' }, { value: 'tabla', label: 'Tabla' }]} />}
      </div>
      <Card className="overflow-hidden">
        {tab === 'productos' && (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="bg-subtle text-[12px] text-muted">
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
              const items = db.products.map((p, i) => ({ p, v: stockAt(levels, p.id, l.id), c: SERIES[i % SERIES.length] })).filter((x) => x.v > 0)
              const tot = items.reduce((s, x) => s + x.v, 0)
              return (
                <div key={l.id} className="rounded-2xl border border-line p-4">
                  <div className="flex items-center gap-2.5 mb-3">
                    <IconBox tone="brand"><Warehouse /></IconBox>
                    <div>
                      <div className="text-[13.5px] font-medium text-ink">{l.name}</div>
                      <div className="text-[12px] text-muted">{l.kind}</div>
                    </div>
                  </div>
                  <div className="text-[22px] font-semibold tabular mb-3">{kg(tot)}</div>
                  {items.length ? <StackBar segments={items.map((x) => ({ label: productLabel(x.p), value: x.v, color: x.c, onClick: () => { setProd(x.p.id); setLoc(l.id); setTab('movimientos') } }))} format={kg} columns={1} height={8} />
                    : <p className="text-muted text-[13px] flex items-center gap-1.5"><PackageCheck className="size-4" /> Sin mercadería</p>}
                </div>
              )
            })}
          </div>
        )}
        {tab === 'movimientos' && (
          <>
            <Toolbar>
              <FilterSelect label="Producto" value={prod} onChange={setProd} options={db.products.map((p) => ({ value: p.id, label: productLabel(p) }))} />
              <FilterSelect label="Ubicación" value={loc} onChange={setLoc} options={db.locations.map((l) => ({ value: l.id, label: l.name }))} />
              <FilterSelect label="Tipo" value={kind} onChange={setKind} options={['Cosecha', 'Compra', 'Venta', 'Ajuste'].map((k) => ({ value: k, label: k }))} />
              {(prod || loc || kind) && <Button variant="ghost" size="sm" onClick={() => { setProd(''); setLoc(''); setKind('') }}>Limpiar</Button>}
              <SearchInput value={q} onChange={setQ} placeholder="Buscar referencia…" className="w-full sm:w-60 sm:ml-auto" />
            </Toolbar>
            {view === 'tabla' ? (
              <DataTable key={`${prod}${loc}${kind}${q}`} rows={moveRows} columns={moveCols} pageSize={15} defaultSort={{ key: 'date', dir: 'desc' }}
                onRowClick={(m) => (m.kind === 'Venta' ? open({ kind: 'view-sale', id: m.id }) : m.kind === 'Compra' ? open({ kind: 'view-purchase', id: m.id }) : undefined)} />
            ) : moveRows.length === 0 ? (
              <div className="py-14"><EmptyState art="empty" icon={<Boxes />} title="Sin movimientos" description="No hay movimientos con estos filtros." /></div>
            ) : (
              <div className="px-3 sm:px-5 py-4">
                <Timeline items={timeline} dayLabel={dayLabel(today)} />
                {moveRows.length > limit && <div className="flex justify-center pt-2"><Button onClick={() => setLimit((n) => n + 40)}>Mostrar más ({moveRows.length - limit} restantes)</Button></div>}
              </div>
            )}
          </>
        )}
      </Card>
      {adjust && <AdjustmentForm onClose={() => setAdjust(false)} />}
    </div>
  )
}
