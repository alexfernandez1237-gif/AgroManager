import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  ArrowDownLeft, ArrowLeftRight, ArrowUpRight, CalendarClock, Download, Eye, FileWarning, LayoutList, Link2, MoreHorizontal, Paperclip, Pencil,
  Plus, Table2, Trash2, Wallet,
} from 'lucide-react'
import { useStore } from '@/data/store'
import { useUndoableRemove } from '@/lib/useUndo'
import { useUI } from '@/components/layout/ui-state'
import { ACTIVITIES, PAYMENT_METHODS, type Movement } from '@/data/types'
import { accountBalance, cashSeries, isInternal, periodRange, upcomingDues, type Due } from '@/data/selectors'
import {
  Badge, Button, Card, DataTable, EmptyState, FilterSelect, IconBox, Input, MenuItem, PageHeader, Popover, SearchInput, Sparkline, StackBar, StatStrip,
  Tabs, Toolbar, useConfirm, type Column, type IconTone,
} from '@/components/ui'
import { AreaTrend, BarsChart, EXPENSE, INCOME, Legend, OTHER, SERIES } from '@/components/charts'
import { CountUp, MoneySankey, Waterfall } from '@/components/charts/money'
import { date, dateShort, dayLabel, diffDays, money, moneyShort } from '@/lib/format'
import { cn, downloadFile, matches, toCSV } from '@/lib/utils'

type TypeFilter = 'todos' | 'ingreso' | 'egreso' | 'transferencia' | 'pendientes'

export function movementVisual(m: Movement): { tone: IconTone; icon: React.ReactNode; label: string } {
  if (m.transferId) return { tone: 'transfer', icon: <ArrowLeftRight />, label: 'Transferencia' }
  return m.type === 'ingreso' ? { tone: 'positive', icon: <ArrowDownLeft />, label: 'Ingreso' } : { tone: 'warning', icon: <ArrowUpRight />, label: 'Egreso' }
}

function RowMenu({ m }: { m: Movement }) {
  const [open, setOpen] = useState(false)
  const { open: openO } = useUI()
  const confirm = useConfirm()
  const undoRemove = useUndoableRemove()

  return (
    <div onClick={(e) => e.stopPropagation()}>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchor={<Button variant="ghost" size="icon-sm" aria-label="Acciones" onClick={() => setOpen(!open)}><MoreHorizontal className="size-4" /></Button>}
      >
        <MenuItem icon={<Eye />} onClick={() => { setOpen(false); openO({ kind: 'view-movement', id: m.id }) }}>Ver detalle</MenuItem>
        <MenuItem icon={<Pencil />} onClick={() => { setOpen(false); openO({ kind: 'movement', id: m.id }) }}>Editar</MenuItem>
        <MenuItem danger icon={<Trash2 />} onClick={async () => {
          setOpen(false)
          if (await confirm({ title: m.transferId ? 'Eliminar transferencia' : 'Eliminar movimiento', description: <>Se eliminará <b>{m.number}</b> · {m.description} por <b>{money(m.amount)}</b>.{m.transferId && ' También se elimina el movimiento de la otra cuenta.'}</>, danger: true, confirmLabel: 'Eliminar' })) {
            undoRemove('movements', m.id, 'Movimiento eliminado')
          }
        }}>Eliminar</MenuItem>
      </Popover>
    </div>
  )
}

