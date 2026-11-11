import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { CircleDollarSign, Columns3, Download, FileCheck2, HandCoins, LayoutList, Plus, Receipt, Table2, X } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { inRange, latestRefPrice, payStatus, periodRange, productLabel, saleBalance, saleTotal, type PayStatus } from '@/data/selectors'
import { SALE_STATUSES, type Sale, type SaleStatus } from '@/data/types'
import { Badge, Button, Card, DataTable, EmptyState, FilterSelect, PageHeader, Ring, SearchInput, StatStrip, SwipeRow, Tabs, Toolbar, useConfirm, useToast, type Column } from '@/components/ui'
import { Kanban } from '@/components/Kanban'
import { CalendarHeatmap } from '@/components/charts/money'
import { HBarList, SERIES } from '@/components/charts'
import { CommercialChart } from '@/components/CommercialChart'
import { InlineSelect, OperationRow } from '@/components/operations'
import { PayBadge, SaleStatusBadge } from '@/components/StatusBadges'
import { date, diffDays, kg, money, money2, monthLabel, moneyShort, number, tons } from '@/lib/format'
import { cn, downloadFile, matches, toCSV } from '@/lib/utils'

type Row = Sale & { total: number; collected: number; balance: number; pay: PayStatus; client: string; product: string }

export type ListView = 'lista' | 'tabla' | 'tablero'
export function useListView<V extends ListView = 'lista' | 'tabla'>(key: string) {
  const [view, setView] = useState<V>(() => { try { return (localStorage.getItem(key) as V) ?? ('lista' as V) } catch { return 'lista' as V } })
  const set = (v: V) => { setView(v); try { localStorage.setItem(key, v) } catch { /* noop */ } }
  return [view, set] as const
}

export const viewTabs = [
  { value: 'lista' as const, label: <span className="flex items-center gap-1.5"><LayoutList className="size-3.5" />Lista</span> },
  { value: 'tabla' as const, label: <span className="flex items-center gap-1.5"><Table2 className="size-3.5" />Tabla</span> },
]

