import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Download, HandCoins, LayoutList, Plus, Receipt, Table2 } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { inRange, payStatus, periodRange, productLabel, saleBalance, saleTotal, type PayStatus } from '@/data/selectors'
import { SALE_STATUSES, type Sale } from '@/data/types'
import { Badge, Button, Card, DataTable, EmptyState, FilterSelect, PageHeader, Ring, SearchInput, StatStrip, Tabs, Toolbar, type Column } from '@/components/ui'
import { HBarList, SERIES } from '@/components/charts'
import { CommercialChart } from '@/components/CommercialChart'
import { OperationRow } from '@/components/operations'
import { PayBadge, SaleStatusBadge } from '@/components/StatusBadges'
import { date, kg, money, money2, moneyShort, number, tons } from '@/lib/format'
import { downloadFile, matches, toCSV } from '@/lib/utils'

type Row = Sale & { total: number; collected: number; balance: number; pay: PayStatus; client: string; product: string }

export function useListView(key: string) {
  const [view, setView] = useState<'lista' | 'tabla'>(() => { try { return (localStorage.getItem(key) as 'lista' | 'tabla') ?? 'lista' } catch { return 'lista' } })
  const set = (v: 'lista' | 'tabla') => { setView(v); try { localStorage.setItem(key, v) } catch { /* noop */ } }
  return [view, set] as const
}

export const viewTabs = [
  { value: 'lista' as const, label: <span className="flex items-center gap-1.5"><LayoutList className="size-3.5" />Lista</span> },
  { value: 'tabla' as const, label: <span className="flex items-center gap-1.5"><Table2 className="size-3.5" />Tabla</span> },
]

