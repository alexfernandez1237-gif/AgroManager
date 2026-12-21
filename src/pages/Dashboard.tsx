import { collectAlerts, type AlertSource } from '@/lib/notify'
import { groupResults, lotResults } from '@/lib/analysis'
import { herdTotals } from '@/lib/herd'
import type { BusinessRole } from '@/data/types'
import { useMemo, useState } from 'react'
import { OnboardingWizard, useIsEmptyCompany } from '@/components/Onboarding'
import { Link, useNavigate } from 'react-router-dom'
import { AlertTriangle, ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, Beef, Boxes, CalendarDays, CalendarRange, CheckCircle2, Eye, HandCoins, Receipt, Scale, LandPlot, Rocket, ScrollText, ShoppingCart, Sprout, Wallet } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import {
  cashSeries, expensesByCategory, inRange, monthlySeries, payStatus, periodRange,
  latestRate, pendingConsignment, productLabel, purchaseTotal, saleBalance, saleTotal, stockAt, stockByProduct, stockLevels, type Alert,
} from '@/data/selectors'
import { allDues, commitmentsAt, herdOverdue, isCommitment, kpisWithHerd, payablesWithHerd, receivablesWithHerd } from '@/lib/dues'
import { lotStats } from '@/data/production'
import { WeatherCard } from '@/components/Weather'
import { CountUp } from '@/components/charts/money'
import { Badge, Button, Card, IconBox, KpiTile, Ring, StackBar, Tabs, Timeline, Tip, type TimelineItem } from '@/components/ui'
import { AreaTrend, EXPENSE, INCOME, MirrorBars, OTHER, SERIES } from '@/components/charts'
import { topSegments } from '@/lib/palette'
import { addDays, date, dateShort, dayLabel, diffDays, kg, money, money2, monthLabel, moneyShort, number, parseDate, tons, plural } from '@/lib/format'
import { presentBy } from '@/lib/cheques'
import { formatMoney } from '@/lib/currency'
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

/** Vistas del inicio según el rol del negocio: qué bloques y qué avisos se muestran. */
type View = 'general' | BusinessRole
type Block = 'kpis' | 'commercial' | 'month' | 'stock' | 'campaign' | 'cheques' | 'herd' | 'weather' | 'expenses' | 'land'
/**
 * `lead`: los bloques propios de la vista, que van arriba de todo (apenas se elige la vista se ve el cambio).
 * `blocks`: el resto, debajo de los avisos y la plata.
 */
const VIEWS: Record<View, { label: string; desc: string; lead: Block[]; blocks: Block[]; alerts: AlertSource[] | 'all' }> = {
  general: { label: 'General', desc: 'Todo el negocio: plata, ventas, stock, campaña, cheques, hacienda y clima.', lead: [], blocks: ['kpis', 'commercial', 'month', 'stock', 'campaign', 'cheques', 'herd', 'weather', 'expenses'], alerts: 'all' },
  propietario: { label: 'Propietario', desc: 'Tierras, arriendos y canon de riego, la campaña, los cheques y el clima.', lead: ['land', 'campaign'], blocks: ['kpis', 'cheques', 'weather', 'expenses'], alerts: ['base', 'cheq', 'land', 'price'] },
  productor: { label: 'Producción', desc: 'La campaña en curso, el stock, la actividad del mes y el clima.', lead: ['campaign', 'stock'], blocks: ['kpis', 'month', 'cheques', 'weather'], alerts: ['base', 'cheq', 'land', 'field', 'labor', 'pack', 'price'] },
  acopiador: { label: 'Acopio', desc: 'Compras y ventas, el stock en cada depósito y los cheques.', lead: ['commercial', 'stock'], blocks: ['kpis', 'month', 'cheques'], alerts: ['base', 'cheq', 'com', 'log', 'price'] },
  empacador: { label: 'Empaque', desc: 'El stock del galpón, el movimiento del mes y las ventas.', lead: ['stock', 'month'], blocks: ['commercial', 'cheques'], alerts: ['base', 'cheq', 'pack', 'labor', 'log'] },
  exportador: { label: 'Ventas y exportación', desc: 'Ventas y cobros, el movimiento del mes, el stock y los cheques.', lead: ['commercial', 'month'], blocks: ['kpis', 'cheques', 'stock'], alerts: ['base', 'cheq', 'com', 'log', 'price'] },
  ganadero: { label: 'Ganadería', desc: 'El rodeo y la hacienda a cobrar y pagar, los cheques y el clima.', lead: ['herd'], blocks: ['kpis', 'cheques', 'weather', 'expenses'], alerts: ['base', 'cheq', 'herd'] },
}
const FULL: Block[] = ['kpis', 'commercial']
const VIEW_KEY = 'agromanager:dash-view'