function DueRow({ d, today }: { d: Due; today: string }) {
  const { open } = useUI()
  const days = diffDays(d.dueDate, today)
  const isIn = d.kind === 'cobro'
  return (
    <div className={cn('group flex items-center gap-3 rounded-xl border border-dashed px-3 py-2.5 transition-colors', d.overdue ? 'border-negative/30 bg-negative-soft/30' : 'border-line-strong/70 hover:bg-subtle')}>
      <div className={cn('w-12 shrink-0 rounded-lg text-center py-1', d.overdue ? 'bg-negative-soft text-negative' : 'bg-ink/[0.04] text-ink-2')}>
        <div className="text-[15px] font-semibold leading-none tabular">{Number(d.dueDate.slice(8))}</div>
        <div className="text-[10px] uppercase mt-0.5">{dateShort(d.dueDate).split(' ')[1]}</div>
      </div>
      <button
        className="flex-1 min-w-0 text-left cursor-pointer"
        onClick={() => (d.kind === 'jornal' ? undefined : open({ kind: d.kind === 'cobro' ? 'view-sale' : 'view-purchase', id: d.refId }))}
      >
        <div className="text-[13px] text-ink font-medium truncate">{d.party}</div>
        <div className="text-[12px] text-muted truncate">
          {d.kind === 'jornal' ? `Jornales · ${d.number}` : `${isIn ? 'Venta' : 'Compra'} ${d.number}`} · {d.overdue ? <span className="text-negative">vencido hace {Math.abs(days)} días</span> : days === 0 ? 'vence hoy' : `vence en ${days} días`}
        </div>
      </button>
      <div className="text-right">
        <div className={cn('text-[13px] font-semibold tabular', isIn ? 'text-positive' : 'text-ink')}>{isIn ? '+' : '−'} {money(d.balance)}</div>
        <button
          onClick={() => open(d.kind === 'jornal' ? { kind: 'payment', mode: 'pago', crewJobId: d.refId } : { kind: 'payment', mode: isIn ? 'cobro' : 'pago', linkId: d.refId })}
          className="text-[12px] text-brand-700 hover:underline cursor-pointer"
        >
          {isIn ? 'Registrar cobro' : 'Registrar pago'}
        </button>
      </div>
    </div>
  )
}

