import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CircleDollarSign, Download, HandCoins, Package, Plus, Receipt, Wallet } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { inRange, payStatus, periodRange, productLabel, saleBalance, saleTotal, type PayStatus } from '@/data/selectors'
import { SALE_STATUSES, type Sale } from '@/data/types'
import { Badge, Button, Card, CardHeader, DataTable, EmptyState, FilterSelect, Metric, PageHeader, SearchInput, Tabs, Toolbar, type Column } from '@/components/ui'
import { BarsChart, Donut, SERIES } from '@/components/charts'
import { PayBadge, SaleStatusBadge } from '@/components/StatusBadges'
import { date, kg, money, money2, monthLabel, moneyShort, number, tons } from '@/lib/format'
import { downloadFile, matches, toCSV } from '@/lib/utils'

type Row = Sale & { total: number; collected: number; balance: number; pay: PayStatus; client: string; product: string }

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

  const totalAmount = inPeriod.reduce((s, r) => s + r.total, 0)
  const totalKg = inPeriod.reduce((s, r) => s + r.kg, 0)
  const collectedPeriod = inPeriod.reduce((s, r) => s + Math.min(r.collected, r.total), 0)
  const pending = valid.reduce((s, r) => s + r.balance, 0)
  const overdue = valid.filter((r) => r.pay === 'Vencido').reduce((s, r) => s + r.balance, 0)

  const monthly = useMemo(() => {
    const t = new Date(today)
    const keys = Array.from({ length: 12 }, (_, i) => { const d = new Date(t.getFullYear(), t.getMonth() - 11 + i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` })
    return keys.map((k) => {
      const ss = valid.filter((s) => s.date.startsWith(k))
      return { key: k, propia: ss.filter((s) => s.activity === 'Producción propia').reduce((a, s) => a + s.total, 0), reventa: ss.filter((s) => s.activity === 'Reventa de cebolla').reduce((a, s) => a + s.total, 0), otros: ss.filter((s) => s.activity !== 'Producción propia' && s.activity !== 'Reventa de cebolla').reduce((a, s) => a + s.total, 0) }
    })
  }, [valid, today])
  const byProduct = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of inPeriod) m.set(r.product, (m.get(r.product) ?? 0) + r.total)
    return [...m.entries()].map(([name, value]) => ({ name, value }))
  }, [inPeriod])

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
    { key: 'pay', header: 'Cobro', sort: (r) => r.pay, cell: (r) => (r.status === 'Anulada' ? <Badge>—</Badge> : <PayBadge status={r.pay === 'Pagado' ? 'Pagado' : r.pay} />) },
  ]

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
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Metric icon={<Receipt />} label={`Total vendido · ${label.toLowerCase()}`} value={money(totalAmount)} sub={`${inPeriod.length} ventas · ${money2(totalKg ? totalAmount / totalKg : 0)}/kg prom.`} />
        <Metric icon={<Package />} label="Kilogramos vendidos" value={tons(totalKg)} sub={`${number(totalKg)} kg`} />
        <Metric icon={<CircleDollarSign />} label="Cobrado de esas ventas" value={money(collectedPeriod)} tone="positive" sub={`${totalAmount ? Math.round((collectedPeriod / totalAmount) * 100) : 0}% del total`} />
        <Metric icon={<Wallet />} label="Pendiente de cobro" value={money(pending)} tone={pending > 0 ? 'warning' : undefined} sub={overdue > 0 ? `${money(overdue)} vencido` : 'Sin vencimientos'} />
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 mb-6">
        <Card className="xl:col-span-2">
          <CardHeader title="Ventas por mes y actividad" subtitle="Últimos 12 meses" actions={<div className="hidden sm:flex gap-3 text-[12px] text-muted">{[['Producción propia', SERIES[0]], ['Reventa', SERIES[1]], ['Otros', SERIES[2]]].map(([l, c]) => <span key={l} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-[3px]" style={{ background: c }} />{l}</span>)}</div>} />
          <div className="px-3 pb-4">
            <BarsChart stacked data={monthly} xKey="key" xFormat={(v) => monthLabel(v)} yFormat={moneyShort} series={[{ key: 'propia', label: 'Producción propia', color: SERIES[0] }, { key: 'reventa', label: 'Reventa', color: SERIES[1] }, { key: 'otros', label: 'Otros', color: SERIES[2] }]} height={230} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Ventas por producto" subtitle={label} />
          <div className="px-5 pb-5">
            {byProduct.length ? <Donut stacked data={byProduct} height={160} /> : <p className="text-muted text-[13px] py-8 text-center">Sin ventas en el período.</p>}
          </div>
        </Card>
      </div>
      <Card className="overflow-hidden">
        <Toolbar>
          <Tabs value={tab} onChange={setTab} items={[
            { value: 'todas', label: 'Todas', count: base.length },
            { value: 'pendientes', label: 'Pendientes de cobro', count: base.filter((r) => r.balance > 0).length },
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
          <span className="ml-auto text-[12.5px] text-muted">{rows.length} ventas · {kg(rows.filter((r) => r.status !== 'Anulada').reduce((s, r) => s + r.kg, 0))}</span>
        </Toolbar>
        <DataTable key={`${tab}${cli}${prod}${q}${status}${onlyPeriod}`} rows={rows} columns={cols} pageSize={15} defaultSort={{ key: 'date', dir: 'desc' }} onRowClick={(r) => open({ kind: 'view-sale', id: r.id })}
          rowClassName={(r) => (r.status === 'Anulada' ? 'opacity-60' : undefined)}
          empty={<EmptyState icon={<Receipt />} title="No hay ventas" description="No se encontraron ventas con estos filtros." action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind: 'sale' })}>Nueva venta</Button>} />} />
      </Card>
    </div>
  )
}
