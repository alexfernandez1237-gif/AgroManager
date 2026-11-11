import { useMemo, useState, type ReactNode } from 'react'
import { OnboardingWizard, useIsEmptyCompany } from '@/components/Onboarding'
import { CustomizeDashboard, SMALL, useDashboardLayout, type WidgetId } from '@/components/DashboardLayout'
import { Link, useNavigate } from 'react-router-dom'
import {
  AlertCircle, AlertTriangle, ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, Banknote, Boxes, CalendarRange, CheckCircle2,
  CircleDollarSign, HandCoins, Info, Receipt, Scale, Rocket, ShoppingCart, SlidersHorizontal, Sprout, Wallet,
} from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI, type Overlay } from '@/components/layout/ui-state'
import {
  cashSeries, computeAlerts, expensesByCategory, inRange, kpis, monthlySeries, payStatus, payablesAt, periodRange,
  productLabel, purchaseTotal, receivablesAt, saleTotal, stockByProduct, stockLevels, type Alert,
} from '@/data/selectors'
import { lotStats } from '@/data/production'
import { WeatherCard } from '@/components/Weather'
import { CountUp } from '@/components/charts/money'
import { Badge, Button, Card, IconBox, KpiTile, Ring, StackBar, Tabs, Timeline, Tip, type IconTone, type TimelineItem } from '@/components/ui'
import { AreaTrend, EXPENSE, INCOME, MirrorBars, OTHER, SERIES } from '@/components/charts'
import { addDays, date, dateShort, dayLabel, diffDays, kg, money, money2, monthLabel, moneyShort, number, parseDate, tons } from '@/lib/format'
import { cn, pctChange } from '@/lib/utils'

function monthEnds(today: string, n: number) {
  const t = parseDate(today)
  const out: string[] = []
  for (let i = n - 1; i >= 1; i--) {
    const d = new Date(t.getFullYear(), t.getMonth() - i + 1, 0)
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)
  }
  out.push(today)
  return out
}

