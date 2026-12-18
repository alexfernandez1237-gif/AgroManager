import { useEffect, useMemo, useState } from 'react'
import { ExportButtons } from '@/components/ExportButtons'
import { salesDoc } from '@/lib/exports'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { CircleDollarSign, FileCheck2, HandCoins, Plus, Receipt, X } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { inRange, payStatus, periodRange, productLabel, saleBalance, saleTotal, opRate, pendingConsignment, type PayStatus } from '@/data/selectors'
import { SALE_STATUSES, SALE_TYPES, type Sale, type SaleStatus } from '@/data/types'
import { Badge, Button, Card, EmptyState, FilterSelect, PageHeader, Ring, SearchInput, StatStrip, SwipeRow, Tabs, Toolbar, useConfirm, useToast } from '@/components/ui'
import { CalendarHeatmap } from '@/components/charts/money'
import { HBarList, SERIES } from '@/components/charts'
import { CommercialChart } from '@/components/CommercialChart'
import { InlineSelect, OperationRow } from '@/components/operations'
import { diffDays, kg, money, money2, monthLabel, moneyShort, number, tons, plural } from '@/lib/format'
import { matches } from '@/lib/utils'

type Row = Sale & { total: number; collected: number; balance: number; consig: boolean; pay: PayStatus; client: string; product: string }

const DEBT_TABS: string[] = ['pendientes', 'vencidas', 'liquidar']

