import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Download, HandCoins, Plus, ShoppingCart, Wallet, X } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { inRange, payStatus, periodRange, productLabel, purchaseBalance, purchaseTotal, type PayStatus } from '@/data/selectors'
import type { Purchase } from '@/data/types'
import { Badge, Button, Card, DataTable, EmptyState, FilterSelect, PageHeader, Ring, SearchInput, StatStrip, SwipeRow, Tabs, Toolbar, type Column } from '@/components/ui'
import { HBarList, SERIES } from '@/components/charts'
import { CommercialChart } from '@/components/CommercialChart'
import { OperationRow } from '@/components/operations'
import { PayBadge } from '@/components/StatusBadges'
import { date, kg, money, money2, monthLabel, moneyShort, number, tons } from '@/lib/format'
import { downloadFile, matches, toCSV } from '@/lib/utils'
import { useListView, viewTabs } from './Ventas'

type Row = Purchase & { total: number; paid: number; balance: number; status: PayStatus; supplier: string; product: string }

export function Compras() {
  const { db, idx, today } = useStore()
  const { period, open } = useUI()
  const [params, setParams] = useSearchParams()
  const { current, label } = periodRange(period, today)
  const [tab, setTab] = useState<'todas' | 'pendientes' | 'vencidas' | 'pagadas'>('todas')
  const [q, setQ] = useState('')
  const [sup, setSup] = useState('')
  const [prod, setProd] = useState('')
  const [onlyPeriod, setOnlyPeriod] = useState(true)
  const [view, setView] = useListView('agromanager:compras-view')
  const [limit, setLimit] = useState(20)
  const navigate = useNavigate()
  const month = params.get('mes') ?? ''
  const setMonth = (m: string) => { const p = new URLSearchParams(params); if (m) p.set('mes', m); else p.delete('mes'); setParams(p, { replace: true }); if (m) setTimeout(() => document.getElementById('historial')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50) }

  useEffect(() => {
    const id = params.get('id')
    if (id) { open({ kind: 'view-purchase', id }); setParams({}, { replace: true }) }
  }, [params, open, setParams])

  const all = useMemo<Row[]>(() => db.purchases.map((p) => {
    const total = purchaseTotal(p)
    const paid = idx.paid.get(p.id) ?? 0
    return { ...p, total, paid, balance: purchaseBalance(p, idx), status: payStatus(total, paid, p.dueDate, today), supplier: idx.byId.supplier.get(p.supplierId)?.name ?? '—', product: productLabel(idx.byId.product.get(p.productId)) }
  }), [db.purchases, idx, today])
  const inPeriod = all.filter((r) => inRange(r.date, current))
  const base = month ? all.filter((r) => r.date.startsWith(month)) : onlyPeriod ? inPeriod : all
  const rows = base.filter((r) =>
    (tab === 'todas' || (tab === 'pendientes' && r.balance > 0) || (tab === 'vencidas' && r.status === 'Vencido') || (tab === 'pagadas' && r.status === 'Pagado')) &&
    (!sup || r.supplierId === sup) && (!prod || r.productId === prod) && matches(q, r.number, r.supplier, r.product, r.notes))
  const sortedRows = useMemo(() => [...rows].sort((a, b) => (a.date === b.date ? b.number.localeCompare(a.number) : b.date.localeCompare(a.date))), [rows])

  const totalAmount = inPeriod.reduce((s, r) => s + r.total, 0)
  const totalKg = inPeriod.reduce((s, r) => s + r.kg, 0)
  const freight = inPeriod.reduce((s, r) => s + r.freight + r.extraCosts, 0)
  const pending = all.reduce((s, r) => s + r.balance, 0)
  const overdue = all.filter((r) => r.status === 'Vencido').reduce((s, r) => s + r.balance, 0)
  const paidPeriod = inPeriod.reduce((s, r) => s + Math.min(r.paid, r.total), 0)
  const paidPct = totalAmount ? (paidPeriod / totalAmount) * 100 : 0

  const topSuppliers = useMemo(() => {
    const m = new Map<string, { v: number; kg: number }>()
    for (const r of inPeriod) { const x = m.get(r.supplierId) ?? { v: 0, kg: 0 }; x.v += r.total; x.kg += r.kg; m.set(r.supplierId, x) }
    return [...m.entries()].sort((a, b) => b[1].v - a[1].v).slice(0, 5).map(([id, x]) => ({ key: id, label: <Link to={`/proveedores/${id}`} className="hover:underline">{idx.byId.supplier.get(id)?.name}</Link>, value: x.v, sub: `${kg(x.kg)} · ${money2(x.v / x.kg)}/kg promedio` }))
  }, [inPeriod, idx])

  const cols: Column<Row>[] = [
    { key: 'number', header: 'N°', sort: (r) => r.number, cell: (r) => <span className="font-medium text-ink whitespace-nowrap">{r.number}</span> },
    { key: 'date', header: 'Fecha', sort: (r) => r.date, cell: (r) => <span className="text-muted whitespace-nowrap">{date(r.date)}</span> },
    { key: 'supplier', header: 'Proveedor', sort: (r) => r.supplier, cell: (r) => <span className="text-ink whitespace-nowrap">{r.supplier}</span> },
    { key: 'product', header: 'Producto', sort: (r) => r.product, cell: (r) => <span className="whitespace-nowrap">{r.product}</span>, hideBelow: 'md' },
    { key: 'kg', header: 'Cantidad', align: 'right', sort: (r) => r.kg, cell: (r) => <span className="whitespace-nowrap">{kg(r.kg)}</span> },
    { key: 'price', header: 'Precio/kg', align: 'right', sort: (r) => r.pricePerKg, cell: (r) => <span className="whitespace-nowrap">{money2(r.pricePerKg)}</span>, hideBelow: '2xl' },
    { key: 'total', header: 'Total', align: 'right', sort: (r) => r.total, cell: (r) => <span className="font-medium text-ink whitespace-nowrap">{money(r.total)}</span> },
    { key: 'balance', header: 'Saldo', align: 'right', sort: (r) => r.balance, cell: (r) => (r.balance > 0 ? <span className="whitespace-nowrap">{money(r.balance)}</span> : <span className="text-faint">—</span>), hideBelow: 'lg' },
    { key: 'status', header: 'Pago', sort: (r) => r.status, cell: (r) => <PayBadge status={r.status} /> },
  ]

  return (
    <div>
      <PageHeader
        title="Compras"
        description="Compras de cebolla y otros productos a terceros. Cada compra suma stock en el depósito de destino."
        actions={
          <>
            <Button icon={<Download className="size-4" />} onClick={() => downloadFile('compras.csv', toCSV(rows.map((r) => ({ Número: r.number, Fecha: date(r.date), Proveedor: r.supplier, Producto: r.product, Kg: r.kg, 'Precio/kg': r.pricePerKg, Flete: r.freight, Gastos: r.extraCosts, Total: r.total, Pagado: r.paid, Saldo: r.balance, Estado: r.status }))))}>Exportar</Button>
            <Button icon={<HandCoins className="size-4" />} onClick={() => open({ kind: 'payment', mode: 'pago' })}>Registrar pago</Button>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind: 'purchase' })}>Nueva compra</Button>
          </>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 mb-7">
        <Card className="xl:col-span-2 overflow-hidden">
          <div className="px-5 pt-5 pb-4 border-b border-line/70">
            <StatStrip items={[
              { label: `Comprado · ${label.toLowerCase()}`, value: money(totalAmount), sub: `${inPeriod.length} compras` },
              { label: 'Kilos comprados', value: tons(totalKg), sub: `${number(totalKg)} kg` },
              { label: 'Costo promedio', value: money2(totalKg ? totalAmount / totalKg : 0), sub: 'por kg, con flete y gastos' },
              { label: 'Fletes y gastos', value: moneyShort(freight), sub: totalAmount ? `${Math.round((freight / totalAmount) * 100)}% del total` : '—' },
            ]} />
          </div>
          <CommercialChart focus="compras" onMonth={(m, which) => (which === 'compras' ? setMonth(m) : navigate(`/ventas?mes=${m}`))} />
        </Card>
        <div className="flex flex-col gap-5">
          <Card padded>
            <h3 className="text-[15px] font-semibold text-ink mb-4">Pagos a proveedores</h3>
            <div className="flex items-center gap-4">
              <Ring value={paidPct} size={88} stroke={8} color={SERIES[1]}>
                <div><div className="text-[17px] font-semibold tabular">{Math.round(paidPct)}%</div><div className="text-[10px] text-muted -mt-0.5">pagado</div></div>
              </Ring>
              <div className="flex-1 text-[12.5px] flex flex-col gap-2">
                <div className="flex justify-between"><span className="text-muted">Pagado del período</span><span className="tabular font-medium">{moneyShort(paidPeriod)}</span></div>
                <div className="flex justify-between"><span className="text-muted">Saldo a pagar</span><span className="tabular font-medium text-warning">{moneyShort(pending)}</span></div>
                <div className="flex justify-between"><span className="text-muted">Vencido</span><span className="tabular font-medium text-negative">{moneyShort(overdue)}</span></div>
              </div>
            </div>
            <Button className="w-full justify-center mt-4" icon={<HandCoins className="size-4" />} onClick={() => setTab('pendientes')}>Ver compras por pagar</Button>
          </Card>
          <Card padded className="flex-1">
            <h3 className="text-[15px] font-semibold text-ink">Proveedores principales</h3>
            <p className="text-[12.5px] text-muted mb-4">{label}</p>
            {topSuppliers.length ? <HBarList items={topSuppliers} color={SERIES[1]} /> : <p className="text-muted text-[13px] py-8 text-center">Sin compras en el período.</p>}
          </Card>
        </div>
      </div>

      <div id="historial" className="flex flex-wrap items-end justify-between gap-3 mb-3 scroll-mt-20">
        <div>
          <h2 className="text-[17px] font-semibold text-ink tracking-[-0.01em]">Historial de compras</h2>
          <p className="text-[12.5px] text-muted mt-0.5">{rows.length} compras · {kg(rows.reduce((s, r) => s + r.kg, 0))} · {money(rows.reduce((s, r) => s + r.total, 0))}</p>
        </div>
        <Tabs value={view} onChange={setView} items={viewTabs} />
      </div>
      <Card className="overflow-hidden">
        <Toolbar>
          <Tabs value={tab} onChange={(v) => { setTab(v); setLimit(20) }} items={[
            { value: 'todas', label: 'Todas', count: base.length },
            { value: 'pendientes', label: 'Por pagar', count: base.filter((r) => r.balance > 0).length },
            { value: 'vencidas', label: 'Vencidas', count: base.filter((r) => r.status === 'Vencido').length },
            { value: 'pagadas', label: 'Pagadas', count: base.filter((r) => r.status === 'Pagado').length },
          ]} />
          <SearchInput value={q} onChange={setQ} placeholder="Buscar N°, proveedor, producto…" className="w-full sm:w-64 sm:ml-auto" />
        </Toolbar>
        <Toolbar className="bg-subtle/60">
          <FilterSelect label="Proveedor" value={sup} onChange={setSup} options={db.suppliers.map((s) => ({ value: s.id, label: s.name }))} />
          <FilterSelect label="Producto" value={prod} onChange={setProd} options={db.products.map((p) => ({ value: p.id, label: productLabel(p) }))} />
          {month ? (
            <Badge tone="brand" className="h-7 gap-2">Mes: {monthLabel(month, true)}<button aria-label="Quitar filtro de mes" onClick={() => setMonth('')} className="cursor-pointer"><X className="size-3.5" /></button></Badge>
          ) : (
            <label className="flex items-center gap-2 text-[13px] text-ink-2 cursor-pointer select-none">
              <input type="checkbox" className="accent-brand-600 size-4" checked={onlyPeriod} onChange={(e) => setOnlyPeriod(e.target.checked)} />
              Sólo {label.toLowerCase()}
            </label>
          )}
        </Toolbar>
        {view === 'tabla' ? (
          <DataTable key={`${tab}${sup}${prod}${q}${onlyPeriod}`} rows={rows} columns={cols} pageSize={15} defaultSort={{ key: 'date', dir: 'desc' }} onRowClick={(r) => open({ kind: 'view-purchase', id: r.id })}
            empty={<EmptyState art="receipt" icon={<ShoppingCart />} title="No hay compras" description="No se encontraron compras con estos filtros." action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind: 'purchase' })}>Nueva compra</Button>} />} />
        ) : sortedRows.length === 0 ? (
          <div className="py-14"><EmptyState art="receipt" icon={<ShoppingCart />} title="No hay compras" description="No se encontraron compras con estos filtros. Probá ampliar el período o registrá una nueva." action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind: 'purchase' })}>Nueva compra</Button>} /></div>
        ) : (
          <div className="divide-y divide-line/70">
            {sortedRows.slice(0, limit).map((r) => (
              <SwipeRow key={r.id} actions={r.balance > 0 ? [{ label: 'Pagar', icon: <Wallet />, tone: 'warning', onClick: () => open({ kind: 'payment', mode: 'pago', partyId: r.supplierId, linkId: r.id }) }] : []}>
                <OperationRow number={r.number} date={r.date} party={r.supplier} product={r.product} kgs={r.kg} price={r.pricePerKg} total={r.total} settled={r.paid} balance={r.balance}
                  status={r.status} settledLabel="Pagado" icon={<ShoppingCart />} tone="info" onClick={() => open({ kind: 'view-purchase', id: r.id })} />
              </SwipeRow>
            ))}
            {sortedRows.length > limit && <div className="flex justify-center py-3"><Button onClick={() => setLimit((n) => n + 30)}>Mostrar más ({sortedRows.length - limit} restantes)</Button></div>}
          </div>
        )}
      </Card>
    </div>
  )
}
