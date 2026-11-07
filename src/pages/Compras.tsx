import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Download, HandCoins, Package, Plus, Scale, ShoppingCart, Wallet } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { inRange, payStatus, periodRange, productLabel, purchaseBalance, purchaseTotal, type PayStatus } from '@/data/selectors'
import type { Purchase } from '@/data/types'
import { Button, Card, CardHeader, DataTable, EmptyState, FilterSelect, Metric, PageHeader, SearchInput, Tabs, Toolbar, type Column } from '@/components/ui'
import { BarsChart, HBarList, SERIES } from '@/components/charts'
import { PayBadge } from '@/components/StatusBadges'
import { date, kg, money, money2, monthLabel, number, tons } from '@/lib/format'
import { downloadFile, matches, toCSV } from '@/lib/utils'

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
  const base = onlyPeriod ? inPeriod : all
  const rows = base.filter((r) =>
    (tab === 'todas' || (tab === 'pendientes' && r.balance > 0) || (tab === 'vencidas' && r.status === 'Vencido') || (tab === 'pagadas' && r.status === 'Pagado')) &&
    (!sup || r.supplierId === sup) && (!prod || r.productId === prod) && matches(q, r.number, r.supplier, r.product, r.notes))

  const totalAmount = inPeriod.reduce((s, r) => s + r.total, 0)
  const totalKg = inPeriod.reduce((s, r) => s + r.kg, 0)
  const pending = all.reduce((s, r) => s + r.balance, 0)
  const overdue = all.filter((r) => r.status === 'Vencido').reduce((s, r) => s + r.balance, 0)

  const monthly = useMemo(() => {
    const t = new Date(today)
    const keys = Array.from({ length: 12 }, (_, i) => { const d = new Date(t.getFullYear(), t.getMonth() - 11 + i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` })
    return keys.map((k) => {
      const ps = all.filter((p) => p.date.startsWith(k))
      return { key: k, kg: ps.reduce((s, p) => s + p.kg, 0) }
    })
  }, [all, today])
  const topSuppliers = useMemo(() => {
    const m = new Map<string, { v: number; kg: number }>()
    for (const r of inPeriod) { const x = m.get(r.supplierId) ?? { v: 0, kg: 0 }; x.v += r.total; x.kg += r.kg; m.set(r.supplierId, x) }
    return [...m.entries()].sort((a, b) => b[1].v - a[1].v).slice(0, 5).map(([id, x]) => ({ key: id, label: idx.byId.supplier.get(id)?.name ?? '', value: x.v, sub: `${kg(x.kg)} · ${money2(x.v / x.kg)}/kg promedio` }))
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
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Metric icon={<ShoppingCart />} label={`Total comprado · ${label.toLowerCase()}`} value={money(totalAmount)} sub={`${inPeriod.length} compras`} />
        <Metric icon={<Package />} label="Kilogramos comprados" value={tons(totalKg)} sub={`${number(totalKg)} kg`} />
        <Metric icon={<Scale />} label="Costo promedio por kg" value={money2(totalKg ? totalAmount / totalKg : 0)} sub="Incluye flete y gastos" />
        <Metric icon={<Wallet />} label="Pendiente de pago" value={money(pending)} tone={pending > 0 ? 'warning' : undefined} sub={overdue > 0 ? `${money(overdue)} vencido` : 'Sin vencimientos'} />
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 mb-6">
        <Card className="xl:col-span-2">
          <CardHeader title="Kilogramos comprados por mes" subtitle="Últimos 12 meses" />
          <div className="px-3 pb-4">
            <BarsChart data={monthly} xKey="key" xFormat={(v) => monthLabel(v)} yFormat={(v) => `${number(v / 1000)} t`} valueFormat={kg} series={[{ key: 'kg', label: 'Comprado', color: SERIES[1] }]} height={220} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Proveedores principales" subtitle={label} />
          <div className="px-5 pb-5">
            {topSuppliers.length ? <HBarList items={topSuppliers} color={SERIES[1]} /> : <p className="text-muted text-[13px] py-8 text-center">Sin compras en el período.</p>}
          </div>
        </Card>
      </div>
      <Card className="overflow-hidden">
        <Toolbar>
          <Tabs value={tab} onChange={setTab} items={[
            { value: 'todas', label: 'Todas', count: base.length },
            { value: 'pendientes', label: 'Pendientes de pago', count: base.filter((r) => r.balance > 0).length },
            { value: 'vencidas', label: 'Vencidas', count: base.filter((r) => r.status === 'Vencido').length },
            { value: 'pagadas', label: 'Pagadas', count: base.filter((r) => r.status === 'Pagado').length },
          ]} />
          <SearchInput value={q} onChange={setQ} placeholder="Buscar N°, proveedor, producto…" className="w-full sm:w-64 sm:ml-auto" />
        </Toolbar>
        <Toolbar className="bg-subtle/60">
          <FilterSelect label="Proveedor" value={sup} onChange={setSup} options={db.suppliers.map((s) => ({ value: s.id, label: s.name }))} />
          <FilterSelect label="Producto" value={prod} onChange={setProd} options={db.products.map((p) => ({ value: p.id, label: productLabel(p) }))} />
          <label className="flex items-center gap-2 text-[13px] text-ink-2 cursor-pointer select-none">
            <input type="checkbox" className="accent-brand-600 size-4" checked={onlyPeriod} onChange={(e) => setOnlyPeriod(e.target.checked)} />
            Sólo {label.toLowerCase()}
          </label>
          <span className="ml-auto text-[12.5px] text-muted">{rows.length} compras · {kg(rows.reduce((s, r) => s + r.kg, 0))} · {money(rows.reduce((s, r) => s + r.total, 0))}</span>
        </Toolbar>
        <DataTable key={`${tab}${sup}${prod}${q}${onlyPeriod}`} rows={rows} columns={cols} pageSize={15} defaultSort={{ key: 'date', dir: 'desc' }} onRowClick={(r) => open({ kind: 'view-purchase', id: r.id })}
          empty={<EmptyState icon={<ShoppingCart />} title="No hay compras" description="No se encontraron compras con estos filtros." action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind: 'purchase' })}>Nueva compra</Button>} />} />
      </Card>
    </div>
  )
}