export function Ventas() {
  const { db, idx, today } = useStore()
  const { period, open } = useUI()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { current, label } = periodRange(period, today)
  const [tab, setTab] = useState<'todas' | 'pendientes' | 'vencidas' | 'cobradas' | 'liquidar'>('todas')
  const [stype, setStype] = useState('')
  const [q, setQ] = useState('')
  const [cli, setCli] = useState('')
  const [prod, setProd] = useState('')
  const [status, setStatus] = useState('')
  const [onlyPeriod, setOnlyPeriod] = useState(true)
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
    // Las consignaciones sin liquidar no vencen: el importe es estimado hasta la liquidación.
    return { ...s, total, collected, balance: saleBalance(s, idx), consig: pendingConsignment(s), pay: s.status === 'Anulada' ? 'Pagado' : pendingConsignment(s) ? 'Pendiente' : payStatus(total, collected, s.dueDate, today), client: idx.byId.client.get(s.clientId)?.name ?? '—', product: productLabel(idx.byId.product.get(s.productId)) }
  }), [db.sales, idx, today])
  const valid = all.filter((r) => r.status !== 'Anulada')
  const inPeriod = valid.filter((r) => inRange(r.date, current))
  const base = month ? all.filter((r) => r.date.startsWith(month)) : onlyPeriod ? all.filter((r) => inRange(r.date, current)) : all
  // Lo que se debe no depende del período: esas pestañas cuentan todo (salvo que se elija un mes o se marque el período estando en ellas).
  const debtBase = month || (onlyPeriod && DEBT_TABS.includes(tab)) ? base : all
  const rows = base.filter((r) =>
    (tab === 'todas' || (tab === 'pendientes' && r.balance > 0) || (tab === 'vencidas' && r.pay === 'Vencido' && r.status !== 'Anulada') || (tab === 'cobradas' && r.balance === 0 && r.status !== 'Anulada') || (tab === 'liquidar' && r.consig)) &&
    (!stype || (r.saleType ?? 'Cuenta corriente') === stype) && (!cli || r.clientId === cli) && (!prod || r.productId === prod) && (!status || r.status === status) && matches(q, r.number, r.client, r.product, r.notes))
  const sortedRows = useMemo(() => [...rows].sort((a, b) => (a.date === b.date ? b.number.localeCompare(a.number) : b.date.localeCompare(a.date))), [rows])

  const totalAmount = inPeriod.reduce((s, r) => s + r.total, 0)
  const totalKg = inPeriod.reduce((s, r) => s + r.kg, 0)
  const collectedPeriod = inPeriod.reduce((s, r) => s + Math.min(r.collected, r.total), 0)
  const pending = valid.filter((r) => !r.consig).reduce((s, r) => s + r.balance, 0)
  const consigned = valid.filter((r) => r.consig)
  const consignedAmount = consigned.reduce((s, r) => s + r.total, 0)
  const overdue = valid.filter((r) => r.pay === 'Vencido').reduce((s, r) => s + r.balance, 0)
  const pendingDelivery = valid.filter((r) => r.status === 'Pendiente de entrega').length

  const topClients = useMemo(() => {
    const m = new Map<string, { v: number; kg: number; n: number }>()
    for (const r of inPeriod) { const x = m.get(r.clientId) ?? { v: 0, kg: 0, n: 0 }; x.v += r.total; x.kg += r.kg; x.n++; m.set(r.clientId, x) }
    return [...m.entries()].sort((a, b) => b[1].v - a[1].v).slice(0, 5).map(([id, x]) => ({ key: id, label: <Link to={`/clientes/${id}`} className="hover:underline">{idx.byId.client.get(id)?.name}</Link>, value: x.v, sub: `${plural(x.n, 'venta', 'ventas')} · ${tons(x.kg)}` }))
  }, [inPeriod, idx])


  const cobradoPct = totalAmount ? (collectedPeriod / totalAmount) * 100 : 0
  const heat = useMemo(() => {
    const map = new Map<string, number>()
    let total = 0
    for (const r of valid) if (diffDays(today, r.date) <= 371) { map.set(r.date, (map.get(r.date) ?? 0) + r.total); total += r.total }
    return { map, total }
  }, [valid, today])

  return (
    <div>
      <PageHeader
        title="Ventas"
        description="Ventas de producción propia, reventa de cebolla y otros productos. Cada venta descuenta stock del depósito de origen."
        actions={
          <>
            <ExportButtons size="md" build={() => salesDoc(db, today, sortedRows, 'Ventas')} />
            <Button icon={<HandCoins className="size-4" />} onClick={() => open({ kind: 'payment', mode: 'cobro' })}>Registrar cobro</Button>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind: 'sale' })}>Nueva venta</Button>
          </>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 mb-7">
        <Card className="xl:col-span-2 overflow-hidden">
          <div className="px-5 pt-5 pb-4 border-b border-line/70">
            <StatStrip items={[
              { label: `Vendido · ${label.toLowerCase()}`, value: money(totalAmount), sub: `${plural(inPeriod.length, 'venta', 'ventas')}` },
              { label: 'Kilos vendidos', value: tons(totalKg), sub: `${number(totalKg)} kg` },
              { label: 'Precio promedio', value: `${money2(totalKg ? totalAmount / totalKg : 0)}`, sub: 'por kg, todos los productos' },
              { label: 'Pendiente de entrega', value: pendingDelivery, sub: pendingDelivery ? 'ventas sin entregar' : 'Todo entregado', tone: pendingDelivery ? 'warning' : undefined },
            ]} />
          </div>
          <CommercialChart focus="ventas" onMonth={(m, which) => (which === 'ventas' ? setMonth(m) : navigate(`/compras?mes=${m}`))} />
        </Card>
        <div className="flex flex-col gap-5">
          <Card padded>
            <h2 className="text-[15px] font-semibold text-ink mb-4">Cobranza</h2>
            <div className="flex items-center gap-4">
              <Ring value={cobradoPct} size={88} stroke={8} color={SERIES[0]}>
                <div><div className="text-[17px] font-semibold tabular">{Math.round(cobradoPct)}%</div><div className="text-[10px] text-muted -mt-0.5">cobrado</div></div>
              </Ring>
              <div className="flex-1 text-[12.5px] flex flex-col gap-2">
                <div className="flex justify-between"><span className="text-muted">Cobrado del período</span><span className="tabular font-medium text-positive">{moneyShort(collectedPeriod)}</span></div>
                <div className="flex justify-between"><span className="text-muted">Pendiente total</span><span className="tabular font-medium text-warning">{moneyShort(pending)}</span></div>
                <div className="flex justify-between"><span className="text-muted">Vencido</span><span className="tabular font-medium text-negative">{moneyShort(overdue)}</span></div>
                {consigned.length > 0 && <button type="button" className="flex justify-between text-left hover:underline cursor-pointer" onClick={() => { setOnlyPeriod(false); setTab('liquidar') }}><span className="text-muted">En consignación ({consigned.length})</span><span className="tabular font-medium text-ink">{moneyShort(consignedAmount)}</span></button>}
              </div>
            </div>
            <Button className="w-full justify-center mt-4" icon={<HandCoins className="size-4" />} onClick={() => setTab('pendientes')}>Ver ventas por cobrar</Button>
          </Card>
          <Card padded className="flex-1">
            <h2 className="text-[15px] font-semibold text-ink">Principales clientes</h2>
            <p className="text-[12.5px] text-muted mb-4">{label}</p>
            {topClients.length ? <HBarList items={topClients} /> : <p className="text-muted text-[13px] py-8 text-center">Sin ventas en el período.</p>}
          </Card>
        </div>
      </div>

      <Card padded className="mb-7">
        <div className="flex flex-wrap items-end justify-between gap-2 mb-3">
          <div>
            <h2 className="text-[15px] font-semibold text-ink">Calendario de ventas</h2>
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
      </div>
      <Card className="overflow-hidden">
        <Toolbar>
          <Tabs value={tab} onChange={(v) => { setTab(v); setLimit(20); if (DEBT_TABS.includes(v)) setOnlyPeriod(false) }} items={[
            { value: 'todas', label: 'Todas', count: base.length },
            { value: 'pendientes', label: 'Por cobrar', count: debtBase.filter((r) => r.balance > 0).length },
            { value: 'vencidas', label: 'Vencidas', count: debtBase.filter((r) => r.pay === 'Vencido' && r.status !== 'Anulada').length },
            { value: 'cobradas', label: 'Cobradas', count: base.filter((r) => r.balance === 0 && r.status !== 'Anulada').length },
            ...(debtBase.some((r) => r.consig) || tab === 'liquidar' ? [{ value: 'liquidar' as const, label: 'A liquidar', count: debtBase.filter((r) => r.consig).length }] : []),
          ]} />
          <SearchInput value={q} onChange={setQ} placeholder="Buscar N°, cliente, producto…" className="w-full sm:w-64 sm:ml-auto" />
        </Toolbar>
        <Toolbar className="bg-subtle/60">
          <FilterSelect label="Tipo" value={stype} onChange={setStype} options={SALE_TYPES.map((t) => ({ value: t.value, label: t.value }))} />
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
        {sortedRows.length === 0 ? (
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
              <OperationRow number={r.number} date={r.date} party={r.client} product={r.product} kgs={r.kg} price={r.pricePerKg * opRate(r)} op={r} total={r.total} settled={r.collected} balance={r.balance}
                status={r.pay} settledLabel="Cobrado" icon={<Receipt />} tone="brand" voided={r.status === 'Anulada'} onClick={() => open({ kind: 'view-sale', id: r.id })}
                extra={r.consig ? <Badge tone="warning">A liquidar</Badge> : r.saleType === 'Consignación' ? <Badge tone="neutral">Consignación</Badge> : r.saleType === 'Contado' ? <Badge tone="neutral">Contado</Badge> : undefined}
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
