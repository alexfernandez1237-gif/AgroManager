import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, CalendarClock, Eye, FileWarning, Link2, MoreHorizontal, Paperclip, Pencil, Plus, Trash2, Wallet } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUndoableRemove } from '@/lib/useUndo'
import { useUI } from '@/components/layout/ui-state'
import { ACTIVITIES, PAYMENT_METHODS, type Movement } from '@/data/types'
import { accountBalance, cashSeries, isInternal, mvARS, periodRange, totalCash as totalCashARS } from '@/data/selectors'
import { allDues } from '@/lib/dues'
import { FitValue } from '@/components/ui/FitValue'
import { Badge, Button, Card, EmptyState, FilterSelect, IconBox, Input, MenuItem, PageHeader, Popover, SearchInput, Sparkline, StackBar, StatStrip, Tabs, Toolbar, useConfirm, type IconTone } from '@/components/ui'
import { AreaTrend, BarsChart, EXPENSE, INCOME, Legend, OTHER, SERIES } from '@/components/charts'
import { topSegments } from '@/lib/palette'
import { CountUp, MoneySankey } from '@/components/charts/money'
import { date, dateShort, dayLabel, diffDays, money, moneyShort, plural } from '@/lib/format'
import { formatMoney } from '@/lib/currency'
import { cn, matches } from '@/lib/utils'
import { ExportButtons } from '@/components/ExportButtons'
import { movementsDoc } from '@/lib/exports'