export function Dashboard() {
  const [layout, setLayout] = useDashboardLayout()
  const [customize, setCustomize] = useState(false)
  const empty = useIsEmptyCompany()
  const [wizard, setWizard] = useState(false)
  const { db, idx, today } = useStore()
  const { period, open } = useUI()
  const navigate = useNavigate()
  const { current, label } = periodRange(period, today)
  const k = useMemo(() => kpis(db, period, today), [db, period, today])
  const dataStart = useMemo(() => db.movements.reduce((m, x) => (x.date < m ? x.date : m), today), [db.movements, today])
  const comparable = k.previous.from >= dataStart
  const delta = (c: number, p: number) => (comparable ? pctChange(c, p) : null)

  const series = useMemo(() => monthlySeries(db, 12, today), [db, today])
  const balanceTrend = useMemo(() => {
    const ends = monthEnds(today, 6)
    return { rec: ends.map((d) => receivablesAt(db, d)), pay: ends.map((d) => payablesAt(db, d)) }
  }, [db, today])

  const cashDays = Math.min(365, Math.max(30, diffDays(today, current.from === '1900-01-01' ? addDays(today, -364) : current.from) + 1))
  const cash = useMemo(() => cashSeries(db, cashDays, today), [db, cashDays, today])
  const cashStart = cash[0]?.saldo ?? 0
  const cashNow = k.cash.value
  const accountSegs = db.accounts.map((a, i) => ({ label: a.name, value: Math.max(0, cashSeries(db, 1, today, a.id)[0].saldo), color: SERIES[i] ?? OTHER, onClick: () => navigate('/config/cuentas') }))

  const alerts = useMemo(() => computeAlerts(db, today), [db, today])
  const urgent = alerts.filter((a) => a.severity !== 'info')
  const overdueRec = useMemo(() => db.sales.filter((s) => s.dueDate < today).reduce((t, s) => t + Math.max(0, saleTotal(s) - (idx.collected.get(s.id) ?? 0)) * (s.status === 'Anulada' ? 0 : 1), 0), [db.sales, idx, today])

  // Comercial
  const [comRange, setComRange] = useState<'6' | '12'>('6')
  const inPer = <T extends { date: string }>(xs: T[]) => xs.filter((x) => inRange(x.date, current))
  const sales = inPer(db.sales.filter((s) => s.status !== 'Anulada'))
  const purchases = inPer(db.purchases)
  const sKg = sales.reduce((a, s) => a + s.kg, 0)
  const pKg = purchases.reduce((a, p) => a + p.kg, 0)
  const sAmt = sales.reduce((a, s) => a + saleTotal(s), 0)
  const pAmt = purchases.reduce((a, p) => a + purchaseTotal(p), 0)
  const onionSales = sales.filter((s) => idx.byId.product.get(s.productId)?.line === 'Cebolla')
  const onionPur = purchases.filter((p) => idx.byId.product.get(p.productId)?.line === 'Cebolla')
  const avgSale = onionSales.reduce((a, s) => a + s.kg, 0) ? onionSales.reduce((a, s) => a + saleTotal(s), 0) / onionSales.reduce((a, s) => a + s.kg, 0) : 0
  const avgBuy = onionPur.reduce((a, p) => a + p.kg, 0) ? onionPur.reduce((a, p) => a + purchaseTotal(p), 0) / onionPur.reduce((a, p) => a + p.kg, 0) : 0

  // Línea de tiempo
  const timeline = useMemo<TimelineItem[]>(() => {
    type Row = TimelineItem & { created: string }
    const rows: Row[] = []
    for (const s of db.sales) {
      const st = s.status === 'Anulada' ? null : payStatus(saleTotal(s), idx.collected.get(s.id) ?? 0, s.dueDate, today)
      rows.push({ id: s.id, date: s.date, created: s.createdAt, icon: <Receipt />, tone: 'brand', title: <>Venta <b className="font-medium">{s.number}</b> a {idx.byId.client.get(s.clientId)?.name}</>, sub: `${kg(s.kg)} de ${productLabel(idx.byId.product.get(s.productId))}`, amount: <span className="text-ink">{money(saleTotal(s))}</span>, badge: st && st !== 'Pagado' ? <Badge tone={st === 'Vencido' ? 'negative' : 'warning'}>{st === 'Pendiente' ? 'A cobrar' : st}</Badge> : undefined, onClick: () => open({ kind: 'view-sale', id: s.id }) })
    }
    for (const p of db.purchases) {
      const st = payStatus(purchaseTotal(p), idx.paid.get(p.id) ?? 0, p.dueDate, today)
      rows.push({ id: p.id, date: p.date, created: p.createdAt, icon: <ShoppingCart />, tone: 'info', title: <>Compra <b className="font-medium">{p.number}</b> a {idx.byId.supplier.get(p.supplierId)?.name}</>, sub: `${kg(p.kg)} de ${productLabel(idx.byId.product.get(p.productId))}`, amount: <span className="text-ink">{money(purchaseTotal(p))}</span>, badge: st !== 'Pagado' ? <Badge tone={st === 'Vencido' ? 'negative' : 'warning'}>{st === 'Pendiente' ? 'A pagar' : st}</Badge> : undefined, onClick: () => open({ kind: 'view-purchase', id: p.id }) })
    }
    const seenTransfer = new Set<string>()
    for (const m of db.movements) {
      if (m.link?.kind === 'sale' && m.type === 'egreso') continue
      if (m.transferId) {
        if (seenTransfer.has(m.transferId)) continue
        seenTransfer.add(m.transferId)
        rows.push({ id: m.id, date: m.date, created: m.createdAt, icon: <ArrowLeftRight />, tone: 'transfer', title: m.description, sub: 'Transferencia entre cuentas', amount: <span className="text-transfer">{money(m.amount)}</span>, onClick: () => open({ kind: 'view-movement', id: m.id }) })
        continue
      }
      const inc = m.type === 'ingreso'
      rows.push({ id: m.id, date: m.date, created: m.createdAt, icon: inc ? <ArrowDownLeft /> : <ArrowUpRight />, tone: inc ? 'positive' : 'warning', title: m.description, sub: `${idx.byId.category.get(m.categoryId)?.name ?? ''} · ${idx.byId.account.get(m.accountId)?.name ?? ''}`, amount: <span className={inc ? 'text-positive' : 'text-ink'}>{inc ? '+' : '−'} {money(m.amount)}</span>, onClick: () => open({ kind: 'view-movement', id: m.id }) })
    }
    return rows.sort((a, b) => (a.date === b.date ? b.created.localeCompare(a.created) : b.date.localeCompare(a.date))).slice(0, 9)
  }, [db, idx, today, open])

  // Stock
  const byProd = useMemo(() => stockByProduct(stockLevels(db)), [db])
  const stockMax = Math.max(1, ...db.products.map((p) => byProd.get(p.id) ?? 0))

  // Campaña en curso
  const camp = db.campaigns.find((c) => c.status === 'En curso')
  const lstats = useMemo(() => lotStats(db, idx).filter((s) => s.lot.campaignId === camp?.id), [db, idx, camp?.id])
  const campHa = lstats.reduce((s, l) => s + l.lot.hectares, 0)
  const campCost = lstats.reduce((s, l) => s + l.cost, 0)
  const campExp = lstats.reduce((s, l) => s + l.expectedKg, 0)
  const campProg = camp?.endDate ? Math.max(0, Math.min(100, (diffDays(today, camp.startDate) / Math.max(1, diffDays(camp.endDate, camp.startDate))) * 100)) : 0

  const cats = useMemo(() => expensesByCategory(db, current), [db, current])
  const catSegs = [...cats.slice(0, 5).map((c, i) => ({ label: c.name, value: c.value, color: SERIES[i] })), ...(cats.length > 5 ? [{ label: 'Otros', value: cats.slice(5).reduce((s, c) => s + c.value, 0), color: OTHER }] : [])]
    .map((s) => ({ ...s, onClick: () => navigate('/finanzas?tipo=egreso') }))

  const user = db.users[0]?.name.split(' ')[0] ?? ''
  const hour = new Date().getHours()
  const greeting = hour < 13 ? 'Buen día' : hour < 20 ? 'Buenas tardes' : 'Buenas noches'

  const quick: { label: string; hint: string; icon: React.ReactNode; tone: IconTone; o: Overlay }[] = [
    { label: 'Nueva venta', hint: 'Descuenta stock', icon: <Receipt />, tone: 'brand', o: { kind: 'sale' } },
    { label: 'Nueva compra', hint: 'Suma stock', icon: <ShoppingCart />, tone: 'info', o: { kind: 'purchase' } },
    { label: 'Registrar cobro', hint: 'De un cliente', icon: <CircleDollarSign />, tone: 'positive', o: { kind: 'payment', mode: 'cobro' } },
    { label: 'Registrar pago', hint: 'A un proveedor', icon: <Wallet />, tone: 'warning', o: { kind: 'payment', mode: 'pago' } },
    { label: 'Nuevo ingreso', hint: 'Otros ingresos', icon: <ArrowDownLeft />, tone: 'positive', o: { kind: 'movement', type: 'ingreso' } },
    { label: 'Nuevo egreso', hint: 'Gastos', icon: <ArrowUpRight />, tone: 'warning', o: { kind: 'movement', type: 'egreso' } },
  ]

  const alertAction = (a: Alert): { label: string; run: () => void } | null => {
    const id = a.id.split('-').slice(1).join('-')
    if (a.kind === 'cobro') return { label: 'Cobrar', run: () => open({ kind: 'payment', mode: 'cobro', partyId: id }) }
    if (a.kind === 'pago') return { label: 'Pagar', run: () => open({ kind: 'payment', mode: 'pago', partyId: id }) }
    return null
  }

  const W: Record<WidgetId, ReactNode> = {
    hero: (
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <Card className="xl:col-span-2 overflow-hidden">
          <div className="px-6 pt-5 flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-[13px] text-muted flex items-center gap-1.5"><Banknote className="size-4 text-faint" /> Dinero disponible</div>
              <div className="mt-1.5 text-[34px] leading-none font-semibold tracking-[-0.03em] tabular text-ink"><CountUp value={cashNow} /></div>
              <div className="mt-2 flex items-center gap-2 text-[12.5px]">
                <span className={cn('inline-flex items-center gap-1 font-medium tabular', cashNow >= cashStart ? 'text-positive' : 'text-negative')}>
                  {cashNow >= cashStart ? <ArrowUpRight className="size-3.5" /> : <ArrowDownLeft className="size-3.5" />}
                  {money(Math.abs(cashNow - cashStart))}
                </span>
                <span className="text-muted">desde el {date(cash[0]?.date ?? today)}</span>
              </div>
            </div>
            <div className="flex gap-6 text-[12.5px]">
              <div><div className="text-muted">Ingresos</div><div className="text-[15px] font-semibold tabular text-positive mt-0.5">+ {moneyShort(k.income.value)}</div></div>
              <div><div className="text-muted">Egresos</div><div className="text-[15px] font-semibold tabular text-ink mt-0.5">− {moneyShort(k.expense.value)}</div></div>
            </div>
          </div>
          <div className="px-2 mt-3">
            <AreaTrend data={cash} xKey="date" xFormat={dateShort} labelFormat={(v) => date(v)} series={[{ key: 'saldo', label: 'Saldo total', color: SERIES[0] }]} height={230} fitDomain />
          </div>
          <div className="px-6 pb-5 pt-2 border-t border-line/70">
            <div className="text-[12px] text-muted mb-2.5 mt-2">Distribución por cuenta</div>
            <StackBar segments={accountSegs} format={money} height={8} />
          </div>
        </Card>

        <div data-tour="attention" className="flex flex-col min-w-0">
        <Card className="flex flex-col overflow-hidden flex-1">
          <div className="px-5 pt-5 pb-3 flex items-center justify-between">
            <div>
              <h3 className="text-[15px] font-semibold text-ink">Requiere atención</h3>
              <p className="text-[12.5px] text-muted mt-0.5">{urgent.length ? `${urgent.length} pendientes prioritarios` : 'Todo al día'}</p>
            </div>
            {urgent.length > 0 && <span className="size-8 rounded-full bg-negative-soft text-negative grid place-items-center text-[13px] font-semibold tabular">{urgent.length}</span>}
          </div>
          <div className="flex-1 overflow-y-auto scrollbar-thin max-h-[420px] px-2 pb-2">
            {alerts.length === 0 && (
              <div className="flex flex-col items-center text-center py-12 text-muted text-[13px]">
                <CheckCircle2 className="size-8 text-positive mb-2 animate-check" /> No hay pendientes. ¡Buen trabajo!
              </div>
            )}
            {alerts.slice(0, 8).map((a) => {
              const act = alertAction(a)
              return (
                <div key={a.id} className="group flex items-start gap-3 rounded-xl px-3 py-2.5 hover:bg-ink/[0.03] transition-colors">
                  <span className="mt-0.5">{a.severity === 'critical' ? <AlertCircle className="size-4 text-negative" /> : a.severity === 'warning' ? <AlertTriangle className="size-4 text-warning" /> : <Info className="size-4 text-info" />}</span>
                  <Link to={a.to} className="flex-1 min-w-0">
                    <span className="block text-[13px] text-ink font-medium truncate">{a.title}</span>
                    <span className="block text-[12px] text-muted">{a.detail}{a.amount !== undefined && <> · <span className="tabular text-ink-2 whitespace-nowrap">{money(a.amount)}</span></>}</span>
                  </Link>
                  {act ? (
                    <Button size="sm" variant="secondary" className="h-7 px-2 text-[12px] opacity-80 group-hover:opacity-100" onClick={act.run}>{act.label}</Button>
                  ) : (
                    <Link to={a.to} aria-label="Ver" className="p-1 rounded-md text-faint hover:text-ink"><ArrowRight className="size-4" /></Link>
                  )}
                </div>
              )
            })}
          </div>
          {alerts.length > 8 && <div className="px-5 py-2.5 border-t border-line text-[12px] text-muted">+{alerts.length - 8} más en notificaciones</div>}
        </Card>
        </div>
      </div>
    ),
    kpis: (
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 stagger">
        <KpiTile to="/finanzas?tipo=ingreso" icon={<ArrowDownLeft />} label="Ingresos" value={<CountUp value={k.income.value} />} delta={delta(k.income.value, k.income.prev)} spark={series.map((s) => s.ingresos)} sparkColor={INCOME} hint="Cobros de ventas y otros ingresos efectivamente registrados (criterio caja)." />
        <KpiTile to="/finanzas?tipo=egreso" icon={<ArrowUpRight />} label="Egresos" value={<CountUp value={k.expense.value} />} delta={delta(k.expense.value, k.expense.prev)} inverse spark={series.map((s) => s.egresos)} sparkColor={EXPENSE} hint="Pagos a proveedores, gastos y jornales pagados." />
        <KpiTile to="/informes" icon={<Scale />} label="Resultado operativo" value={<CountUp value={k.result.value} />} tone={k.result.value < 0 ? 'negative' : undefined} delta={comparable && k.result.prev ? ((k.result.value - k.result.prev) / Math.abs(k.result.prev)) * 100 : null} spark={series.map((s) => s.ventas - s.compras)} sparkColor={SERIES[3]} hint="Estimado por devengado: ventas − compras − jornales − gastos del período, aunque no estén cobrados o pagados." />
        <KpiTile to="/clientes" icon={<HandCoins />} label="Por cobrar" value={<CountUp value={k.receivables.value} />} delta={pctChange(k.receivables.value, k.receivables.prev)} inverse spark={balanceTrend.rec} sparkColor={SERIES[1]} foot={overdueRec ? <span className="text-negative">{moneyShort(overdueRec)} vencido</span> : 'Sin vencimientos'} />
        <KpiTile to="/proveedores" icon={<Wallet />} label="Por pagar" value={<CountUp value={k.payables.value} />} delta={pctChange(k.payables.value, k.payables.prev)} inverse spark={balanceTrend.pay} sparkColor={SERIES[2]} foot="Proveedores y jornales" className="col-span-2 lg:col-span-1 xl:col-span-1" />
      </div>
    ),
    quick: (
      <div>
        <div className="text-[12px] font-semibold uppercase tracking-[0.06em] text-faint mb-2.5">Accesos rápidos</div>
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5">
          {quick.map((q) => (
            <button key={q.label} onClick={() => open(q.o)} className="group lift flex items-center gap-3 rounded-2xl border border-line/80 bg-surface px-3.5 py-3 text-left shadow-card hover:border-line-strong cursor-pointer">
              <IconBox tone={q.tone}>{q.icon}</IconBox>
              <span className="min-w-0">
                <span className="block text-[13px] font-medium text-ink truncate">{q.label}</span>
                <span className="block text-[11.5px] text-muted truncate">{q.hint}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    ),
    commercial: (
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <Card className="xl:col-span-2">
          <div className="px-6 pt-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-[15px] font-semibold text-ink">Actividad comercial</h3>
              <p className="text-[12.5px] text-muted mt-0.5">Kilos vendidos y comprados por mes</p>
            </div>
            <Tabs value={comRange} onChange={setComRange} items={[{ value: '6', label: '6 meses' }, { value: '12', label: '12 meses' }]} />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-line/70 mx-6 mt-4 rounded-xl overflow-hidden border border-line/70">
            {[
              { l: 'Vendido', v: tons(sKg), s: moneyShort(sAmt), to: '/ventas' },
              { l: 'Comprado', v: tons(pKg), s: moneyShort(pAmt), to: '/compras' },
              { l: 'Precio venta cebolla', v: avgSale ? `${money2(avgSale)}` : '—', s: 'por kg, promedio' },
              { l: 'Costo compra cebolla', v: avgBuy ? `${money2(avgBuy)}` : '—', s: avgSale && avgBuy ? <span className={avgSale >= avgBuy ? 'text-positive' : 'text-negative'}>{avgSale >= avgBuy ? '+' : ''}{money2(avgSale - avgBuy)} de diferencia/kg</span> : 'por kg, con flete' },
            ].map((x) => {
              const inner = (<><div className="text-[11.5px] text-muted">{x.l}</div><div className="text-[17px] font-semibold tabular text-ink mt-0.5">{x.v}</div><div className="text-[11.5px] text-faint mt-0.5 truncate">{x.s}</div></>)
              return x.to ? <Link key={x.l} to={x.to} className="bg-surface px-4 py-3 hover:bg-subtle transition-colors">{inner}</Link> : <div key={x.l} className="bg-surface px-4 py-3">{inner}</div>
            })}
          </div>
          <div className="flex items-center gap-4 px-6 mt-4 text-[12px] text-muted">
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-[3px]" style={{ background: SERIES[0] }} />Vendido (arriba)</span>
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-[3px]" style={{ background: SERIES[1] }} />Comprado (abajo)</span>
            <span className="ml-auto text-faint hidden sm:inline">Tocá una barra para ver ese mes</span>
          </div>
          <div className="px-3 pb-4">
            <MirrorBars data={series.slice(comRange === '6' ? -6 : -12)} xKey="key" xFormat={(v) => monthLabel(v)} up={{ key: 'kgVendidos', label: 'Vendido', color: SERIES[0] }} down={{ key: 'kgComprados', label: 'Comprado', color: SERIES[1] }} yFormat={(v) => `${number(v / 1000)} t`} valueFormat={kg} height={250} onBarClick={(r, w) => navigate(`/${w === 'up' ? 'ventas' : 'compras'}?mes=${r.key}`)} />
          </div>
        </Card>

        <Card className="flex flex-col">
          <div className="px-5 pt-5 pb-2 flex items-center justify-between">
            <div>
              <h3 className="text-[15px] font-semibold text-ink">Actividad reciente</h3>
              <p className="text-[12.5px] text-muted mt-0.5">Últimas operaciones registradas</p>
            </div>
            <Link to="/finanzas" className="text-[12.5px] text-brand-700 hover:underline">Ver todo</Link>
          </div>
          <div className="px-3 pb-4 flex-1 overflow-y-auto scrollbar-thin max-h-[430px]">
            <Timeline items={timeline} dayLabel={dayLabel(today)} dense />
          </div>
        </Card>
      </div>
    ),
    weather: <WeatherCard />,
    stock: (
        <Card padded>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2.5"><IconBox tone="brand" size="sm"><Boxes /></IconBox><h3 className="text-[15px] font-semibold text-ink">Stock disponible</h3></div>
            <Link to="/stock" className="text-[12.5px] text-brand-700 hover:underline">Ver stock</Link>
          </div>
          <ul className="flex flex-col gap-3">
            {db.products.map((p) => {
              const v = byProd.get(p.id) ?? 0
              const low = v < p.minStockKg
              return (
                <li key={p.id}>
                  <Tip className="w-full block" content={<>{productLabel(p)}: <b>{kg(v)}</b> · mínimo {kg(p.minStockKg)}</>}>
                    <div className="w-full">
                      <div className="flex items-baseline justify-between text-[12.5px] mb-1">
                        <span className="text-ink-2 truncate">{productLabel(p)}</span>
                        <span className={cn('tabular font-medium', low ? 'text-warning' : 'text-ink')}>{tons(v)}</span>
                      </div>
                      <div className="relative h-1.5 rounded-full bg-ink/[0.05]">
                        <div className={cn('absolute inset-y-0 left-0 rounded-full transition-[width] duration-700', low ? 'bg-warning' : 'bg-brand-500')} style={{ width: `${(v / stockMax) * 100}%` }} />
                        <div className="absolute -top-0.5 -bottom-0.5 w-px bg-ink/30" style={{ left: `${Math.min(100, (p.minStockKg / stockMax) * 100)}%` }} />
                      </div>
                    </div>
                  </Tip>
                </li>
              )
            })}
          </ul>
          <p className="text-[11.5px] text-faint mt-3">La línea vertical marca el stock mínimo configurado.</p>
        </Card>
    ),
    campaign: (
        <Card padded>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2.5"><IconBox tone="positive" size="sm"><Sprout /></IconBox><h3 className="text-[15px] font-semibold text-ink">{camp ? camp.name : 'Campaña en curso'}</h3></div>
            <Link to="/produccion/campanas" className="text-[12.5px] text-brand-700 hover:underline">Ver campaña</Link>
          </div>
          {camp ? (
            <>
              <div className="flex items-center gap-5">
                <Ring value={campProg} size={92} stroke={8}>
                  <div><div className="text-[18px] font-semibold tabular">{Math.round(campProg)}%</div><div className="text-[10.5px] text-muted -mt-0.5">del ciclo</div></div>
                </Ring>
                <div className="grid grid-cols-2 gap-x-5 gap-y-2.5 text-[12px] flex-1">
                  <div><div className="text-muted">Superficie</div><div className="text-[15px] font-semibold tabular text-ink">{number(campHa)} ha</div></div>
                  <div><div className="text-muted">Lotes</div><div className="text-[15px] font-semibold tabular text-ink">{lstats.length}</div></div>
                  <div><div className="text-muted">Producción esperada</div><div className="text-[15px] font-semibold tabular text-ink">{tons(campExp)}</div></div>
                  <div><div className="text-muted">Costo acumulado</div><div className="text-[15px] font-semibold tabular text-ink">{moneyShort(campCost)}</div></div>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-4">
                {lstats.map((s) => (
                  <Tip key={s.lot.id} content={<>{s.fieldName} · {s.lot.name}: {s.productName}, {s.lot.hectares} ha · {s.lot.status}</>}>
                    <Link to="/produccion/campos" className="inline-flex items-center gap-1.5 rounded-lg bg-ink/[0.04] hover:bg-ink/[0.07] px-2 py-1 text-[11.5px] text-ink-2">
                      <span className={cn('size-1.5 rounded-full', s.lot.status === 'En crecimiento' ? 'bg-positive' : s.lot.status === 'Sembrado' ? 'bg-brand-400' : 'bg-info')} />
                      {s.fieldName.split(' ').pop()} {s.lot.name.replace('Lote ', 'L')}
                    </Link>
                  </Tip>
                ))}
              </div>
              <p className="text-[11.5px] text-faint mt-3 flex items-center gap-1"><CalendarRange className="size-3.5" />{date(camp.startDate)} → {camp.endDate ? date(camp.endDate) : 'sin fecha de cierre'}</p>
            </>
          ) : (
            <p className="text-[13px] text-muted py-8 text-center">No hay campañas en curso.</p>
          )}
        </Card>
    ),
    expenses: (
        <Card padded>
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2.5"><IconBox tone="warning" size="sm"><ArrowUpRight /></IconBox><h3 className="text-[15px] font-semibold text-ink">¿En qué se fue el dinero?</h3></div>
          </div>
          <p className="text-[12.5px] text-muted mb-4 ml-[38px]">Egresos de {label.toLowerCase()} · {money(cats.reduce((s, c) => s + c.value, 0))}</p>
          {catSegs.length ? <StackBar segments={catSegs} format={moneyShort} height={12} columns={1} /> : <p className="text-[13px] text-muted py-8 text-center">Sin egresos en el período.</p>}
        </Card>
    ),
  }
  const visible = layout.filter((w) => w.on)
  // Los widgets chicos se agrupan de a pares en una grilla de 2 columnas, respetando el orden elegido.
  const blocks: ReactNode[] = []
  let pair: WidgetId[] = []
  const flush = () => { if (pair.length) blocks.push(<div key={pair.join()} className="grid grid-cols-1 lg:grid-cols-2 gap-5">{pair.map((id) => <div key={id} className="contents">{W[id]}</div>)}</div>); pair = [] }
  for (const w of visible) {
    if (SMALL.includes(w.id)) { pair.push(w.id); continue }
    flush()
    blocks.push(<div key={w.id} className="contents">{W[w.id]}</div>)
  }
  flush()

  return (
    <div className="flex flex-col gap-7">
      {/* Encabezado contextual */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4 animate-slide-up">
        <div className="max-w-3xl">
          <div className="text-[12.5px] font-medium text-brand-700 mb-1.5 first-letter:uppercase">{parseDate(today).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.025em] text-ink">{greeting}{user && `, ${user}`}</h1>
          <p className="text-[14px] text-muted mt-2 leading-relaxed">
            Tenés <Link to="/clientes" className="text-ink font-medium hover:underline">{money(k.receivables.value)} por cobrar</Link>
            {overdueRec > 0 && <> (<span className="text-negative font-medium">{money(overdueRec)} vencido</span>)</>}, <Link to="/proveedores" className="text-ink font-medium hover:underline">{money(k.payables.value)} por pagar</Link> y{' '}
            {urgent.length ? <span className="text-ink font-medium">{urgent.length} temas que requieren atención</span> : 'ningún tema urgente'}. Período: <span className="lowercase">{label}</span>.
          </p>
        </div>
        <Button size="sm" icon={<SlidersHorizontal className="size-3.5" />} onClick={() => setCustomize(true)} className="self-start xl:self-auto">Personalizar</Button>
      </div>

      {empty && (
        <Card className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-4 border-brand-200 bg-gradient-to-br from-brand-50/80 to-surface">
          <IconBox tone="brand" size="lg"><Rocket /></IconBox>
          <div className="flex-1">
            <h3 className="text-[16px] font-semibold text-ink">Tu empresa está lista para empezar</h3>
            <p className="text-[13px] text-muted mt-0.5">No hay operaciones cargadas todavía. Configurá empresa, cuentas y productos en 4 pasos, o importá tus clientes desde una planilla.</p>
          </div>
          <div className="flex gap-2">
            <Button onClick={() => navigate('/config/general#importar')}>Importar planilla</Button>
            <Button variant="primary" icon={<Rocket className="size-4" />} onClick={() => setWizard(true)}>Configurar</Button>
          </div>
        </Card>
      )}
      {blocks}
      {!visible.length && <Card className="py-12"><p className="text-center text-[13px] text-muted">Ocultaste todos los bloques. <button className="text-brand-700 hover:underline cursor-pointer" onClick={() => setCustomize(true)}>Personalizar</button></p></Card>}

      <p className="text-[12px] text-faint">Datos de demostración · Los indicadores se recalculan automáticamente con cada operación registrada.</p>
      {wizard && <OnboardingWizard onClose={() => setWizard(false)} />}
      {customize && <CustomizeDashboard layout={layout} onChange={setLayout} onClose={() => setCustomize(false)} />}
    </div>
  )
}