export function Finanzas() {
  const { db, idx, today } = useStore()
  const { period, open } = useUI()
  const [params, setParams] = useSearchParams()
  const range = periodRange(period, today).current
  const [from, setFrom] = useState(range.from === '1900-01-01' ? '' : range.from)
  const [to, setTo] = useState(range.to)
  useEffect(() => {
    setFrom(range.from === '1900-01-01' ? '' : range.from)
    setTo(range.to)
  }, [range.from, range.to])

  const [type, setType] = useState<TypeFilter>((params.get('tipo') as TypeFilter) ?? 'todos')
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [act, setAct] = useState('')
  const [method, setMethod] = useState('')
  const [account, setAccount] = useState('')
  const [view, setView] = useState<'lista' | 'tabla'>(() => { try { return (localStorage.getItem('agromanager:fin-view') as 'lista' | 'tabla') ?? 'lista' } catch { return 'lista' } })
  const [chart, setChart] = useState<'saldo' | 'flujo'>('saldo')
  const [story, setStory] = useState<'mapa' | 'cascada'>('mapa')
  const [dueTab, setDueTab] = useState<'cobro' | 'pago'>('cobro')
  const [showAll, setShowAll] = useState(25)
  const noReceipt = params.get('sinComprobante') === '1'
  const setViewP = (v: 'lista' | 'tabla') => { setView(v); try { localStorage.setItem('agromanager:fin-view', v) } catch { /* noop */ } }

  const inDates = useMemo(() => db.movements.filter((m) => (!from || m.date >= from) && (!to || m.date <= to)), [db.movements, from, to])
  const rows = useMemo(
    () =>
      inDates
        .filter((m) => type === 'todos' || type === 'pendientes' || (type === 'transferencia' ? !!m.transferId : m.type === type && !m.transferId))
        .filter((m) => (!cat || m.categoryId === cat) && (!act || m.activity === act) && (!method || m.method === method) && (!account || m.accountId === account))
        .filter((m) => !noReceipt || (!m.receipt && !m.link && m.type === 'egreso' && !m.transferId))
        .filter((m) => matches(q, m.number, m.description, m.receipt, idx.byId.category.get(m.categoryId)?.name, m.notes)),
    [inDates, type, cat, act, method, account, q, idx, noReceipt],
  )
  const real = rows.filter((m) => !isInternal(m))
  const income = real.filter((m) => m.type === 'ingreso').reduce((s, m) => s + m.amount, 0)
  const expense = real.filter((m) => m.type === 'egreso').reduce((s, m) => s + m.amount, 0)
  const transfers = inDates.filter((m) => m.transferId && m.type === 'egreso')

  const days = Math.min(365, Math.max(14, from ? diffDays(to, from) + 1 : 365))
  const cash = useMemo(() => cashSeries(db, days, to || today, account || undefined), [db, days, to, today, account])
  const accSpark = useMemo(() => Object.fromEntries(db.accounts.map((a) => [a.id, cashSeries(db, 30, today, a.id).map((x) => x.saldo)])), [db, today])
  const totalCash = db.accounts.reduce((s, a) => s + accountBalance(db, a.id), 0)

  const flowSeries = useMemo(() => {
    const keyOf = (iso: string) => (days <= 45 ? iso : days <= 200 ? weekStart(iso) : iso.slice(0, 7))
    const m = new Map<string, { key: string; ingresos: number; egresos: number }>()
    for (const x of real) {
      const k = keyOf(x.date)
      const row = m.get(k) ?? { key: k, ingresos: 0, egresos: 0 }
      if (x.type === 'ingreso') row.ingresos += x.amount
      else row.egresos += x.amount
      m.set(k, row)
    }
    return { data: [...m.values()].sort((a, b) => a.key.localeCompare(b.key)), monthly: days > 200 }
  }, [real, days])

  const catTotals = useMemo(() => {
    const m = new Map<string, number>()
    for (const x of real) if (x.type === 'egreso') m.set(x.categoryId, (m.get(x.categoryId) ?? 0) + x.amount)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [real])
  const catSegs = [
    ...catTotals.slice(0, 5).map(([id, v], i) => ({ label: idx.byId.category.get(id)?.name ?? '—', value: v, color: SERIES[i], onClick: () => { setType('egreso'); setCat(id) } })),
    ...(catTotals.length > 5 ? [{ label: 'Otras categorías', value: catTotals.slice(5).reduce((s, [, v]) => s + v, 0), color: OTHER }] : []),
  ]

  const dues = useMemo(() => upcomingDues(db, idx, today), [db, idx, today])
  const duesIn = dues.filter((d) => d.kind === 'cobro')
  const duesOut = dues.filter((d) => d.kind !== 'cobro')
  const shownDues = (dueTab === 'cobro' ? duesIn : duesOut).filter((d) => d.overdue || diffDays(d.dueDate, today) <= 30)

  const activeFilters = [cat, act, method, account].filter(Boolean).length + (noReceipt ? 1 : 0)
  const clear = () => { setCat(''); setAct(''); setMethod(''); setAccount(''); setQ(''); setType('todos'); setParams({}) }

  const exportCSV = () => {
    downloadFile(`movimientos_${from || 'inicio'}_${to}.csv`, toCSV(rows.map((m) => ({
      Número: m.number, Fecha: date(m.date), Tipo: m.transferId ? 'transferencia' : m.type, Descripción: m.description, Categoría: idx.byId.category.get(m.categoryId)?.name ?? '', Actividad: m.activity,
      Cuenta: idx.byId.account.get(m.accountId)?.name ?? '', 'Medio de pago': m.method, Importe: m.type === 'ingreso' ? m.amount : -m.amount, Comprobante: m.receipt,
    }))))
  }

  const cols: Column<Movement>[] = [
    { key: 'date', header: 'Fecha', sort: (m) => m.date + m.number, cell: (m) => <span className="text-muted whitespace-nowrap">{date(m.date)}</span>, width: '100px' },
    {
      key: 'desc', header: 'Descripción', sort: (m) => m.description,
      cell: (m) => (
        <div className="min-w-[220px] flex items-center gap-2.5">
          <IconBox tone={movementVisual(m).tone} size="sm">{movementVisual(m).icon}</IconBox>
          <div className="min-w-0">
            <div className="text-ink font-medium line-clamp-1">{m.description}</div>
            <div className="text-[12px] text-muted">{m.number}{m.receipt ? ` · ${m.receipt}` : ''}</div>
          </div>
        </div>
      ),
    },
    { key: 'cat', header: 'Categoría', sort: (m) => idx.byId.category.get(m.categoryId)?.name ?? '', cell: (m) => <span className="whitespace-nowrap">{m.transferId ? 'Transferencia interna' : idx.byId.category.get(m.categoryId)?.name}</span>, hideBelow: 'md' },
    { key: 'act', header: 'Actividad', sort: (m) => m.activity, cell: (m) => <span className="whitespace-nowrap text-muted">{m.activity}</span>, hideBelow: 'xl' },
    { key: 'acc', header: 'Cuenta · Medio', cell: (m) => <div className="whitespace-nowrap"><div>{idx.byId.account.get(m.accountId)?.name}</div><div className="text-[12px] text-muted">{m.method}</div></div>, hideBelow: 'lg' },
    { key: 'amount', header: 'Importe', align: 'right', sort: (m) => (m.type === 'ingreso' ? m.amount : -m.amount), cell: (m) => <span className={cn('font-medium whitespace-nowrap', m.transferId ? 'text-transfer' : m.type === 'ingreso' ? 'text-positive' : 'text-ink')}>{m.type === 'ingreso' ? '+' : '−'} {money(m.amount)}</span> },
    { key: 'actions', header: '', cell: (m) => <RowMenu m={m} />, width: '48px', align: 'right' },
  ]

  // Lista agrupada por día
  const sorted = useMemo(() => [...rows].sort((a, b) => (a.date === b.date ? b.number.localeCompare(a.number) : b.date.localeCompare(a.date))), [rows])
  const groups = useMemo(() => {
    const out: { day: string; items: Movement[]; net: number }[] = []
    for (const m of sorted.slice(0, showAll)) {
      const g = out[out.length - 1]
      const v = isInternal(m) ? 0 : m.type === 'ingreso' ? m.amount : -m.amount
      if (g && g.day === m.date) { g.items.push(m); g.net += v } else out.push({ day: m.date, items: [m], net: v })
    }
    return out
  }, [sorted, showAll])
  const label = dayLabel(today)

  return (
    <div>
      <PageHeader
        title="Finanzas"
        description="Tu dinero en un solo lugar: saldos, ingresos, egresos, transferencias y lo que está por cobrar o pagar."
        actions={
          <>
            <Button icon={<Download className="size-4" />} onClick={exportCSV}>Exportar</Button>
            <Button icon={<ArrowLeftRight className="size-4" />} onClick={() => open({ kind: 'movement', type: 'transferencia' })}>Transferir</Button>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind: 'movement' })}>Nuevo movimiento</Button>
          </>
        }
      />

      {/* Saldo y cuentas */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 mb-5">
        <Card className="xl:col-span-2 overflow-hidden">
          <div className="px-6 pt-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-[13px] text-muted">{account ? idx.byId.account.get(account)?.name : 'Dinero disponible en todas las cuentas'}</div>
              <div className="text-[30px] font-semibold tracking-[-0.03em] tabular leading-tight mt-1"><CountUp value={account ? accountBalance(db, account) : totalCash} /></div>
            </div>
            <Tabs value={chart} onChange={setChart} items={[{ value: 'saldo', label: 'Evolución del saldo' }, { value: 'flujo', label: 'Ingresos y egresos' }]} />
          </div>
          <div className="px-2 pt-2 pb-3">
            {chart === 'saldo' ? (
              <AreaTrend data={cash} xKey="date" xFormat={dateShort} labelFormat={date} series={[{ key: 'saldo', label: 'Saldo', color: SERIES[0] }]} height={240} fitDomain />
            ) : (
              <>
                <Legend className="px-4 mb-1" items={[{ label: 'Ingresos', color: INCOME }, { label: 'Egresos', color: EXPENSE }]} />
                <BarsChart data={flowSeries.data} xKey="key" xFormat={(v) => (v.length === 7 ? v.slice(5) + '/' + v.slice(2, 4) : dateShort(v))} series={[{ key: 'ingresos', label: 'Ingresos', color: INCOME }, { key: 'egresos', label: 'Egresos', color: EXPENSE }]} height={224} />
              </>
            )}
          </div>
        </Card>
        <div className="flex flex-col gap-2.5">
          {db.accounts.map((a, i) => {
            const bal = accountBalance(db, a.id)
            const active = account === a.id
            return (
              <button key={a.id} onClick={() => setAccount(active ? '' : a.id)} className={cn('lift text-left rounded-2xl border bg-surface px-4 py-3 shadow-card cursor-pointer flex items-center gap-3', active ? 'border-brand-400 ring-2 ring-brand-400/25' : 'border-line/80 hover:border-line-strong')}>
                <span className="w-1 self-stretch rounded-full" style={{ background: SERIES[i] ?? OTHER }} />
                <div className="flex-1 min-w-0">
                  <div className="text-[12.5px] text-muted truncate">{a.name}</div>
                  <div className={cn('text-[17px] font-semibold tabular', bal < 0 ? 'text-negative' : 'text-ink')}>{money(bal)}</div>
                </div>
                <div className="w-20"><Sparkline data={accSpark[a.id]} color={SERIES[i] ?? OTHER} height={28} width={80} /></div>
              </button>
            )
          })}
          <p className="text-[11.5px] text-faint px-1">Tocá una cuenta para filtrar el gráfico y los movimientos.</p>
        </div>
      </div>

      <Card padded className="mb-5">
        <StatStrip items={[
          { label: 'Ingresos', value: money(income), sub: `${real.filter((m) => m.type === 'ingreso').length} movimientos`, tone: 'positive' },
          { label: 'Egresos', value: money(expense), sub: `${real.filter((m) => m.type === 'egreso').length} movimientos` },
          { label: 'Resultado del período', value: money(income - expense), sub: 'Ingresos − egresos', tone: income - expense >= 0 ? 'positive' : 'negative' },
          { label: 'Transferencias internas', value: transfers.length, sub: transfers.length ? moneyShort(transfers.reduce((s, m) => s + m.amount, 0)) + ' movidos' : 'No afectan el resultado' },
        ]} />
      </Card>

      <Card className="mb-5 overflow-hidden">
        <div className="px-5 pt-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-semibold text-ink">{story === 'mapa' ? '¿De dónde viene y a dónde va el dinero?' : '¿Cómo se llega al resultado?'}</h3>
            <p className="text-[12.5px] text-muted mt-0.5">{story === 'mapa' ? 'Ingresos que entran a caja y bancos, y en qué se usan. Pasá el cursor por cada flujo.' : 'Ventas y otros ingresos menos cada grupo de costos (criterio devengado).'}{from && ` · ${date(from)} al ${date(to)}`}</p>
          </div>
          <Tabs value={story} onChange={setStory} items={[{ value: 'mapa', label: 'Mapa del dinero' }, { value: 'cascada', label: 'Cascada del resultado' }]} />
        </div>
        <div className="px-2 pb-4 pt-2">
          {story === 'mapa' ? <MoneySankey db={db} range={{ from: from || '1900-01-01', to }} /> : <Waterfall db={db} range={{ from: from || '1900-01-01', to }} />}
        </div>
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 mb-7">
        <Card padded>
          <div className="flex items-center justify-between mb-1">
            <h3 className="text-[15px] font-semibold text-ink">Distribución de egresos</h3>
            <span className="text-[13px] font-semibold tabular">{money(expense)}</span>
          </div>
          <p className="text-[12.5px] text-muted mb-4">Tocá una categoría para ver sus movimientos.</p>
          {catSegs.length ? <StackBar segments={catSegs} format={moneyShort} height={12} columns={1} /> : <p className="text-muted text-[13px] py-8 text-center">Sin egresos con estos filtros.</p>}
        </Card>
        <Card padded>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2"><CalendarClock className="size-4 text-muted" /><h3 className="text-[15px] font-semibold text-ink">Próximos vencimientos</h3></div>
            <Tabs value={dueTab} onChange={setDueTab} items={[
              { value: 'cobro', label: 'A cobrar', count: duesIn.length },
              { value: 'pago', label: 'A pagar', count: duesOut.length },
            ]} />
          </div>
          <div className="flex items-baseline justify-between text-[12.5px] text-muted mb-3">
            <span>Vencidos y próximos 30 días</span>
            <span>Total pendiente <b className="text-ink tabular">{money((dueTab === 'cobro' ? duesIn : duesOut).reduce((s, d) => s + d.balance, 0))}</b></span>
          </div>
          <div className="flex flex-col gap-2 max-h-[320px] overflow-y-auto scrollbar-thin pr-1">
            {shownDues.slice(0, 12).map((d) => <DueRow key={d.id} d={d} today={today} />)}
            {!shownDues.length && <p className="text-muted text-[13px] py-8 text-center">Nada pendiente en los próximos 30 días.</p>}
          </div>
        </Card>
      </div>

      {/* Movimientos */}
      <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
        <div>
          <h2 className="text-[17px] font-semibold text-ink tracking-[-0.01em]">Movimientos</h2>
          <p className="text-[12.5px] text-muted mt-0.5">{rows.length} registros{from && ` entre el ${date(from)} y el ${date(to)}`}</p>
        </div>
        <Tabs value={view} onChange={setViewP} items={[{ value: 'lista', label: <span className="flex items-center gap-1.5"><LayoutList className="size-3.5" />Lista</span> }, { value: 'tabla', label: <span className="flex items-center gap-1.5"><Table2 className="size-3.5" />Tabla</span> }]} />
      </div>
      <Card className="overflow-hidden">
        <Toolbar>
          <Tabs value={type} onChange={(v) => { setType(v); setShowAll(25) }} items={[
            { value: 'todos', label: 'Todos', count: inDates.length },
            { value: 'ingreso', label: 'Ingresos', count: inDates.filter((m) => m.type === 'ingreso' && !m.transferId).length },
            { value: 'egreso', label: 'Egresos', count: inDates.filter((m) => m.type === 'egreso' && !m.transferId).length },
            { value: 'transferencia', label: 'Transferencias', count: transfers.length },
            { value: 'pendientes', label: 'Pendientes', count: dues.length },
          ]} />
          <SearchInput value={q} onChange={setQ} placeholder="Buscar descripción, N°, comprobante…" className="w-full sm:w-72 sm:ml-auto" />
        </Toolbar>
        {type !== 'pendientes' && (
          <Toolbar className="bg-subtle/60">
            <div className="flex items-center gap-1.5">
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-[150px] h-9" aria-label="Desde" />
              <span className="text-muted text-[12px]">a</span>
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-[150px] h-9" aria-label="Hasta" />
            </div>
            <FilterSelect label="Categoría" value={cat} onChange={setCat} options={db.categories.filter((c) => type === 'todos' || c.type === type).map((c) => ({ value: c.id, label: c.name }))} />
            <FilterSelect label="Actividad" value={act} onChange={setAct} options={ACTIVITIES.map((a) => ({ value: a, label: a }))} />
            <FilterSelect label="Medio" value={method} onChange={setMethod} options={PAYMENT_METHODS.map((a) => ({ value: a, label: a }))} />
            <FilterSelect label="Cuenta" value={account} onChange={setAccount} options={db.accounts.map((a) => ({ value: a.id, label: a.name }))} />
            {noReceipt && <Badge tone="warning" className="h-7"><FileWarning className="size-3.5" /> Sólo sin comprobante</Badge>}
            {(activeFilters > 0 || q || type !== 'todos') && <Button variant="ghost" size="sm" onClick={clear}>Limpiar filtros</Button>}
          </Toolbar>
        )}

        {type === 'pendientes' ? (
          <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-2">
            {dues.filter((d) => matches(q, d.party, d.number)).map((d) => <DueRow key={d.id} d={d} today={today} />)}
            {!dues.length && <div className="col-span-full py-12"><EmptyState art="calendar" icon={<CalendarClock />} title="No hay pendientes" description="Todas las operaciones están saldadas." /></div>}
          </div>
        ) : view === 'tabla' ? (
          <DataTable
            key={`${type}-${cat}-${act}-${method}-${account}-${q}-${from}-${to}`}
            rows={rows}
            columns={cols}
            pageSize={15}
            defaultSort={{ key: 'date', dir: 'desc' }}
            onRowClick={(m) => open({ kind: 'view-movement', id: m.id })}
            empty={<EmptyState art="receipt" icon={<Wallet />} title="No hay movimientos" description="Probá cambiar los filtros o el rango de fechas." action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind: 'movement' })}>Nuevo movimiento</Button>} />}
          />
        ) : rows.length === 0 ? (
          <div className="py-14"><EmptyState art="receipt" icon={<Wallet />} title="No hay movimientos" description="Probá cambiar los filtros o el rango de fechas, o registrá uno nuevo." action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind: 'movement' })}>Nuevo movimiento</Button>} /></div>
        ) : (
          <div className="px-2 sm:px-4 py-3">
            {groups.map((g) => (
              <div key={g.day} className="mb-3">
                <div className="flex items-center justify-between px-2 py-1.5 sticky top-[60px] bg-surface/95 backdrop-blur z-[1]">
                  <span className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-faint">{label(g.day)}</span>
                  <span className={cn('text-[12px] tabular', g.net >= 0 ? 'text-positive' : 'text-muted')}>{g.net >= 0 ? '+' : '−'} {money(Math.abs(g.net))}</span>
                </div>
                {g.items.map((m) => {
                  const v = movementVisual(m)
                  return (
                    <div key={m.id} onClick={() => open({ kind: 'view-movement', id: m.id })} className="group flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-ink/[0.03] cursor-pointer">
                      <IconBox tone={v.tone}>{v.icon}</IconBox>
                      <div className="flex-1 min-w-0">
                        <div className="text-[13.5px] text-ink font-medium truncate flex items-center gap-1.5">
                          {m.link && <Link2 className="size-3.5 text-faint shrink-0" />}
                          {m.description}
                        </div>
                        <div className="text-[12px] text-muted truncate">
                          {m.transferId ? 'Transferencia interna' : idx.byId.category.get(m.categoryId)?.name} · {idx.byId.account.get(m.accountId)?.name} · {m.method}
                        </div>
                      </div>
                      <div className="hidden md:flex items-center gap-2">
                        <Badge tone="neutral">{m.activity}</Badge>
                        {!m.receipt && !m.link && !m.transferId && m.type === 'egreso' ? <Badge tone="warning"><FileWarning className="size-3" />Sin comprobante</Badge> : m.receipt ? <span title={m.receipt}><Paperclip className="size-3.5 text-faint" /></span> : null}
                      </div>
                      <span className={cn('text-[14px] font-semibold tabular whitespace-nowrap w-[130px] text-right', m.transferId ? 'text-transfer' : m.type === 'ingreso' ? 'text-positive' : 'text-ink')}>
                        {m.type === 'ingreso' ? '+' : '−'} {money(m.amount)}
                      </span>
                      <RowMenu m={m} />
                    </div>
                  )
                })}
              </div>
            ))}
            {sorted.length > showAll && (
              <div className="flex justify-center py-3">
                <Button onClick={() => setShowAll((n) => n + 60)}>Mostrar más ({sorted.length - showAll} restantes)</Button>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  )
}

function weekStart(iso: string) {
  const d = new Date(iso + 'T00:00:00')
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