type TypeFilter = 'todos' | 'ingreso' | 'egreso' | 'transferencia'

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
          if (await confirm({ title: m.transferId ? 'Eliminar transferencia' : 'Eliminar movimiento', description: <>Se eliminará <b>{m.number}</b> · {m.description} por <b>{formatMoney(m.amount, m.currency)}</b>.{m.transferId && ' También se elimina el movimiento de la otra cuenta.'}</>, danger: true, confirmLabel: 'Eliminar' })) {
            undoRemove('movements', m.id, 'Movimiento eliminado')
          }
        }}>Eliminar</MenuItem>
      </Popover>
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
  const [account, setAccount] = useState(params.get('cuenta') ?? '')
  const [chart, setChart] = useState<'saldo' | 'flujo'>('saldo')
  const [showAll, setShowAll] = useState(25)
  const noReceipt = params.get('sinComprobante') === '1'

  const inDates = useMemo(() => db.movements.filter((m) => (!from || m.date >= from) && (!to || m.date <= to)), [db.movements, from, to])
  const rows = useMemo(
    () =>
      inDates
        .filter((m) => type === 'todos' || (type === 'transferencia' ? !!m.transferId : m.type === type && !m.transferId))
        .filter((m) => (!cat || m.categoryId === cat) && (!act || m.activity === act) && (!method || m.method === method) && (!account || m.accountId === account))
        .filter((m) => !noReceipt || (!m.receipt && !m.link && m.type === 'egreso' && !m.transferId))
        .filter((m) => matches(q, m.number, m.description, m.receipt, idx.byId.category.get(m.categoryId)?.name, m.notes)),
    [inDates, type, cat, act, method, account, q, idx, noReceipt],
  )
  const real = rows.filter((m) => !isInternal(m))
  const income = real.filter((m) => m.type === 'ingreso').reduce((s, m) => s + mvARS(m), 0)
  const expense = real.filter((m) => m.type === 'egreso').reduce((s, m) => s + mvARS(m), 0)
  const transfers = inDates.filter((m) => m.transferId && m.type === 'egreso')

  const days = Math.min(365, Math.max(14, from ? diffDays(to, from) + 1 : 365))
  const cash = useMemo(() => cashSeries(db, days, to || today, account || undefined), [db, days, to, today, account])
  const accSpark = useMemo(() => Object.fromEntries(db.accounts.map((a) => [a.id, cashSeries(db, 30, today, a.id).map((x) => x.saldo)])), [db, today])
  const totalCash = totalCashARS(db)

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
    for (const x of real) if (x.type === 'egreso') m.set(x.categoryId, (m.get(x.categoryId) ?? 0) + mvARS(x))
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [real])
  const catSegs = topSegments(catTotals.map(([id, v]) => ({ label: idx.byId.category.get(id)?.name ?? '—', value: v, onClick: () => { setType('egreso'); setCat(id) } })), 5, 'Otras categorías')

  const dues = useMemo(() => allDues(db, idx, today), [db, idx, today])
  const duesIn = dues.filter((d) => d.kind === 'cobro')
  const duesOut = dues.filter((d) => d.kind !== 'cobro')

  const activeFilters = [cat, act, method, account].filter(Boolean).length + (noReceipt ? 1 : 0)
  const clear = () => { setCat(''); setAct(''); setMethod(''); setAccount(''); setQ(''); setType('todos'); setParams({}) }




  // Lista agrupada por día
  const sorted = useMemo(() => [...rows].sort((a, b) => (a.date === b.date ? b.number.localeCompare(a.number) : b.date.localeCompare(a.date))), [rows])
  const groups = useMemo(() => {
    const out: { day: string; items: Movement[]; net: number }[] = []
    for (const m of sorted.slice(0, showAll)) {
      const g = out[out.length - 1]
      const v = isInternal(m) ? 0 : m.type === 'ingreso' ? mvARS(m) : -mvARS(m)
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
            <ExportButtons size="md" build={() => ({ ...movementsDoc(db, today, rows), subtitle: `${from ? `Del ${date(from)}` : 'Desde el inicio'} al ${date(to)}` })} />
            <Button icon={<ArrowLeftRight className="size-4" />} onClick={() => open({ kind: 'movement', type: 'transferencia' })}>Transferir</Button>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind: 'movement' })}>Nuevo movimiento</Button>
          </>
        }
      />

      {/* Saldo y cuentas */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 mb-5">
        <Card className="xl:col-span-2 overflow-hidden flex flex-col">
          <div className="px-6 pt-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-[13px] text-muted">{account ? idx.byId.account.get(account)?.name : 'Dinero disponible en todas las cuentas'}</div>
              <div className="font-display text-[34px] font-semibold tracking-[-0.03em] tabular leading-tight mt-1"><CountUp value={account ? accountBalance(db, account) : totalCash} format={(n) => formatMoney(n, account ? idx.byId.account.get(account)?.currency ?? 'ARS' : 'ARS')} /></div>
            </div>
            <Tabs value={chart} onChange={setChart} items={[{ value: 'saldo', label: 'Evolución del saldo' }, { value: 'flujo', label: 'Ingresos y egresos' }]} />
          </div>
          {/* El gráfico ocupa todo el alto de la tarjeta (al lado está la lista de cuentas). */}
          <div className="px-2 pt-2 pb-3 flex-1 flex flex-col min-h-[260px]">
            {chart === 'flujo' && <Legend className="px-4 mb-1" items={[{ label: 'Ingresos', color: INCOME }, { label: 'Egresos', color: EXPENSE }]} />}
            <div className="relative flex-1 min-h-[224px]">
              <div className="absolute inset-0">
                {chart === 'saldo' ? (
                  <AreaTrend data={cash} xKey="date" xFormat={dateShort} labelFormat={date} series={[{ key: 'saldo', label: 'Saldo', color: SERIES[0] }]} height="100%" fitDomain />
                ) : (
                  <BarsChart data={flowSeries.data} xKey="key" xFormat={(v) => (v.length === 7 ? v.slice(5) + '/' + v.slice(2, 4) : dateShort(v))} series={[{ key: 'ingresos', label: 'Ingresos', color: INCOME }, { key: 'egresos', label: 'Egresos', color: EXPENSE }]} height="100%" />
                )}
              </div>
            </div>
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
                  <div className={cn('text-[17px] font-semibold tabular', bal < 0 ? 'text-negative' : 'text-ink')}>{formatMoney(bal, a.currency)}</div>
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
          { label: 'Ingresos', value: money(income), sub: `${plural(real.filter((m) => m.type === 'ingreso').length, 'movimiento', 'movimientos')}`, tone: 'positive' },
          { label: 'Egresos', value: money(expense), sub: `${plural(real.filter((m) => m.type === 'egreso').length, 'movimiento', 'movimientos')}` },
          { label: 'Diferencia de caja', value: money(income - expense), sub: 'Lo que entró menos lo que salió', tone: income - expense >= 0 ? 'positive' : 'negative' },
          { label: 'Transferencias internas', value: transfers.length, sub: transfers.length ? moneyShort(transfers.reduce((s, m) => s + mvARS(m), 0)) + ' movidos' : 'No afectan el resultado' },
        ]} />
      </Card>

      <Card className="mb-5 overflow-hidden">
        <div className="px-5 pt-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-ink">¿De dónde viene y a dónde va el dinero?</h2>
            <p className="text-[12.5px] text-muted mt-0.5">Ingresos que entran a caja y bancos, y en qué se usan.<span className="max-sm:hidden"> Pasá el cursor por cada flujo.</span>{from && ` · ${date(from)} al ${date(to)}`}</p>
          </div>
        </div>
        <div className="px-2 pb-4 pt-2">
          <MoneySankey db={db} range={{ from: from || '1900-01-01', to }} />
        </div>
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 mb-7">
        <Card padded>
          <div className="flex items-center justify-between mb-1">
            <h2 className="text-[15px] font-semibold text-ink">Distribución de egresos</h2>
            <span className="text-[13px] font-semibold tabular">{money(expense)}</span>
          </div>
          <p className="text-[12.5px] text-muted mb-4">Tocá una categoría para ver sus movimientos.</p>
          {catSegs.length ? <StackBar segments={catSegs} format={moneyShort} height={12} columns={1} /> : <p className="text-muted text-[13px] py-8 text-center">Sin egresos con estos filtros.</p>}
        </Card>
        <Card padded className="flex flex-col">
          <div className="flex items-center gap-2 mb-1"><CalendarClock className="size-4 text-muted" /><h2 className="text-[15px] font-semibold text-ink">Cobros y pagos pendientes</h2></div>
          <p className="text-[12.5px] text-muted mb-4">El detalle día por día está en la Agenda.</p>
          <div className="grid grid-cols-2 gap-3 flex-1">
            <div className="min-w-0 rounded-xl border border-line p-3.5">
              <div className="text-[12.5px] text-muted">A cobrar</div>
              <div className="text-[18px] font-semibold tabular text-ink"><FitValue value={money(duesIn.reduce((s, d) => s + d.balance, 0))} /></div>
              <div className="text-[12px] text-negative">{moneyShort(duesIn.filter((d) => d.overdue).reduce((s, d) => s + d.balance, 0))} vencido</div>
            </div>
            <div className="min-w-0 rounded-xl border border-line p-3.5">
              <div className="text-[12.5px] text-muted">A pagar</div>
              <div className="text-[18px] font-semibold tabular text-ink"><FitValue value={money(duesOut.reduce((s, d) => s + d.balance, 0))} /></div>
              {((x) => x > 0.5 && <div className="text-[12px] text-muted">{moneyShort(x)} de canon y arrendamientos</div>)(duesOut.filter((d) => d.kind === 'canon' || d.kind === 'arrendamiento').reduce((s, d) => s + d.balance, 0))}
              <div className="text-[12px] text-muted">{((n) => n === 0 ? 'Nada vence esta semana' : n === 1 ? '1 vence esta semana' : `${n} vencen esta semana`)(duesOut.filter((d) => !d.overdue && d.dueDate >= today && diffDays(d.dueDate, today) <= 7).length)}</div>
            </div>
          </div>
          <Link to="/agenda" className="mt-4 self-start text-[13px] font-medium text-brand-700 hover:underline">Ver la agenda de vencimientos →</Link>
        </Card>
      </div>

      {/* Movimientos */}
      <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
        <div>
          <h2 className="text-[17px] font-semibold text-ink tracking-[-0.01em]">Movimientos</h2>
          <p className="text-[12.5px] text-muted mt-0.5">{rows.length} registros{from && ` entre el ${date(from)} y el ${date(to)}`}</p>
        </div>
      </div>
      <Card className="overflow-hidden">
        <Toolbar>
          <Tabs value={type} onChange={(v) => { setType(v); setShowAll(25) }} items={[
            { value: 'todos', label: 'Todos', count: inDates.length },
            { value: 'ingreso', label: 'Ingresos', count: inDates.filter((m) => m.type === 'ingreso' && !m.transferId).length },
            { value: 'egreso', label: 'Egresos', count: inDates.filter((m) => m.type === 'egreso' && !m.transferId).length },
            { value: 'transferencia', label: 'Transferencias', count: transfers.length },
          ]} />
          <SearchInput value={q} onChange={setQ} placeholder="Buscar descripción, N°, comprobante…" className="w-full sm:w-72 sm:ml-auto" />
        </Toolbar>
        {(
          <Toolbar className="bg-subtle/60">
            <div className="flex items-center gap-1.5 max-sm:w-full">
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-[150px] h-9 max-sm:w-auto max-sm:flex-1 max-sm:min-w-0" aria-label="Desde" />
              <span className="text-muted text-[12px]">a</span>
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-[150px] h-9 max-sm:w-auto max-sm:flex-1 max-sm:min-w-0" aria-label="Hasta" />
            </div>
            <FilterSelect label="Categoría" value={cat} onChange={setCat} options={db.categories.filter((c) => type === 'todos' || c.type === type).map((c) => ({ value: c.id, label: c.name }))} />
            <FilterSelect label="Actividad" value={act} onChange={setAct} options={ACTIVITIES.map((a) => ({ value: a, label: a }))} />
            <FilterSelect label="Medio" value={method} onChange={setMethod} options={PAYMENT_METHODS.map((a) => ({ value: a, label: a }))} />
            <FilterSelect label="Cuenta" value={account} onChange={setAccount} options={db.accounts.map((a) => ({ value: a.id, label: a.name }))} />
            {noReceipt && <Badge tone="warning" className="h-7"><FileWarning className="size-3.5" /> Sólo sin comprobante</Badge>}
            {(activeFilters > 0 || q || type !== 'todos') && <Button variant="ghost" size="sm" onClick={clear}>Limpiar filtros</Button>}
          </Toolbar>
        )}

        {rows.length === 0 ? (
          <div className="py-14"><EmptyState art="receipt" icon={<Wallet />} title="No hay movimientos" description="Probá cambiar los filtros o el rango de fechas, o registrá uno nuevo." action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind: 'movement' })}>Nuevo movimiento</Button>} /></div>
        ) : (
          <div className="px-2 sm:px-4 py-3">
            {groups.map((g) => (
              <div key={g.day} className="mb-3">
                <div className="flex items-center justify-between px-2 py-1.5 sticky top-[60px] bg-surface/95 backdrop-blur z-[1]">
                  <span className="text-[12.5px] font-medium text-muted">{label(g.day)}</span>
                  <span className={cn('text-[12px] tabular', g.net >= 0 ? 'text-positive' : 'text-muted')}>{g.net >= 0 ? '+' : '−'}&nbsp;{money(Math.abs(g.net))}</span>
                </div>
                {g.items.map((m) => {
                  const v = movementVisual(m)
                  return (
                    <div key={m.id} onClick={() => open({ kind: 'view-movement', id: m.id })} className="group flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-ink/[0.03] cursor-pointer">
                      <IconBox tone={v.tone}>{v.icon}</IconBox>
                      <div className="flex-1 min-w-0">
                        <div className="text-[13.5px] text-ink font-medium flex items-center gap-1.5 min-w-0">
                          {m.link && <Link2 className="size-3.5 text-faint shrink-0" />}
                          <span className="truncate">{m.description}</span>
                        </div>
                        <div className="text-[12px] text-muted truncate">
                          {m.transferId ? 'Transferencia interna' : idx.byId.category.get(m.categoryId)?.name} · {idx.byId.account.get(m.accountId)?.name} · {m.method}
                        </div>
                      </div>
                      <div className="hidden md:flex items-center gap-2">
                        <Badge tone="neutral">{m.activity}</Badge>
                        {!m.receipt && !m.link && !m.transferId && m.type === 'egreso' ? <Badge tone="warning"><FileWarning className="size-3" />Sin comprobante</Badge> : m.receipt ? <span title={m.receipt}><Paperclip className="size-3.5 text-faint" /></span> : null}
                      </div>
                      <span className={cn('text-[14px] font-semibold tabular whitespace-nowrap shrink-0 sm:w-[130px] text-right', m.transferId ? 'text-transfer' : m.type === 'ingreso' ? 'text-positive' : 'text-ink')}>
                        {m.type === 'ingreso' ? '+' : '−'} {formatMoney(m.amount, m.currency)}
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