export function Ventas() {
  const { db, idx, today } = useStore()
  const { period, open } = useUI()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { current, label } = periodRange(period, today)
  const [tab, setTab] = useState<'todas' | 'pendientes' | 'vencidas' | 'cobradas'>('todas')
  const [q, setQ] = useState('')
  const [cli, setCli] = useState('')
  const [prod, setProd] = useState('')
  const [status, setStatus] = useState('')
  const [onlyPeriod, setOnlyPeriod] = useState(true)
  const [view, setView] = useListView<ListView>('agromanager:ventas-view')
  const month = params.get('mes') ?? ''
  const setMonth = (m: string) => { const p = new URLSearchParams(params); if (m) p.set('mes', m); else p.delete('mes'); setParams(p, { replace: true }); if (m) setTimeout(() => document.getElementById('historial')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50) }
  const { transact } = useStore()
  const confirm = useConfirm()
  const toast = useToast()
  const changeStatus = async (r: Row, st: SaleStatus) => {
    if (st === r.status) return
    if (st === 'Anulada' && !(await confirm({ title: `Anular venta ${r.number}`, description: 'La mercadería vuelve al stock y el saldo del cliente se cancela.', confirmLabel: 'Anular', danger: true }))) return
    if (st === 'Cerrada' && r.balance > 0) {
      transact((d) => { d.sales.find((x) => x.id === r.id)!.status = 'Entregada' })
      toast({ tone: 'info', title: 'Para cerrarla falta cobrar el saldo', description: `Registrá el cobro de ${money(r.balance)}.` })
      open({ kind: 'payment', mode: 'cobro', linkId: r.id })
      return
    }
    transact((d) => { d.sales.find((x) => x.id === r.id)!.status = st })
    toast({ tone: 'success', title: `Venta ${r.number}: ${st.toLowerCase()}` })
  }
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
  const base = month ? all.filter((r) => r.date.startsWith(month)) : onlyPeriod ? all.filter((r) => inRange(r.date, current)) : all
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
  const heat = useMemo(() => {
    const map = new Map<string, number>()
    let total = 0
    for (const r of valid) if (diffDays(today, r.date) <= 371) { map.set(r.date, (map.get(r.date) ?? 0) + r.total); total += r.total }
    return { map, total }
  }, [valid, today])
  const refRows = db.products.map((p) => {
    const ref = latestRefPrice(db, p.id)
    if (!ref) return null
    const ss = valid.filter((r) => r.productId === p.id && diffDays(today, r.date) <= 30)
    const k = ss.reduce((a, r) => a + r.kg, 0)
    const own = k ? ss.reduce((a, r) => a + r.total, 0) / k : 0
    return { productId: p.id, label: productLabel(p), ref, own, diff: own ? ((own - ref.price) / ref.price) * 100 : null }
  }).filter((x): x is NonNullable<typeof x> => !!x)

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
          <CommercialChart focus="ventas" onMonth={(m, which) => (which === 'ventas' ? setMonth(m) : navigate(`/compras?mes=${m}`))} />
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
          <Card padded>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-[15px] font-semibold text-ink">Precio de mercado</h3>
              <Link to="/config/general#precios" className="text-[12px] text-brand-700 hover:underline">Cargar precios</Link>
            </div>
            {refRows.length ? (
              <ul className="flex flex-col gap-2.5">
                {refRows.map((r) => (
                  <li key={r.productId} className="text-[12.5px]">
                    <div className="flex justify-between"><span className="text-ink-2">{r.label}</span><span className={cn('font-semibold tabular', r.diff === null ? 'text-muted' : r.diff >= 0 ? 'text-positive' : 'text-warning')}>{r.diff === null ? 'sin ventas' : `${r.diff >= 0 ? '+' : ''}${Math.round(r.diff)}%`}</span></div>
                    <div className="flex justify-between text-[11.5px] text-muted"><span>Mercado {money2(r.ref.price)} · {date(r.ref.date)}</span><span>Tuyo {r.own ? money2(r.own) : '—'}</span></div>
                  </li>
                ))}
              </ul>
            ) : <p className="text-[12.5px] text-muted">Cargá un precio de referencia para comparar tus ventas con el mercado.</p>}
            {refRows.some((r) => r.ref.source.startsWith('Ejemplo')) && <p className="mt-3 text-[11px] text-faint">Precios de ejemplo: reemplazalos por tu fuente (p. ej. Mercado Central).</p>}
          </Card>
          <Card padded className="flex-1">
            <h3 className="text-[15px] font-semibold text-ink">Principales clientes</h3>
            <p className="text-[12.5px] text-muted mb-4">{label}</p>
            {topClients.length ? <HBarList items={topClients} /> : <p className="text-muted text-[13px] py-8 text-center">Sin ventas en el período.</p>}
          </Card>
        </div>
      </div>

      <Card padded className="mb-7">
        <div className="flex flex-wrap items-end justify-between gap-2 mb-3">
          <div>
            <h3 className="text-[15px] font-semibold text-ink">Calendario de ventas</h3>
            <p className="text-[12.5px] text-muted mt-0.5">Cada cuadrado es un día; más oscuro, más facturación. Tocá un día para ver las ventas de ese mes.</p>
          </div>
          <span className="text-[12.5px] text-muted">Últimos 12 meses · {money(heat.total)}</span>
        </div>
        <CalendarHeatmap values={heat.map} today={today} onDay={(d) => setMonth(d.slice(0, 7))} />
      </Card>

      <div id="historial" className="flex flex-wrap items-end justify-between gap-3 mb-3 scroll-mt-20">
        <div>
          <h2 className="text-[17px] font-semibold text-ink tracking-[-0.01em]">Historial de ventas</h2>
          <p className="text-[12.5px] text-muted mt-0.5">{rows.length} ventas · {kg(rows.filter((r) => r.status !== 'Anulada').reduce((s, r) => s + r.kg, 0))} · {money(rows.filter((r) => r.status !== 'Anulada').reduce((s, r) => s + r.total, 0))}</p>
        </div>
        <Tabs value={view} onChange={setView} items={[...viewTabs, { value: 'tablero' as const, label: <span className="flex items-center gap-1.5"><Columns3 className="size-3.5" />Tablero</span> }]} />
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
          {month ? (
            <Badge tone="brand" className="h-7 gap-2">Mes: {monthLabel(month, true)}<button aria-label="Quitar filtro de mes" onClick={() => setMonth('')} className="cursor-pointer"><X className="size-3.5" /></button></Badge>
          ) : (
            <label className="flex items-center gap-2 text-[13px] text-ink-2 cursor-pointer select-none">
              <input type="checkbox" className="accent-brand-600 size-4" checked={onlyPeriod} onChange={(e) => setOnlyPeriod(e.target.checked)} />
              Sólo {label.toLowerCase()}
            </label>
          )}
        </Toolbar>
        {view === 'tablero' ? (
          <Kanban
            items={rows.filter((r) => r.status !== 'Anulada')}
            columnOf={(r) => r.status}
            columns={[
              { id: 'Pendiente de entrega', title: 'Por entregar', hint: 'Vendidas, todavía en el depósito', tone: 'warning' },
              { id: 'Entregada', title: 'Entregadas · por cobrar', hint: 'Arrastrá a “Cobradas” para registrar el cobro', tone: 'info' },
              { id: 'Cerrada', title: 'Cobradas', hint: 'Operaciones completas', tone: 'positive' },
            ]}
            onMove={(r, col) => changeStatus(r, col as SaleStatus)}
            renderCard={(r) => (
              <button onClick={() => open({ kind: 'view-sale', id: r.id })} className="w-full text-left px-3 py-2.5 cursor-pointer">
                <div className="flex items-center justify-between gap-2"><span className="text-[13px] font-medium text-ink truncate">{r.client}</span><span className="text-[11.5px] text-faint shrink-0">{r.number}</span></div>
                <div className="text-[12px] text-muted truncate">{r.product} · {kg(r.kg)}</div>
                <div className="flex items-center justify-between mt-2"><span className="text-[11.5px] text-faint">{date(r.date)}</span><span className="text-[13px] font-semibold tabular">{money(r.total)}</span></div>
                {r.balance > 0 && r.status !== 'Pendiente de entrega' && <div className={cn('mt-1 text-[11.5px] tabular', r.pay === 'Vencido' ? 'text-negative' : 'text-warning')}>Saldo {money(r.balance)}{r.pay === 'Vencido' ? ' · vencido' : ''}</div>}
              </button>
            )}
          />
        ) : view === 'tabla' ? (
          <DataTable key={`${tab}${cli}${prod}${q}${status}${onlyPeriod}`} rows={rows} columns={cols} pageSize={15} defaultSort={{ key: 'date', dir: 'desc' }} onRowClick={(r) => open({ kind: 'view-sale', id: r.id })}
            rowClassName={(r) => (r.status === 'Anulada' ? 'opacity-60' : undefined)}
            empty={<EmptyState art="receipt" icon={<Receipt />} title="No hay ventas" description="No se encontraron ventas con estos filtros." action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind: 'sale' })}>Nueva venta</Button>} />} />
        ) : sortedRows.length === 0 ? (
          <div className="py-14"><EmptyState art="receipt" icon={<Receipt />} title="No hay ventas" description="No se encontraron ventas con estos filtros. Probá ampliar el período o registrá una nueva." action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind: 'sale' })}>Nueva venta</Button>} /></div>
        ) : (
          <div className="divide-y divide-line/70">
            {sortedRows.slice(0, limit).map((r) => (
              <SwipeRow key={r.id} actions={r.status === 'Anulada' ? [] : [
                ...(r.balance > 0 ? [{ label: 'Cobrar', icon: <CircleDollarSign />, tone: 'positive' as const, onClick: () => open({ kind: 'payment', mode: 'cobro', partyId: r.clientId, linkId: r.id }) }] : []),
                db.invoices.some((i) => i.saleId === r.id && !i.asoc)
                  ? { label: 'Factura', icon: <FileCheck2 />, tone: 'info' as const, onClick: () => open({ kind: 'view-invoice', id: db.invoices.find((i) => i.saleId === r.id && !i.asoc)!.id }) }
                  : { label: 'Facturar', icon: <FileCheck2 />, tone: 'brand' as const, onClick: () => open({ kind: 'invoice', saleId: r.id }) },
              ]}>
              <OperationRow number={r.number} date={r.date} party={r.client} product={r.product} kgs={r.kg} price={r.pricePerKg} total={r.total} settled={r.collected} balance={r.balance}
                status={r.pay} settledLabel="Cobrado" icon={<Receipt />} tone="brand" voided={r.status === 'Anulada'} onClick={() => open({ kind: 'view-sale', id: r.id })}
                inline={r.status !== 'Anulada' ? <InlineSelect label="Estado" value={r.status} options={SALE_STATUSES} onChange={(v) => changeStatus(r, v)} tone={r.status === 'Pendiente de entrega' ? 'warning' : r.status === 'Entregada' ? 'info' : 'positive'} /> : undefined} />
              </SwipeRow>
            ))}
            {sortedRows.length > limit && <div className="flex justify-center py-3"><Button onClick={() => setLimit((n) => n + 30)}>Mostrar más ({sortedRows.length - limit} restantes)</Button></div>}
          </div>
        )}
      </Card>
    </div>
  )
}