export function Dashboard() {
  const empty = useIsEmptyCompany()
  const [wizard, setWizard] = useState(false)
  const { db, idx, today, user: active, can } = useStore()
  const { period, open, setSimple } = useUI()
  const navigate = useNavigate()
  const { current, label } = periodRange(period, today)
  const k = useMemo(() => kpisWithHerd(db, period, today), [db, period, today])
  const dataStart = useMemo(() => db.movements.reduce((m, x) => (x.date < m ? x.date : m), today), [db.movements, today])
  const comparable = k.previous.from >= dataStart
  const delta = (c: number, p: number) => (comparable ? pctChange(c, p) : null)

  const series = useMemo(() => monthlySeries(db, 12, today), [db, today])
  const balanceTrend = useMemo(() => {
    const ends = monthEnds(today, 6)
    return { rec: ends.map((d) => receivablesWithHerd(db, d)), pay: ends.map((d) => payablesWithHerd(db, d) + commitmentsAt(db, d)) }
  }, [db, today])

  const cashDays = Math.min(365, Math.max(30, diffDays(today, current.from === '1900-01-01' ? addDays(today, -364) : current.from) + 1))
  const cash = useMemo(() => cashSeries(db, cashDays, today), [db, cashDays, today])
  const cashStart = cash[0]?.saldo ?? 0
  const cashNow = k.cash.value
  const accountSegs = db.accounts.map((a, i) => ({ label: a.name, value: Math.max(0, cashSeries(db, 1, today, a.id)[0].saldo), color: SERIES[i] ?? OTHER, onClick: () => navigate('/config/cuentas') }))

  // Vista según el rol: con un solo rol activo se usa ese; con varios se elige arriba.
  const roles = db.settings.businessRoles ?? []
  const views: View[] = roles.length > 1 ? ['general', ...roles] : []
  const [pickedView, setPickedView] = useState<View>(() => { try { return (localStorage.getItem(VIEW_KEY) as View) || 'general' } catch { return 'general' } })
  const view: View = roles.length === 1 ? roles[0] : views.includes(pickedView) ? pickedView : 'general'
  const pickView = (v: View) => { setPickedView(v); try { localStorage.setItem(VIEW_KEY, v) } catch { /* sin almacenamiento */ } }
  const cfg = VIEWS[view]

  const alerts = useMemo(() => collectAlerts(db, today, cfg.alerts === 'all' ? undefined : cfg.alerts), [db, today, cfg])
  const urgent = alerts.filter((a) => a.severity !== 'info')
  const [allAlerts, setAllAlerts] = useState(false)
  // Mismo criterio que la Agenda y Finanzas: saldo real, sin consignaciones a liquidar (no vencen).
  const overdueRec = useMemo(() => db.sales.filter((s) => s.dueDate < today && !pendingConsignment(s)).reduce((t, s) => t + saleBalance(s, idx), 0) + herdOverdue(db, today, 'Venta'), [db, idx, today])

  // Comercial
  const [comRange, setComRange] = useState<'6' | '12'>('6')
  const inPer = <T extends { date: string }>(xs: T[]) => xs.filter((x) => inRange(x.date, current))
  const sales = inPer(db.sales.filter((s) => s.status !== 'Anulada'))
  const purchases = inPer(db.purchases)
  const sKg = sales.reduce((a, s) => a + s.kg, 0)
  const pKg = purchases.reduce((a, p) => a + p.kg, 0)
  const sAmt = sales.reduce((a, s) => a + saleTotal(s), 0)
  const pAmt = purchases.reduce((a, p) => a + purchaseTotal(p), 0)
  // Precio promedio de la línea con más kilos vendidos en el período (cebolla para el productor típico).
  const lineOf = (pid: string) => idx.byId.product.get(pid)?.line ?? 'Otros'
  const lineKg = new Map<string, number>()
  const add = (pid: string, w: number) => lineKg.set(lineOf(pid), (lineKg.get(lineOf(pid)) ?? 0) + w)
  // Manda lo vendido; lo comprado sólo desempata cuando en el período no hubo ventas.
  for (const x of sales) add(x.productId, x.kg * 1e3)
  for (const x of purchases) add(x.productId, x.kg)
  const mainLine = [...lineKg].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Cebolla'
  const onionSales = sales.filter((s) => lineOf(s.productId) === mainLine)
  const onionPur = purchases.filter((p) => lineOf(p.productId) === mainLine)
  const avgSale = onionSales.reduce((a, s) => a + s.kg, 0) ? onionSales.reduce((a, s) => a + saleTotal(s), 0) / onionSales.reduce((a, s) => a + s.kg, 0) : 0
  const avgBuy = onionPur.reduce((a, p) => a + p.kg, 0) ? onionPur.reduce((a, p) => a + purchaseTotal(p), 0) / onionPur.reduce((a, p) => a + p.kg, 0) : 0

  // Línea de tiempo
  const timeline = useMemo<TimelineItem[]>(() => {
    type Row = TimelineItem & { created: string }
    const rows: Row[] = []
    for (const s of db.sales) {
      const st = s.status === 'Anulada' ? null : pendingConsignment(s) ? 'Pendiente' : payStatus(saleTotal(s), idx.collected.get(s.id) ?? 0, s.dueDate, today)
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
        rows.push({ id: m.id, date: m.date, created: m.createdAt, icon: <ArrowLeftRight />, tone: 'transfer', title: m.description, sub: 'Transferencia entre cuentas', amount: <span className="text-transfer">{formatMoney(m.amount, m.currency)}</span>, onClick: () => open({ kind: 'view-movement', id: m.id }) })
        continue
      }
      const inc = m.type === 'ingreso'
      rows.push({ id: m.id, date: m.date, created: m.createdAt, icon: inc ? <ArrowDownLeft /> : <ArrowUpRight />, tone: inc ? 'positive' : 'warning', title: m.description, sub: `${idx.byId.category.get(m.categoryId)?.name ?? ''} · ${idx.byId.account.get(m.accountId)?.name ?? ''}`, amount: <span className={inc ? 'text-positive' : 'text-ink'}>{inc ? '+' : '−'} {formatMoney(m.amount, m.currency)}</span>, onClick: () => open({ kind: 'view-movement', id: m.id }) })
    }
    return rows.sort((a, b) => (a.date === b.date ? b.created.localeCompare(a.created) : b.date.localeCompare(a.date))).slice(0, 9)
  }, [db, idx, today, open])

  // Stock
  const byProd = useMemo(() => stockByProduct(stockLevels(db)), [db])

  // Este mes: ventas y compras contra el mes pasado
  const b25 = db.settings.units.bolsa25Kg || 25
  const monthKey = today.slice(0, 7)
  const prevKey = (() => { const [y, m] = monthKey.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}` })()
  const sumOps = <T extends { date: string; kg: number }>(xs: T[], key: string, amt: (x: T) => number) => { const f = xs.filter((x) => x.date.startsWith(key)); return { n: f.length, kg: f.reduce((t, x) => t + x.kg, 0), amount: f.reduce((t, x) => t + amt(x), 0) } }
  const liveSales = db.sales.filter((s) => s.status !== 'Anulada')
  const mSales = sumOps(liveSales, monthKey, saleTotal), pSales = sumOps(liveSales, prevKey, saleTotal)
  const mBuys = sumOps(db.purchases, monthKey, purchaseTotal), pBuys = sumOps(db.purchases, prevKey, purchaseTotal)

  // Cheques de los próximos 30 días
  const rateNow = latestRate(db, today) || 1
  const chequeArs = (c: { amount: number; currency: string }) => (c.currency === 'USD' ? c.amount * rateNow : c.amount)
  const horizon = addDays(today, 30)
  const chIn = db.cheques.filter((c) => c.direction === 'recibido' && (c.status === 'En cartera' || c.status === 'Depositado') && c.dueDate <= horizon)
  const chOut = db.cheques.filter((c) => c.direction === 'emitido' && c.status === 'Emitido' && c.dueDate <= horizon)
  const chNext = [...chIn, ...chOut].sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 6)

  // Stock por ubicación
  const levels = useMemo(() => stockLevels(db), [db])
  const byLoc = db.locations.map((l) => {
    const items = db.products.map((p) => ({ p, kg: stockAt(levels, p.id, l.id) })).filter((x) => Math.abs(x.kg) >= 1).sort((a, b) => b.kg - a.kg)
    return { l, items, kg: items.reduce((t, x) => t + x.kg, 0) }
  }).filter((x) => x.items.length).sort((a, b) => b.kg - a.kg)

  // Hacienda
  const herd = useMemo(() => herdTotals(db, today), [db, today])
  // Hacienda con saldo: lo que falta cobrar o pagar de ventas y compras de ganado.
  const dues = useMemo(() => allDues(db, idx, today), [db, idx, today])
  // Tierras: arriendos a pagar (tomados) y a cobrar (cedidos) y canon de riego, con lo vencido.
  const landDues = dues.filter((d) => d.kind === 'canon' || d.kind === 'arrendamiento' || (d.kind === 'cobro' && d.what === 'Arrendamiento'))
  const landSum = (f: (d: (typeof dues)[number]) => boolean) => { const xs = landDues.filter(f); return { v: xs.reduce((t, d) => t + d.balance, 0), late: xs.filter((d) => d.overdue).reduce((t, d) => t + d.balance, 0), n: xs.length } }
  const leasePay = landSum((d) => d.kind === 'arrendamiento')
  const leaseIn = landSum((d) => d.kind === 'cobro')
  const canonDue = landSum((d) => d.kind === 'canon')
  const landNext = [...landDues].sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 5)
  const landHa = db.fields.reduce((t, f) => t + f.hectares, 0)
  const herdDues = useMemo(() => dues.filter((d) => d.id.startsWith('h-')), [dues])
  // Vencido a pagar con el mismo alcance que "Por pagar": proveedores, personal, hacienda, fletes, insumos y labores.
  const overduePay = useMemo(() => dues.filter((d) => d.overdue && d.kind !== 'cobro' && /^[pjlhfit]-/.test(d.id)).reduce((t, d) => t + d.balance, 0), [dues])
  // Canon de riego y cuotas de arrendamiento: no son deudas, pero hay que pagarlos ("Por pagar" los suma; "Debemos" no).
  const commit = useMemo(() => dues.filter(isCommitment).reduce((t, d) => t + d.balance, 0), [dues])
  const commitOverdue = useMemo(() => dues.filter((d) => isCommitment(d) && d.overdue).reduce((t, d) => t + d.balance, 0), [dues])
  const commitPrev = useMemo(() => commitmentsAt(db, period === 'all' ? today : periodRange(period, today).previous.to), [db, period, today])
  const toPay = k.payables.value + commit
  const toPayOverdue = overduePay + commitOverdue

  // Campaña en curso
  const camp = db.campaigns.find((c) => c.status === 'En curso')
  const campRes = useMemo(() => (camp ? groupResults(lotResults(db, today, camp.id), () => ({ key: 't', label: 't' }))[0] : undefined), [db, today, camp])
  const lstats = useMemo(() => lotStats(db, idx).filter((s) => s.lot.campaignId === camp?.id), [db, idx, camp?.id])
  const campHa = lstats.reduce((s, l) => s + l.lot.hectares, 0)
  const campCost = lstats.reduce((s, l) => s + l.cost, 0)
  const campExp = lstats.reduce((s, l) => s + l.expectedKg, 0)
  const campProg = camp?.endDate ? Math.max(0, Math.min(100, (diffDays(today, camp.startDate) / Math.max(1, diffDays(camp.endDate, camp.startDate))) * 100)) : 0

  const cats = useMemo(() => expensesByCategory(db, current), [db, current])
  const catSegs = topSegments(cats.map((c) => ({ label: c.name, value: c.value })), 5)
    .map((s) => ({ ...s, onClick: () => navigate('/finanzas?tipo=egreso') }))

  const user = active?.name.split(' ')[0] ?? ''
  const hour = new Date().getHours()
  const greeting = hour < 13 ? 'Buen día' : hour < 20 ? 'Buenas tardes' : 'Buenas noches'

  const alertAction = (a: Alert): { label: string; run: () => void } | null => {
    const id = a.id.split('-').slice(1).join('-')
    if (!can('movements')) return null // el encargado o el dueño ven el aviso, pero no registran cobros ni pagos
    if (a.kind === 'cobro') return { label: 'Cobrar', run: () => open({ kind: 'payment', mode: 'cobro', partyId: id }) }
    if (a.kind === 'pago') return { label: 'Pagar', run: () => open({ kind: 'payment', mode: 'pago', partyId: id }) }
    return null
  }

  const W = {
    hero: (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-5 flex flex-col overflow-hidden">
          <div className="px-6 pt-5 pb-2 flex items-center justify-between">
            <div>
              <h2 className="text-[15px] font-semibold text-ink">Para resolver hoy</h2>
              <p className="text-[12.5px] text-muted mt-0.5">{urgent.length ? `${plural(urgent.length, 'urgente', 'urgentes')}${alerts.length > urgent.length ? ` de ${plural(alerts.length, 'aviso', 'avisos')}` : ''}, del más urgente al menos` : alerts.length ? `Nada urgente · ${plural(alerts.length, 'aviso', 'avisos')}` : 'Nada urgente'}</p>
            </div>
            {urgent.length > 0 && <span className="min-w-8 h-8 px-2 rounded-full bg-negative-soft text-negative grid place-items-center text-[13px] font-semibold tabular">{urgent.length}</span>}
          </div>
          <div className="flex-1 overflow-y-auto scrollbar-thin max-h-[440px] px-3 pb-3">
            {alerts.length === 0 && (
              <div className="flex flex-col items-center text-center py-12 text-muted text-[13px]">
                <CheckCircle2 className="size-8 text-positive mb-2 animate-check" /> No hay pendientes.
              </div>
            )}
            {(allAlerts ? alerts : alerts.slice(0, 7)).map((a) => {
              const act = alertAction(a)
              const tone = a.severity === 'critical' ? 'bg-negative' : a.severity === 'warning' ? 'bg-warning' : 'bg-info'
              return (
                <div key={a.id} className="group flex items-center gap-3 rounded-2xl px-3 py-2.5 hover:bg-ink/[0.035] transition-colors border-b border-line/60 last:border-0">
                  <span className={cn('size-2 rounded-full shrink-0 ring-4', tone, a.severity === 'critical' ? 'ring-negative/15' : a.severity === 'warning' ? 'ring-warning/15' : 'ring-info/15')} role="img" aria-label={a.severity === 'critical' ? 'Urgente' : a.severity === 'warning' ? 'Atención' : 'Aviso'} />
                  <Link to={a.to} className="flex-1 min-w-0">
                    <span className="block text-[13.5px] text-ink font-medium leading-snug line-clamp-2">{a.title}</span>
                    <span className="block text-[12px] text-muted leading-snug line-clamp-2">{a.detail}{a.amount !== undefined && <> · <span className="tabular text-ink-2 whitespace-nowrap">{money(a.amount)}</span></>}</span>
                  </Link>
                  {act ? (
                    <Button size="sm" variant="secondary" className="h-8 px-3 text-[12.5px]" onClick={act.run}>{act.label}</Button>
                  ) : (
                    <Link to={a.to} aria-label="Ver" className="size-8 grid place-items-center rounded-full text-faint hover:text-ink hover:bg-ink/[0.05]"><ArrowRight className="size-4" /></Link>
                  )}
                </div>
              )
            })}
          </div>
          {alerts.length > 7 && <div className="px-6 py-3 border-t border-line"><button type="button" className="text-[13px] font-medium text-brand-700 hover:underline cursor-pointer" onClick={() => setAllAlerts((x) => !x)}>{allAlerts ? 'Ver menos' : `Ver los ${alerts.length} avisos`}</button></div>}
        </Card>

        <Card className="lg:col-span-7 overflow-hidden flex flex-col">
          <div className="px-6 pt-5 flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-[15px] font-semibold text-ink">Cómo se movió la plata</h2>
              <p className="text-[12.5px] text-muted mt-0.5">Saldo total día por día, desde el {date(cash[0]?.date ?? today)}</p>
            </div>
            <span className={cn('inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[12.5px] font-semibold tabular', cashNow >= cashStart ? 'bg-positive-soft text-positive' : 'bg-negative-soft text-negative')}>
              {cashNow >= cashStart ? <ArrowUpRight className="size-3.5" /> : <ArrowDownLeft className="size-3.5" />}
              {cashNow >= cashStart ? '+' : '−'} {moneyShort(Math.abs(cashNow - cashStart))}
            </span>
          </div>
          <div className="px-2 mt-3 flex-1">
            <AreaTrend data={cash} xKey="date" xFormat={dateShort} labelFormat={(v) => date(v)} series={[{ key: 'saldo', label: 'Saldo total', color: SERIES[0] }]} height={230} fitDomain />
          </div>
          <div className="px-6 pb-5 pt-3 border-t border-line/70">
            <div className="text-[12.5px] text-muted mb-2.5">Dónde está la plata</div>
            <StackBar segments={accountSegs} format={money} height={10} />
          </div>
        </Card>
      </div>
    ),
    kpis: (
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 stagger">
        <KpiTile to="/finanzas?tipo=ingreso" icon={<ArrowDownLeft />} label="Ingresos" value={<CountUp value={k.income.value} />} delta={delta(k.income.value, k.income.prev)} spark={series.map((s) => s.ingresos)} sparkColor={INCOME} hint="Cobros de ventas y otros ingresos efectivamente registrados (criterio caja)." />
        <KpiTile to="/finanzas?tipo=egreso" icon={<ArrowUpRight />} label="Egresos" value={<CountUp value={k.expense.value} />} delta={delta(k.expense.value, k.expense.prev)} inverse spark={series.map((s) => s.egresos)} sparkColor={EXPENSE} hint="Pagos a proveedores, gastos y jornales pagados." />
        <KpiTile to="/reportes" icon={<Scale />} label="Resultado operativo" value={<CountUp value={k.result.value} />} tone={k.result.value < 0 ? 'negative' : undefined} delta={comparable && k.result.prev ? ((k.result.value - k.result.prev) / Math.abs(k.result.prev)) * 100 : null} spark={series.map((s) => s.ventas - s.compras)} sparkColor={SERIES[3]} hint="Estimado por devengado: ventas − compras − jornales − gastos del período, aunque no estén cobrados o pagados." />
        <KpiTile to="/clientes" icon={<HandCoins />} label="Por cobrar" value={<CountUp value={k.receivables.value} />} delta={pctChange(k.receivables.value, k.receivables.prev)} inverse spark={balanceTrend.rec} sparkColor={SERIES[1]} foot={overdueRec ? <span className="text-negative">{moneyShort(overdueRec)} vencido</span> : 'Sin vencimientos'} />
        <KpiTile to="/agenda" icon={<Wallet />} label="Por pagar" value={<CountUp value={toPay} />} delta={pctChange(toPay, k.payables.prev + commitPrev)} inverse spark={balanceTrend.pay} sparkColor={SERIES[2]} hint="Deudas con proveedores y personal, hacienda, fletes, insumos y labores de contratistas, más el canon de riego y las cuotas de arrendamiento."
          foot={<>{toPayOverdue ? <span className="text-negative">{moneyShort(toPayOverdue)} vencido</span> : 'Sin vencimientos'}{commit > 0.5 && <span className="block">{moneyShort(commit)} de canon y arriendos</span>}</>} className="col-span-2 lg:col-span-1 xl:col-span-1" />
      </div>
    ),
    commercial: (
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <Card className="xl:col-span-2">
          <div className="px-6 pt-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-ink">Actividad comercial</h2>
              <p className="text-[12.5px] text-muted mt-0.5">Kilos vendidos y comprados por mes</p>
            </div>
            <Tabs value={comRange} onChange={setComRange} items={[{ value: '6', label: '6 meses' }, { value: '12', label: '12 meses' }]} />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-line/70 mx-6 mt-4 rounded-xl overflow-hidden border border-line/70">
            {[
              { l: 'Vendido', v: tons(sKg), s: moneyShort(sAmt), to: '/ventas' },
              { l: 'Comprado', v: tons(pKg), s: moneyShort(pAmt), to: '/compras' },
              { l: `Precio venta ${mainLine.toLowerCase()}`, v: avgSale ? `${money2(avgSale)}` : '—', s: 'por kg, promedio' },
              { l: `Costo compra ${mainLine.toLowerCase()}`, v: avgBuy ? `${money2(avgBuy)}` : '—', s: avgSale && avgBuy ? <span className={avgSale >= avgBuy ? 'text-positive' : 'text-negative'}>{avgSale >= avgBuy ? '+' : ''}{money2(avgSale - avgBuy)} de diferencia/kg</span> : 'por kg, con flete' },
            ].map((x) => {
              const inner = (<><div className="text-[11.5px] text-muted">{x.l}</div><div className="text-[17px] font-semibold tabular text-ink mt-0.5">{x.v}</div><div className="text-[11.5px] text-faint mt-0.5 leading-snug line-clamp-2">{x.s}</div></>)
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
              <h2 className="text-[15px] font-semibold text-ink">Actividad reciente</h2>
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
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5"><IconBox tone="brand" size="sm"><Boxes /></IconBox><h2 className="text-[15px] font-semibold text-ink">Stock por ubicación</h2></div>
            <Link to="/stock" className="text-[12.5px] text-brand-700 hover:underline">Ver stock</Link>
          </div>
          {byLoc.length === 0 ? <p className="text-[13px] text-muted py-8 text-center">Sin mercadería en stock.</p> : (
            <ul className="flex flex-col divide-y divide-line/70">
              {byLoc.map(({ l, items, kg: total }) => (
                <li key={l.id} className="py-2.5 first:pt-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[13px] font-medium text-ink truncate">{l.name} <span className="text-[11.5px] text-faint font-normal">· {l.kind}</span></span>
                    <span className="text-[13px] font-semibold tabular text-ink whitespace-nowrap">{tons(total)} <span className="text-[11.5px] text-muted font-normal">· {number(Math.round(total / b25))} bolsas</span></span>
                  </div>
                  <div className="text-[11.5px] text-muted mt-0.5">{items.map((x) => `${productLabel(x.p)} ${tons(x.kg)}`).join(' · ')}</div>
                </li>
              ))}
            </ul>
          )}
          {(() => {
            const low = db.products.filter((p) => p.minStockKg > 0 && (byProd.get(p.id) ?? 0) < p.minStockKg)
            return low.length ? <p className="text-[12px] text-warning mt-3 flex items-center gap-1.5"><AlertTriangle className="size-3.5 shrink-0" />Bajo el mínimo: {low.map((p) => `${productLabel(p)} (${tons(byProd.get(p.id) ?? 0)} de ${tons(p.minStockKg)})`).join(', ')}</p>
              : <p className="text-[11.5px] text-faint mt-3">Bolsas de {b25} kg equivalentes. Todos los productos por encima del mínimo.</p>
          })()}
        </Card>
    ),
    month: (
        <Card padded>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5"><IconBox tone="info" size="sm"><CalendarDays /></IconBox><h2 className="text-[15px] font-semibold text-ink capitalize">{monthLabel(monthKey, true)}</h2></div>
            <span className="text-[12px] text-muted">contra {monthLabel(prevKey)}</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {[{ l: 'Ventas', m: mSales, p: pSales, to: '/ventas', inv: false }, { l: 'Compras', m: mBuys, p: pBuys, to: '/compras', inv: true }].map((x) => {
              const d = x.p.amount ? pctChange(x.m.amount, x.p.amount) : null
              return (
                <Link key={x.l} to={x.to} className="rounded-xl border border-line px-3.5 py-3 hover:bg-subtle transition-colors">
                  <div className="text-[12px] text-muted">{x.l} · {x.m.n}</div>
                  <div className="text-[18px] font-semibold tabular text-ink mt-0.5">{moneyShort(x.m.amount)}</div>
                  <div className="text-[12px] text-ink-2 tabular">{tons(x.m.kg)} · {number(Math.round(x.m.kg / b25))} bolsas</div>
                  <div className="text-[11.5px] text-faint mt-1">{d === null ? `mes pasado: ${moneyShort(x.p.amount)}` : <span className={cn((d >= 0) !== x.inv ? 'text-positive' : 'text-negative')}>{d >= 0 ? '▲' : '▼'} {Math.abs(Math.round(d))}% · {moneyShort(x.p.amount)}</span>}</div>
                </Link>
              )
            })}
          </div>
          <p className="text-[11.5px] text-faint mt-3">Mes calendario en curso, hasta hoy. El mes pasado, completo.</p>
        </Card>
    ),
    cheques: (
        <Card padded>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5"><IconBox tone="warning" size="sm"><ScrollText /></IconBox><h2 className="text-[15px] font-semibold text-ink">Cheques próximos</h2></div>
            <Link to="/cheques" className="text-[12.5px] text-brand-700 hover:underline">Ver cheques</Link>
          </div>
          <div className="grid grid-cols-2 gap-3 mb-3">
            <div className="rounded-xl bg-positive-soft px-3.5 py-2.5"><div className="text-[12px] text-positive">Para depositar · {chIn.length}</div><div className="text-[17px] font-semibold tabular text-ink">{moneyShort(chIn.reduce((t, c) => t + chequeArs(c), 0))}</div></div>
            <div className="rounded-xl bg-negative-soft px-3.5 py-2.5"><div className="text-[12px] text-negative">Se debitan · {chOut.length}</div><div className="text-[17px] font-semibold tabular text-ink">{moneyShort(chOut.reduce((t, c) => t + chequeArs(c), 0))}</div></div>
          </div>
          {chNext.length === 0 ? <p className="text-[13px] text-muted py-4 text-center">No vence ningún cheque en los próximos 30 días.</p> : (
            <ul className="flex flex-col gap-1.5">
              {chNext.map((c) => (
                <li key={c.id}><Link to={`/cheques?id=${c.id}`} className="flex items-center gap-3 text-[12.5px] rounded-lg -mx-1.5 px-1.5 py-0.5 hover:bg-ink/[0.03]">
                  <span className="w-[42px] shrink-0 tabular text-muted">{c.dueDate.slice(8, 10)}/{c.dueDate.slice(5, 7)}</span>
                  <span className="flex-1 min-w-0 truncate text-ink-2">{c.direction === 'recibido' ? c.drawer : (idx.byId.supplier.get(c.partyId ?? '')?.name ?? c.drawer)} <span className="text-faint">· {c.bank}</span>{c.status === 'En cartera' && c.dueDate <= today && (diffDays(presentBy(c), today) <= 7 ? <Badge tone="negative" className="ml-1.5">{diffDays(presentBy(c), today) < 0 ? 'plazo vencido' : 'vence el plazo'}</Badge> : <Badge tone="warning" className="ml-1.5">depositar</Badge>)}</span>
                  <span className={cn('tabular whitespace-nowrap', c.direction === 'recibido' ? 'text-positive' : 'text-negative')}>{c.direction === 'recibido' ? '+' : '−'}{'\u00a0'}{formatMoney(c.amount, c.currency)}</span>
                </Link></li>
              ))}
            </ul>
          )}
        </Card>
    ),
    herd: herd.total > 0 ? (
        <Card padded>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5"><IconBox tone="positive" size="sm"><Beef /></IconBox><h2 className="text-[15px] font-semibold text-ink">Hacienda</h2></div>
            <Link to="/produccion/ganaderia" className="text-[12.5px] text-brand-700 hover:underline">Ver rodeo</Link>
          </div>
          <div className="text-[28px] font-semibold tabular text-ink leading-none">{number(herd.total)} <span className="text-[14px] text-muted font-normal">cabezas</span></div>
          <div className="grid grid-cols-2 gap-x-5 gap-y-1 mt-3 text-[12.5px]">
            {[...herd.byCategory].sort((a, b) => b[1] - a[1]).map(([c, n]) => <div key={c} className="flex justify-between"><span className="text-muted">{c}</span><span className="tabular text-ink">{number(n)}</span></div>)}
          </div>
          <p className="text-[11.5px] text-faint mt-3">{[...herd.byField].map(([f, n]) => `${db.fields.find((x) => x.id === f)?.name ?? f}: ${number(n)}`).join(' · ')}</p>
          {herdDues.length > 0 && (
            <div className="mt-3 pt-3 border-t border-line/70 flex flex-col gap-1.5">
              {herdDues.map((d) => (
                <Link key={d.id} to={d.to ?? '/produccion/ganaderia'} className="flex items-center justify-between gap-3 text-[12.5px] hover:underline">
                  <span className="min-w-0 truncate text-muted">{d.kind === 'cobro' ? 'A cobrar' : 'A pagar'} {d.number} · {d.party}</span>
                  <span className={cn('shrink-0 tabular font-medium', d.overdue ? 'text-negative' : d.kind === 'cobro' ? 'text-positive' : 'text-ink')}>{moneyShort(d.balance)} · {d.overdue ? 'vencido' : `vence ${date(d.dueDate).slice(0, 5)}`}</span>
                </Link>
              ))}
            </div>
          )}
        </Card>
    ) : null,
    campaign: (
        <Card padded>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2.5"><IconBox tone="positive" size="sm"><Sprout /></IconBox><h2 className="text-[15px] font-semibold text-ink">{camp ? camp.name : 'Campaña en curso'}</h2></div>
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
                  <div><div className="text-muted">Producción esperada</div><div className="text-[15px] font-semibold tabular text-ink">{tons(campRes?.kg ?? campExp)}</div></div>
                  <div><div className="text-muted">Costo a la fecha</div><div className="text-[15px] font-semibold tabular text-ink">{moneyShort(campRes?.cost.ars ?? campCost)}</div>{campRes && campRes.ha > 0 && <div className="text-[11px] text-faint tabular">{moneyShort(campRes.cost.ars / campRes.ha)}/ha</div>}</div>
                  <Link to="/analisis" className="hover:opacity-80"><div className="text-muted">Margen esperado</div><div className={cn('text-[15px] font-semibold tabular', !campRes?.margin ? 'text-muted' : campRes.margin.ars >= 0 ? 'text-positive' : 'text-negative')}>{campRes?.margin ? moneyShort(campRes.margin.ars) : '—'}</div>{campRes?.margin && <div className="text-[11px] text-faint tabular">US$ {Math.round(campRes.margin.usd).toLocaleString('es-AR')}</div>}</Link>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-4">
                {lstats.map((s) => (
                  <Tip key={s.lot.id} content={<>{s.fieldName} · {s.lot.name}: {s.productName}, {s.lot.hectares} ha · {s.lot.status}</>}>
                    <Link to="/produccion/campos" className="inline-flex items-center gap-1.5 rounded-xl bg-ink/[0.04] hover:bg-ink/[0.07] px-2 py-1 text-[11.5px] text-ink-2">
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
    land: (
        <Card padded>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5"><IconBox tone="positive" size="sm"><LandPlot /></IconBox><h2 className="text-[15px] font-semibold text-ink">Tierras y arriendos</h2></div>
            <Link to="/produccion/tierras" className="text-[12.5px] text-brand-700 hover:underline">Ver tierras</Link>
          </div>
          <p className="text-[12.5px] text-muted mb-3">{number(landHa)} ha en {plural(db.fields.length, 'establecimiento', 'establecimientos')} · {plural((db.leases ?? []).filter((l) => l.endDate >= today).length, 'contrato de arrendamiento vigente', 'contratos de arrendamiento vigentes')}</p>
          <div className="grid grid-cols-3 gap-2 mb-3">
            {[
              { l: 'Arriendos a pagar', x: leasePay, to: '/produccion/arrendamientos' },
              { l: 'Arriendos a cobrar', x: leaseIn, to: '/produccion/arrendamientos' },
              { l: 'Canon de riego', x: canonDue, to: '/produccion/riego' },
            ].map(({ l, x, to }) => (
              <Link key={l} to={to} className="rounded-xl bg-subtle px-3 py-2.5 hover:bg-ink/[0.05] min-w-0">
                <div className="text-[12px] text-muted leading-tight">{l}</div>
                <div className="text-[16px] font-semibold tabular text-ink mt-1">{moneyShort(x.v)}</div>
                <div className={cn('text-[11.5px] leading-tight', x.late > 0.5 ? 'text-negative' : 'text-faint')}>{x.late > 0.5 ? `${moneyShort(x.late)} vencido` : x.n ? 'al día' : 'nada pendiente'}</div>
              </Link>
            ))}
          </div>
          {landNext.length === 0 ? <p className="text-[13px] text-muted py-3 text-center">No hay cuotas de arriendo ni de canon pendientes.</p> : (
            <ul className="flex flex-col gap-1.5">
              {landNext.map((d) => (
                <li key={d.id}><Link to={d.to ?? '/agenda'} className="flex items-center gap-3 text-[12.5px] rounded-lg -mx-1.5 px-1.5 py-0.5 hover:bg-ink/[0.03]">
                  <span className={cn('w-[42px] shrink-0 tabular', d.overdue ? 'text-negative' : 'text-muted')}>{d.dueDate.slice(8, 10)}/{d.dueDate.slice(5, 7)}</span>
                  <span className="flex-1 min-w-0 truncate text-ink-2">{d.kind === 'canon' ? d.number : `Arriendo · ${d.party}`}</span>
                  <span className={cn('tabular whitespace-nowrap', d.kind === 'cobro' ? 'text-positive' : 'text-ink')}>{d.kind === 'cobro' ? '+' : '−'}{'\u00a0'}{money(d.balance)}</span>
                </Link></li>
              ))}
            </ul>
          )}
        </Card>
    ),
    expenses: (
        <Card padded>
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2.5"><IconBox tone="warning" size="sm"><ArrowUpRight /></IconBox><h2 className="text-[15px] font-semibold text-ink">¿En qué se fue el dinero?</h2></div>
          </div>
          <p className="text-[12.5px] text-muted mb-4 ml-[38px]">Egresos de {label.toLowerCase()} · {money(cats.reduce((s, c) => s + c.value, 0))}</p>
          {catSegs.length ? <StackBar segments={catSegs} format={moneyShort} height={12} columns={1} /> : <p className="text-[13px] text-muted py-8 text-center">Sin egresos en el período.</p>}
        </Card>
    ),
  }
  // Bloques de la vista: primero los anchos y después los chicos, de a dos por fila.
  const group = (list: Block[]) => {
    const half = list.filter((b) => !FULL.includes(b) && W[b])
    return (
      <>
        {list.filter((b) => FULL.includes(b)).map((b) => <div key={b}>{W[b]}</div>)}
        {half.length > 0 && <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">{half.map((b) => <div key={b} className={cn('min-w-0 [&>*]:h-full', half.length === 1 && 'lg:col-span-2')}>{W[b]}</div>)}</div>}
      </>
    )
  }
  // Lo propio de la vista va arriba de todo; después los avisos y la plata, y el resto.
  const blocks = (
    <>
      {group(cfg.lead)}
      {W.hero}
      {group(cfg.blocks)}
    </>
  )

  return (
    <div className="flex flex-col gap-7">
      {/* La cifra principal: la plata disponible, grande y centrada */}
      <section className="on-bar on-bar-figures text-center rounded-[28px] sm:rounded-[32px] px-3 sm:px-4 lg:px-2 pt-7 pb-6 sm:pt-11 sm:pb-7 bg-[radial-gradient(120%_140%_at_50%_0%,#2c5a37_0%,var(--color-bar)_60%,var(--color-bar-2)_100%)] shadow-lift animate-slide-up">
        <p className="text-[14px] text-muted">
          <span className="first-letter:uppercase inline-block">{greeting}{user && `, ${user}`}</span> · {parseDate(today).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })}
        </p>
        <h1 className="sr-only">Inicio</h1>
        <div className="mt-3 font-display font-semibold tabular leading-[1] tracking-[-0.055em] text-[clamp(44px,9vw,104px)] bg-gradient-to-b from-white from-40% to-lime bg-clip-text text-transparent">
          <span className="text-[0.45em] align-[0.6em] mr-2 tracking-normal">$</span><CountUp value={cashNow} format={(v) => number(Math.round(v))} />
        </div>
        <p className="mt-3 text-[14px] sm:text-[15px] text-muted">disponibles entre caja, bancos y cheques en cartera</p>
        <div className="mt-6 grid grid-cols-2 sm:flex sm:flex-wrap sm:justify-center gap-2 sm:gap-2.5">
          {[
            { l: 'Entró', v: `${k.income.value >= 0.5 ? '+ ' : ''}${moneyShort(k.income.value)}`, c: 'text-positive', to: '/finanzas?tipo=ingreso' },
            { l: 'Salió', v: `${k.expense.value >= 0.5 ? '− ' : ''}${moneyShort(k.expense.value)}`, c: 'text-ink', to: '/finanzas?tipo=egreso' },
            { l: 'Nos deben', v: moneyShort(k.receivables.value), c: 'text-ink', to: '/clientes', note: overdueRec > 0 ? `${moneyShort(overdueRec)} vencido` : undefined },
            { l: 'Debemos', v: moneyShort(k.payables.value), c: 'text-ink', to: '/proveedores', note: overduePay > 0 ? `${moneyShort(overduePay)} vencido` : undefined, extra: commit > 0.5 ? `+ ${moneyShort(commit)} de canon y arriendos` : undefined },
          ].map((x) => (
            <Link key={x.l} to={x.to} className="flex flex-col sm:flex-row items-center sm:items-baseline justify-center gap-0.5 sm:gap-2.5 py-2.5 sm:py-0 sm:h-12 px-4 sm:px-5 rounded-3xl sm:rounded-full bg-surface border border-line/80 shadow-card hover:border-line-strong transition-colors">
              <span className="text-[13px] text-muted self-center">{x.l}</span>
              <span className={cn('text-[17px] font-semibold tabular self-center', x.c)}>{x.v}</span>
              {x.note && <span className="text-[12px] font-medium text-negative self-center">{x.note}</span>}
              {'extra' in x && x.extra && <span className="text-[12px] text-muted self-center text-center leading-snug">{x.extra}</span>}
            </Link>
          ))}
        </div>
        <p className="mt-4 text-[12.5px] text-faint">
          Período: <span className="lowercase">{label}</span> ·{' '}
          <button type="button" onClick={() => setSimple(true)} className="inline-flex items-center gap-1 text-muted hover:text-ink underline-offset-2 hover:underline cursor-pointer" title="Lo principal en una pantalla, con palabras: la que ve el dueño"><Eye className="size-3.5" />Vista simple</button>
        </p>
      </section>

      {views.length > 0 && (
        <div className="flex items-center sm:justify-center gap-3 overflow-x-auto scrollbar-thin -mx-4 px-4 sm:mx-0 sm:px-0">
          <span className="text-[12.5px] text-muted shrink-0">Ver como</span>
          <Tabs className="shrink-0 max-w-none" value={view} onChange={pickView} items={views.map((v) => ({ value: v, label: VIEWS[v].label }))} />
        </div>
      )}
      {views.length > 0 && <p className="-mt-4 text-[12.5px] text-muted sm:text-center">{cfg.desc}</p>}
      {empty && (
        <Card className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-4 border-brand-200 bg-gradient-to-br from-brand-50/80 to-surface">
          <IconBox tone="brand" size="lg"><Rocket /></IconBox>
          <div className="flex-1">
            <h2 className="text-[16px] font-semibold text-ink">Tu empresa está lista para empezar</h2>
            <p className="text-[13px] text-muted mt-0.5">No hay operaciones cargadas todavía. Configurá empresa, cuentas y productos en 4 pasos, o importá tus clientes desde una planilla.</p>
          </div>
          <div className="flex gap-2">
            <Button onClick={() => navigate('/config/general#importar')}>Importar planilla</Button>
            <Button variant="primary" icon={<Rocket className="size-4" />} onClick={() => setWizard(true)}>Configurar</Button>
          </div>
        </Card>
      )}
      {blocks}

      <p className="text-[12px] text-faint text-center">Los números se recalculan con cada operación que se carga.</p>
      {wizard && <OnboardingWizard onClose={() => setWizard(false)} />}
    </div>
  )
}
