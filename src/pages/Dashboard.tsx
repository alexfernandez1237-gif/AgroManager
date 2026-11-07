import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertCircle, AlertTriangle, ArrowDownLeft, ArrowRight, ArrowUpRight, Banknote, HandCoins, Info, Landmark, Receipt, Scale,
  ShoppingCart, TrendingUp, Wallet, CircleDollarSign, Clock,
} from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import {
  activityBreakdown, computeAlerts, expensesByCategory, kpis, monthlySeries, payStatus, periodRange, productLabel, purchaseTotal, saleTotal,
} from '@/data/selectors'
import { Badge, Card, CardHeader, DataTable, Delta, type Column, type Tone } from '@/components/ui'
import { AreaTrend, BarsChart, Donut, EXPENSE, INCOME, Legend, SERIES } from '@/components/charts'
import { date, kg, money, monthLabel, moneyShort, tons } from '@/lib/format'
import { cn, pctChange } from '@/lib/utils'

interface Recent { id: string; date: string; created: string; description: string; category: string; activity: string; amount: number; sign: 1 | -1; status: string; tone: Tone; open: () => void }

export function Dashboard() {
  const { db, idx, today } = useStore()
  const { period, open } = useUI()
  const { current, label } = periodRange(period, today)
  const k = useMemo(() => kpis(db, period, today), [db, period, today])
  const dataStart = useMemo(() => db.movements.reduce((m, x) => (x.date < m ? x.date : m), today), [db.movements, today])
  const comparable = k.previous.from >= dataStart
  const delta = (c: number, p: number) => (comparable ? pctChange(c, p) : null)

  const series = useMemo(() => monthlySeries(db, 12, today), [db, today])
  const cats = useMemo(() => expensesByCategory(db, current), [db, current])
  const acts = useMemo(() => activityBreakdown(db, current).sort((a, b) => b.income + b.expense - (a.income + a.expense)), [db, current])
  const alerts = useMemo(() => computeAlerts(db, today), [db, today])
  const salesKg = useMemo(() => db.sales.filter((s) => s.status !== 'Anulada' && s.date >= current.from && s.date <= current.to).reduce((s, x) => s + x.kg, 0), [db.sales, current])

  const recent = useMemo<Recent[]>(() => {
    const rows: Recent[] = []
    for (const s of db.sales) {
      const total = saleTotal(s)
      const st = s.status === 'Anulada' ? 'Anulada' : payStatus(total, idx.collected.get(s.id) ?? 0, s.dueDate, today)
      rows.push({ id: s.id, date: s.date, created: s.createdAt, description: `Venta ${s.number} · ${idx.byId.client.get(s.clientId)?.name}`, category: productLabel(idx.byId.product.get(s.productId)), activity: s.activity, amount: total, sign: 1, status: st === 'Pagado' ? 'Cobrada' : st, tone: st === 'Pagado' ? 'positive' : st === 'Vencido' ? 'negative' : st === 'Anulada' ? 'neutral' : 'warning', open: () => open({ kind: 'view-sale', id: s.id }) })
    }
    for (const p of db.purchases) {
      const total = purchaseTotal(p)
      const st = payStatus(total, idx.paid.get(p.id) ?? 0, p.dueDate, today)
      rows.push({ id: p.id, date: p.date, created: p.createdAt, description: `Compra ${p.number} · ${idx.byId.supplier.get(p.supplierId)?.name}`, category: productLabel(idx.byId.product.get(p.productId)), activity: idx.byId.product.get(p.productId)?.line === 'Cebolla' ? 'Reventa de cebolla' : 'Otros productos', amount: total, sign: -1, status: st, tone: st === 'Pagado' ? 'positive' : st === 'Vencido' ? 'negative' : 'warning', open: () => open({ kind: 'view-purchase', id: p.id }) })
    }
    for (const m of db.movements.filter((x) => !x.link)) {
      rows.push({ id: m.id, date: m.date, created: m.createdAt, description: m.description, category: idx.byId.category.get(m.categoryId)?.name ?? '—', activity: m.activity, amount: m.amount, sign: m.type === 'ingreso' ? 1 : -1, status: m.receipt ? 'Registrado' : 'Sin comprobante', tone: m.receipt ? 'neutral' : 'warning', open: () => open({ kind: 'view-movement', id: m.id }) })
    }
    return rows.sort((a, b) => (a.date === b.date ? b.created.localeCompare(a.created) : b.date.localeCompare(a.date))).slice(0, 8)
  }, [db, idx, today, open])

  const user = db.users[0]?.name.split(' ')[0] ?? ''
  const hour = new Date().getHours()
  const greeting = hour < 13 ? 'Buen día' : hour < 20 ? 'Buenas tardes' : 'Buenas noches'

  const kpiItems = [
    { label: 'Ingresos del período', value: k.income.value, d: delta(k.income.value, k.income.prev), icon: <ArrowDownLeft />, desc: 'Cobros de ventas y otros ingresos', to: '/finanzas?tipo=ingreso' },
    { label: 'Egresos del período', value: k.expense.value, d: delta(k.expense.value, k.expense.prev), inverse: true, icon: <ArrowUpRight />, desc: 'Pagos a proveedores, gastos y jornales', to: '/finanzas?tipo=egreso' },
    { label: 'Resultado operativo estimado', value: k.result.value, d: comparable ? (k.result.prev ? ((k.result.value - k.result.prev) / Math.abs(k.result.prev)) * 100 : null) : null, icon: <Scale />, desc: 'Ventas − compras − gastos (devengado)', to: '/informes', signed: true },
    { label: 'Dinero disponible', value: k.cash.value, d: pctChange(k.cash.value, k.cash.prev), icon: <Landmark />, desc: `En ${db.accounts.length} cuentas · caja y bancos`, to: '/config/cuentas' },
    { label: 'Cuentas por cobrar', value: k.receivables.value, d: pctChange(k.receivables.value, k.receivables.prev), icon: <HandCoins />, desc: 'Saldo pendiente de clientes', to: '/clientes' },
    { label: 'Cuentas por pagar', value: k.payables.value, d: pctChange(k.payables.value, k.payables.prev), inverse: true, icon: <Banknote />, desc: 'Proveedores y jornales pendientes', to: '/proveedores' },
  ]

  const quick = [
    { label: 'Nuevo ingreso', icon: <ArrowDownLeft />, tone: 'text-positive bg-positive-soft', action: () => open({ kind: 'movement', type: 'ingreso' }) },
    { label: 'Nuevo egreso', icon: <ArrowUpRight />, tone: 'text-warning bg-warning-soft', action: () => open({ kind: 'movement', type: 'egreso' }) },
    { label: 'Nueva compra', icon: <ShoppingCart />, tone: 'text-info bg-info-soft', action: () => open({ kind: 'purchase' }) },
    { label: 'Nueva venta', icon: <Receipt />, tone: 'text-brand-700 bg-brand-50', action: () => open({ kind: 'sale' }) },
    { label: 'Registrar pago', icon: <Wallet />, tone: 'text-ink-2 bg-black/[0.045]', action: () => open({ kind: 'payment', mode: 'pago' }) },
    { label: 'Registrar cobro', icon: <CircleDollarSign />, tone: 'text-ink-2 bg-black/[0.045]', action: () => open({ kind: 'payment', mode: 'cobro' }) },
  ]

  const recentCols: Column<Recent>[] = [
    { key: 'date', header: 'Fecha', cell: (r) => <span className="text-muted whitespace-nowrap">{date(r.date)}</span>, width: '96px' },
    { key: 'desc', header: 'Descripción', cell: (r) => <span className="text-ink font-medium block min-w-[220px]">{r.description}</span> },
    { key: 'cat', header: 'Categoría', cell: (r) => <span className="whitespace-nowrap">{r.category}</span>, hideBelow: 'lg' },
    { key: 'act', header: 'Actividad', cell: (r) => <span className="whitespace-nowrap text-muted">{r.activity}</span>, hideBelow: '2xl' },
    { key: 'amount', header: 'Importe', align: 'right', cell: (r) => <span className={cn('font-medium whitespace-nowrap', r.sign > 0 ? 'text-positive' : 'text-ink')}>{r.sign > 0 ? '+' : '−'} {money(r.amount)}</span> },
    { key: 'status', header: 'Estado', cell: (r) => <Badge tone={r.tone} dot>{r.status}</Badge>, hideBelow: 'sm' },
  ]

  const actMax = Math.max(1, ...acts.map((a) => Math.max(a.income, a.expense)))
  const alertIcon = (s: string) => (s === 'critical' ? <AlertCircle className="size-4 text-negative" /> : s === 'warning' ? <AlertTriangle className="size-4 text-warning" /> : <Info className="size-4 text-info" />)
  const alertGroups = [
    { key: 'cobro', title: 'Clientes con pagos pendientes' },
    { key: 'pago', title: 'Proveedores por pagar' },
    { key: 'cuadrilla', title: 'Jornales' },
    { key: 'stock', title: 'Stock bajo' },
    { key: 'incompleto', title: 'Operaciones incompletas' },
  ]

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.015em] text-ink">{greeting}{user && `, ${user}`}</h1>
          <p className="text-[13.5px] text-muted mt-1">
            Resumen de <span className="text-ink-2 font-medium lowercase">{label}</span> · {date(current.from === '1900-01-01' ? dataStart : current.from)} al {date(current.to)}
            {!comparable && <span className="text-faint"> · sin período anterior comparable</span>}
          </p>
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 sm:gap-2">
          {quick.map((q) => (
            <button key={q.label} onClick={q.action} className="group flex flex-col sm:flex-row items-center gap-1.5 sm:gap-2 rounded-lg border border-line bg-surface px-2.5 py-2 sm:py-0 sm:h-9 text-[12px] sm:text-[12.5px] font-medium text-ink-2 hover:border-line-strong hover:text-ink shadow-xs transition-colors cursor-pointer">
              <span className={cn('size-6 sm:size-5 rounded-md grid place-items-center [&>svg]:size-3.5', q.tone)}>{q.icon}</span>
              <span className="whitespace-nowrap">{q.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* KPIs en una sola superficie */}
      <Card className="overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-px bg-line">
          {kpiItems.map((it) => (
            <Link key={it.label} to={it.to} className="group bg-surface px-5 py-4.5 hover:bg-subtle transition-colors">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[12.5px] text-muted">
                  <span className="[&>svg]:size-3.5 text-faint">{it.icon}</span>
                  {it.label}
                </div>
                <ArrowRight className="size-3.5 text-faint opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
              <div className={cn('mt-2 text-[24px] font-semibold tracking-[-0.02em] tabular', it.signed && it.value < 0 ? 'text-negative' : 'text-ink')}>{money(it.value)}</div>
              <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                <Delta value={it.d} inverse={it.inverse} />
                <span className="text-[12px] text-muted">{it.d === null ? '' : 'vs. período anterior'}</span>
              </div>
              <div className="text-[12px] text-faint mt-1.5">{it.desc}</div>
            </Link>
          ))}
        </div>
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Evolución de ingresos y egresos"
            subtitle="Últimos 12 meses · movimientos de caja y bancos"
            actions={<Legend items={[{ label: 'Ingresos', color: INCOME }, { label: 'Egresos', color: EXPENSE }]} />}
          />
          <div className="px-3 pb-4">
            <BarsChart data={series} xKey="key" xFormat={(v) => monthLabel(v)} series={[{ key: 'ingresos', label: 'Ingresos', color: INCOME }, { key: 'egresos', label: 'Egresos', color: EXPENSE }]} height={280} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Gastos por categoría" subtitle={label} actions={<Link to="/finanzas?tipo=egreso" className="text-[12.5px] text-brand-700 hover:underline">Ver detalle</Link>} />
          <div className="px-5 pb-5">
            {cats.length ? <Donut stacked data={cats.map((c) => ({ name: c.name, value: c.value }))} height={176} centerLabel="Egresos" /> : <p className="text-muted text-[13px] py-10 text-center">Sin egresos en el período.</p>}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <Card>
          <CardHeader
            title="Evolución de ventas"
            subtitle={<>Facturación mensual · {tons(salesKg)} vendidas en el período</>}
            actions={<Link to="/ventas" className="text-[12.5px] text-brand-700 hover:underline">Ir a ventas</Link>}
          />
          <div className="px-3 pb-4">
            <AreaTrend data={series} xKey="key" xFormat={(v) => monthLabel(v)} series={[{ key: 'ventas', label: 'Ventas', color: SERIES[0] }]} height={240} />
          </div>
        </Card>
        <Card>
          <CardHeader
            title="Distribución por actividad"
            subtitle={`Ingresos y egresos de ${label.toLowerCase()}`}
            actions={<Legend items={[{ label: 'Ingresos', color: INCOME }, { label: 'Egresos', color: EXPENSE }]} />}
          />
          <div className="px-5 pb-5 flex flex-col gap-4">
            {acts.map((a) => (
              <div key={a.activity}>
                <div className="flex items-baseline justify-between gap-3 mb-1.5">
                  <span className="text-[13px] font-medium text-ink">{a.activity}</span>
                  <span className={cn('text-[12.5px] tabular font-medium', a.result >= 0 ? 'text-positive' : 'text-negative')}>{a.result >= 0 ? '+' : '−'} {moneyShort(Math.abs(a.result)).replace('-', '')}</span>
                </div>
                <div className="flex flex-col gap-1">
                  {[{ v: a.income, c: INCOME, l: 'Ingresos' }, { v: a.expense, c: EXPENSE, l: 'Egresos' }].map((b) => (
                    <div key={b.l} className="flex items-center gap-2" title={`${b.l}: ${money(b.v)}`}>
                      <div className="flex-1 h-2 rounded-full bg-black/[0.04] overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${(b.v / actMax) * 100}%`, background: b.c }} />
                      </div>
                      <span className="w-[72px] text-right text-[11.5px] text-muted tabular">{moneyShort(b.v)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {!acts.length && <p className="text-muted text-[13px] py-10 text-center">Sin movimientos en el período.</p>}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <Card className="xl:col-span-2 overflow-hidden">
          <CardHeader title="Actividad reciente" subtitle="Últimas operaciones registradas" actions={<Link to="/finanzas" className="text-[12.5px] text-brand-700 hover:underline">Ver todos los movimientos</Link>} />
          <DataTable rows={recent} columns={recentCols} pageSize={8} onRowClick={(r) => r.open()} />
        </Card>
        <Card className="overflow-hidden">
          <CardHeader title="Alertas y pendientes" subtitle={`${alerts.filter((a) => a.severity !== 'info').length} requieren atención`} />
          <div className="max-h-[480px] overflow-y-auto scrollbar-thin pb-2">
            {alertGroups.map((g) => {
              const items = alerts.filter((a) => a.kind === g.key)
              if (!items.length) return null
              return (
                <div key={g.key} className="mb-1">
                  <div className="px-5 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">{g.title}</div>
                  {items.slice(0, 4).map((a) => (
                    <Link key={a.id} to={a.to} className="flex items-start gap-3 px-5 py-2 hover:bg-subtle">
                      <span className="mt-0.5">{alertIcon(a.severity)}</span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-[13px] text-ink truncate">{a.title}</span>
                        <span className="block text-[12px] text-muted">{a.detail}</span>
                      </span>
                      {a.amount !== undefined && <span className="text-[12.5px] font-medium tabular text-ink-2 whitespace-nowrap">{moneyShort(a.amount)}</span>}
                    </Link>
                  ))}
                </div>
              )
            })}
            {!alerts.length && (
              <div className="px-5 py-10 text-center text-[13px] text-muted">
                <Clock className="size-5 mx-auto mb-2 text-faint" />
                Todo al día.
              </div>
            )}
          </div>
        </Card>
      </div>

      <p className="text-[12px] text-faint flex items-center gap-1.5">
        <TrendingUp className="size-3.5" /> Stock actual total: {kg(db.harvests.reduce((s, h) => s + h.kg, 0) + db.purchases.reduce((s, p) => s + p.kg, 0) + db.adjustments.reduce((s, a) => s + a.kg, 0) - db.sales.filter((s) => s.status !== 'Anulada').reduce((s, x) => s + x.kg, 0))} · Datos de demostración
      </p>
    </div>
  )
}