export function Ventas() {
  const { db, idx, today } = useStore()
  const { period, open } = useUI()
  const [params, setParams] = useSearchParams()
  const { current, label } = periodRange(period, today)
  const [tab, setTab] = useState<'todas' | 'pendientes' | 'vencidas' | 'cobradas'>('todas')
  const [q, setQ] = useState('')
  const [cli, setCli] = useState('')
  const [prod, setProd] = useState('')
  const [status, setStatus] = useState('')
  const [onlyPeriod, setOnlyPeriod] = useState(true)
  const [view, setView] = useListView('agromanager:ventas-view')
  const [limit, setLimit] = useState(20)

  useEffect(() => {
    const id = params.get('id')
    if (id) { open({ kind: 'view-sale', id }); setParams({}, { replace: true }) }
  }, [params, open, setParams])

  const all = useMemo<Row[]>(() => db.sales.map((s) => {
    const total = saleTotal(s)
    const collected = idx.collected.get(s.id) ?? 0
    return { ...s, total, collected, balance: saleBalance(s, idx), pay: s.status === 'Anulada' ? 'Pagado' : payStatus(total, collected, s.dueDate, today), client: idx.byId.client.get(s.clientId)?.name ?? '—', product: productLabel(idx.byId.product.get(s.productId)) }
  }), [db.sales, idx, today])
  const valid = all.filter((r) => r.status !== 'Anulada')
  const inPeriod = valid.filter((r) => inRange(r.date, current))
  const base = onlyPeriod ? all.filter((r) => inRange(r.date, current)) : all
  const rows = base.filter((r) =>
    (tab === 'todas' || (tab === 'pendientes' && r.balance > 0) || (tab === 'vencidas' && r.pay === 'Vencido' && r.status !== 'Anulada') || (tab === 'cobradas' && r.balance === 0 && r.status !== 'Anulada')) &&
    (!cli || r.clientId === cli) && (!prod || r.productId === prod) && (!status || r.status === status) && matches(q, r.number, r.client, r.product, r.notes))
  const sortedRows = useMemo(() => [...rows].sort((a, b) => (a.date === b.date ? b.number.localeCompare(a.number) : b.date.localeCompare(a.date))), [rows])

  const totalAmount = inPeriod.reduce((s, r) => s + r.total, 0)
  const totalKg = inPeriod.reduce((s, r) => s + r.kg, 0)
  const collectedPeriod = inPeriod.reduce((s, r) => s + Math.min(r.collected, r.total), 0)
  const pending = valid.reduce((s, r) => s + r.balance, 0)
  const overdue = valid.filter((r) => r.pay === 'Vencido').reduce((s, r) => s + r.balance, 0)
  const pendingDelivery = valid.filter((r) => r.status === 'Pendiente de entrega').length

  const topClients = useMemo(() => {
    const m = new Map<string, { v: number; kg: number; n: number }>()
    for (const r of inPeriod) { const x = m.get(r.clientId) ?? { v: 0, kg: 0, n: 0 }; x.v += r.total; x.kg += r.kg; x.n++; m.set(r.clientId, x) }
    return [...m.entries()].sort((a, b) => b[1].v - a[1].v).slice(0, 5).map(([id, x]) => ({ key: id, label: <Link to={`/clientes/${id}`} className="hover:underline">{idx.byId.client.get(id)?.name}</Link>, value: x.v, sub: `${x.n} ventas · ${tons(x.kg)}` }))
  }, [inPeriod, idx])

  const cols: Column<Row>[] = [
    { key: 'number', header: 'N°', sort: (r) => r.number, cell: (r) => <span className="font-medium text-ink whitespace-nowrap">{r.number}</span> },
    { key: 'date', header: 'Fecha', sort: (r) => r.date, cell: (r) => <span className="text-muted whitespace-nowrap">{date(r.date)}</span> },
    { key: 'client', header: 'Cliente', sort: (r) => r.client, cell: (r) => <span className="text-ink whitespace-nowrap">{r.client}</span> },
    { key: 'product', header: 'Producto', sort: (r) => r.product, cell: (r) => <span className="whitespace-nowrap">{r.product}</span>, hideBelow: 'md' },
    { key: 'kg', header: 'Cantidad', align: 'right', sort: (r) => r.kg, cell: (r) => <span className="whitespace-nowrap">{kg(r.kg)}</span> },
    { key: 'price', header: 'Precio/kg', align: 'right', sort: (r) => r.pricePerKg, cell: (r) => <span className="whitespace-nowrap">{money2(r.pricePerKg)}</span>, hideBelow: '2xl' },
    { key: 'total', header: 'Total', align: 'right', sort: (r) => r.total, cell: (r) => <span className={r.status === 'Anulada' ? 'line-through text-faint' : 'font-medium text-ink whitespace-nowrap'}>{money(r.total)}</span> },
    { key: 'balance', header: 'Saldo', align: 'right', sort: (r) => r.balance, cell: (r) => (r.balance > 0 ? <span className="whitespace-nowrap">{money(r.balance)}</span> : <span className="text-faint">—</span>), hideBelow: 'lg' },
    { key: 'status', header: 'Estado', sort: (r) => r.status, cell: (r) => <SaleStatusBadge status={r.status} />, hideBelow: 'xl' },
    { key: 'pay', header: 'Cobro', sort: (r) => r.pay, cell: (r) => (r.status === 'Anulada' ? <Badge>—</Badge> : <PayBadge status={r.pay} />) },
  ]
  const cobradoPct = totalAmount ? (collectedPeriod / totalAmount) * 100 : 0

  return (
    <div>
      <PageHeader
        title="Ventas"
        description="Ventas de producción propia, reventa de cebolla y otros productos. Cada venta descuenta stock del depósito de origen."
        actions={
          <>
            <Button icon={<Download className="size-4" />} onClick={() => downloadFile('ventas.csv', toCSV(rows.map((r) => ({ Número: r.number, Fecha: date(r.date), Cliente: r.client, Producto: r.product, Kg: r.kg, 'Precio/kg': r.pricePerKg, Total: r.total, Gastos: r.expenses, Cobrado: r.collected, Saldo: r.balance, Estado: r.status, Actividad: r.activity }))))}>Exportar</Button>
            <Button icon={<HandCoins className="size-4" />} onClick={() => open({ kind: 'payment', mode: 'cobro' })}>Registrar cobro</Button>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind: 'sale' })}>Nueva venta</Button>
          </>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 mb-7">
        <Card className="xl:col-span-2 overflow-hidden">
          <div className="px-5 pt-5 pb-4 border-b border-line/70">
            <StatStrip items={[
              { label: `Vendido · ${label.toLowerCase()}`, value: money(totalAmount), sub: `${inPeriod.length} ventas` },
              { label: 'Kilos vendidos', value: tons(totalKg), sub: `${number(totalKg)} kg` },
              { label: 'Precio promedio', value: `${money2(totalKg ? totalAmount / totalKg : 0)}`, sub: 'por kg, todos los productos' },
              { label: 'Pendiente de entrega', value: pendingDelivery, sub: pendingDelivery ? 'ventas sin entregar' : 'Todo entregado', tone: pendingDelivery ? 'warning' : undefined },
            ]} />
          </div>
          <CommercialChart focus="ventas" />
        </Card>
        <div className="flex flex-col gap-5">
          <Card padded>
            <h3 className="text-[15px] font-semibold text-ink mb-4">Cobranza</h3>
            <div className="flex items-center gap-4">
              <Ring value={cobradoPct} size={88} stroke={8} color={SERIES[0]}>
                <div><div className="text-[17px] font-semibold tabular">{Math.round(cobradoPct)}%</div><div className="text-[10px] text-muted -mt-0.5">cobrado</div></div>
              </Ring>
              <div className="flex-1 text-[12.5px] flex flex-col gap-2">
                <div className="flex justify-between"><span className="text-muted">Cobrado del período</span><span className="tabular font-medium text-positive">{moneyShort(collectedPeriod)}</span></div>
                <div className="flex justify-between"><span className="text-muted">Pendiente total</span><span className="tabular font-medium text-warning">{moneyShort(pending)}</span></div>
                <div className="flex justify-between"><span className="text-muted">Vencido</span><span className="tabular font-medium text-negative">{moneyShort(overdue)}</span></div>
              </div>
            </div>
            <Button className="w-full justify-center mt-4" icon={<HandCoins className="size-4" />} onClick={() => setTab('pendientes')}>Ver ventas por cobrar</Button>
          </Card>
          <Card padded className="flex-1">
            <h3 className="text-[15px] font-semibold text-ink">Principales clientes</h3>
            <p className="text-[12.5px] text-muted mb-4">{label}</p>
            {topClients.length ? <HBarList items={topClients} /> : <p className="text-muted text-[13px] py-8 text-center">Sin ventas en el período.</p>}
          </Card>
        </div>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
        <div>
          <h2 className="text-[17px] font-semibold text-ink tracking-[-0.01em]">Historial de ventas</h2>
          <p className="text-[12.5px] text-muted mt-0.5">{rows.length} ventas · {kg(rows.filter((r) => r.status !== 'Anulada').reduce((s, r) => s + r.kg, 0))} · {money(rows.filter((r) => r.status !== 'Anulada').reduce((s, r) => s + r.total, 0))}</p>
        </div>
        <Tabs value={view} onChange={setView} items={viewTabs} />
      </div>
      <Card className="overflow-hidden">
        <Toolbar>
          <Tabs value={tab} onChange={(v) => { setTab(v); setLimit(20) }} items={[
            { value: 'todas', label: 'Todas', count: base.length },
            { value: 'pendientes', label: 'Por cobrar', count: base.filter((r) => r.balance > 0).length },
            { value: 'vencidas', label: 'Vencidas', count: base.filter((r) => r.pay === 'Vencido' && r.status !== 'Anulada').length },
            { value: 'cobradas', label: 'Cobradas', count: base.filter((r) => r.balance === 0 && r.status !== 'Anulada').length },
          ]} />
          <SearchInput value={q} onChange={setQ} placeholder="Buscar N°, cliente, producto…" className="w-full sm:w-64 sm:ml-auto" />
        </Toolbar>
        <Toolbar className="bg-subtle/60">
          <FilterSelect label="Cliente" value={cli} onChange={setCli} options={db.clients.map((s) => ({ value: s.id, label: s.name }))} />
          <FilterSelect label="Producto" value={prod} onChange={setProd} options={db.products.map((p) => ({ value: p.id, label: productLabel(p) }))} />
          <FilterSelect label="Estado" value={status} onChange={setStatus} options={SALE_STATUSES.map((s) => ({ value: s, label: s }))} />
          <label className="flex items-center gap-2 text-[13px] text-ink-2 cursor-pointer select-none">
            <input type="checkbox" className="accent-brand-600 size-4" checked={onlyPeriod} onChange={(e) => setOnlyPeriod(e.target.checked)} />
            Sólo {label.toLowerCase()}
          </label>
        </Toolbar>
        {view === 'tabla' ? (
          <DataTable key={`${tab}${cli}${prod}${q}${status}${onlyPeriod}`} rows={rows} columns={cols} pageSize={15} defaultSort={{ key: 'date', dir: 'desc' }} onRowClick={(r) => open({ kind: 'view-sale', id: r.id })}
            rowClassName={(r) => (r.status === 'Anulada' ? 'opacity-60' : undefined)}
            empty={<EmptyState icon={<Receipt />} title="No hay ventas" description="No se encontraron ventas con estos filtros." action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind: 'sale' })}>Nueva venta</Button>} />} />
        ) : sortedRows.length === 0 ? (
          <div className="py-14"><EmptyState icon={<Receipt />} title="No hay ventas" description="No se encontraron ventas con estos filtros. Probá ampliar el período o registrá una nueva." action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind: 'sale' })}>Nueva venta</Button>} /></div>
        ) : (
          <div className="divide-y divide-line/70">
            {sortedRows.slice(0, limit).map((r) => (
              <OperationRow key={r.id} number={r.number} date={r.date} party={r.client} product={r.product} kgs={r.kg} price={r.pricePerKg} total={r.total} settled={r.collected} balance={r.balance}
                status={r.pay} settledLabel="Cobrado" icon={<Receipt />} tone="brand" voided={r.status === 'Anulada'} onClick={() => open({ kind: 'view-sale', id: r.id })}
                extra={r.status === 'Pendiente de entrega' ? <Badge tone="info">Sin entregar</Badge> : undefined} />
            ))}
            {sortedRows.length > limit && <div className="flex justify-center py-3"><Button onClick={() => setLimit((n) => n + 30)}>Mostrar más ({sortedRows.length - limit} restantes)</Button></div>}
          </div>
        )}
      </Card>
    </div>
  )
}
