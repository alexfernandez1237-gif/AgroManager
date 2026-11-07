import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowDownLeft, ArrowUpRight, Download, Eye, FileWarning, Link2, MoreHorizontal, Pencil, Plus, Scale, Trash2, Wallet } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { ACTIVITIES, PAYMENT_METHODS, type Movement } from '@/data/types'
import { accountBalance, isInternal, periodRange } from '@/data/selectors'
import {
  Badge, Button, Card, CardHeader, DataTable, EmptyState, FilterSelect, Input, MenuItem, Metric, PageHeader, Popover, SearchInput, Tabs,
  Toolbar, useConfirm, useToast, type Column,
} from '@/components/ui'
import { BarsChart, EXPENSE, INCOME, Legend } from '@/components/charts'
import { date, dateShort, money } from '@/lib/format'
import { cn, downloadFile, matches, toCSV } from '@/lib/utils'

function RowMenu({ m }: { m: Movement }) {
  const [open, setOpen] = useState(false)
  const { open: openO } = useUI()
  const { remove } = useStore()
  const confirm = useConfirm()
  const toast = useToast()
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
          if (await confirm({ title: 'Eliminar movimiento', description: <>Se eliminará <b>{m.number}</b> · {m.description} por <b>{money(m.amount)}</b>.</>, danger: true, confirmLabel: 'Eliminar' })) {
            remove('movements', m.id)
            toast({ tone: 'success', title: 'Movimiento eliminado' })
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

  const [type, setType] = useState<'todos' | 'ingreso' | 'egreso'>((params.get('tipo') as 'ingreso' | 'egreso') ?? 'todos')
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [act, setAct] = useState('')
  const [method, setMethod] = useState('')
  const [account, setAccount] = useState('')
  const noReceipt = params.get('sinComprobante') === '1'

  const inDates = useMemo(() => db.movements.filter((m) => (!from || m.date >= from) && (!to || m.date <= to)), [db.movements, from, to])
  const rows = useMemo(
    () =>
      inDates
        .filter((m) => (type === 'todos' || m.type === type) && (!cat || m.categoryId === cat) && (!act || m.activity === act) && (!method || m.method === method) && (!account || m.accountId === account))
        .filter((m) => !noReceipt || (!m.receipt && !m.link && m.type === 'egreso'))
        .filter((m) => matches(q, m.number, m.description, m.receipt, idx.byId.category.get(m.categoryId)?.name, m.notes)),
    [inDates, type, cat, act, method, account, q, idx, noReceipt],
  )
  const real = rows.filter((m) => !isInternal(m))
  const income = real.filter((m) => m.type === 'ingreso').reduce((s, m) => s + m.amount, 0)
  const expense = real.filter((m) => m.type === 'egreso').reduce((s, m) => s + m.amount, 0)
  const cash = db.accounts.reduce((s, a) => s + accountBalance(db, a.id), 0)

  // serie diaria/semanal para el gráfico de flujo
  const flowSeries = useMemo(() => {
    const days = from ? Math.max(1, (new Date(to).getTime() - new Date(from).getTime()) / 86400000) : 999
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
  }, [real, from, to])

  const activeFilters = [cat, act, method, account].filter(Boolean).length + (noReceipt ? 1 : 0)
  const clear = () => { setCat(''); setAct(''); setMethod(''); setAccount(''); setQ(''); setType('todos'); setParams({}) }

  const exportCSV = () => {
    downloadFile(`movimientos_${from || 'inicio'}_${to}.csv`, toCSV(rows.map((m) => ({
      Número: m.number, Fecha: date(m.date), Tipo: m.type, Descripción: m.description, Categoría: idx.byId.category.get(m.categoryId)?.name ?? '', Actividad: m.activity,
      Cuenta: idx.byId.account.get(m.accountId)?.name ?? '', 'Medio de pago': m.method, Importe: m.type === 'ingreso' ? m.amount : -m.amount, Comprobante: m.receipt,
    }))))
  }

  const cols: Column<Movement>[] = [
    { key: 'date', header: 'Fecha', sort: (m) => m.date + m.number, cell: (m) => <span className="text-muted whitespace-nowrap">{date(m.date)}</span>, width: '100px' },
    {
      key: 'desc', header: 'Descripción', sort: (m) => m.description,
      cell: (m) => (
        <div className="min-w-[220px]">
          <div className="text-ink font-medium flex items-center gap-1.5">
            {m.link && <Link2 className="size-3.5 text-faint shrink-0" />}
            <span className="line-clamp-1">{m.description}</span>
          </div>
          <div className="text-[12px] text-muted">{m.number}{m.receipt ? ` · ${m.receipt}` : ''}</div>
        </div>
      ),
    },
    { key: 'cat', header: 'Categoría', sort: (m) => idx.byId.category.get(m.categoryId)?.name ?? '', cell: (m) => <span className="whitespace-nowrap">{idx.byId.category.get(m.categoryId)?.name}</span>, hideBelow: 'md' },
    { key: 'act', header: 'Actividad', sort: (m) => m.activity, cell: (m) => <span className="whitespace-nowrap text-muted">{m.activity}</span>, hideBelow: 'xl' },
    { key: 'acc', header: 'Cuenta · Medio', cell: (m) => <div className="whitespace-nowrap"><div>{idx.byId.account.get(m.accountId)?.name}</div><div className="text-[12px] text-muted">{m.method}</div></div>, hideBelow: 'lg' },
    { key: 'receipt', header: 'Comp.', cell: (m) => (m.receipt || m.link ? <Badge tone="positive">OK</Badge> : <Badge tone="warning">Falta</Badge>), hideBelow: '2xl', align: 'center' },
    { key: 'amount', header: 'Importe', align: 'right', sort: (m) => (m.type === 'ingreso' ? m.amount : -m.amount), cell: (m) => <span className={cn('font-medium whitespace-nowrap', m.type === 'ingreso' ? 'text-positive' : 'text-ink')}>{m.type === 'ingreso' ? '+' : '−'} {money(m.amount)}</span> },
    { key: 'actions', header: '', cell: (m) => <RowMenu m={m} />, width: '48px', align: 'right' },
  ]

  return (
    <div>
      <PageHeader
        title="Finanzas"
        description="Ingresos, egresos y saldos de caja y bancos. Los cobros y pagos de ventas y compras se registran acá automáticamente."
        actions={
          <>
            <Button icon={<Download className="size-4" />} onClick={exportCSV}>Exportar</Button>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind: 'movement' })}>Nuevo movimiento</Button>
          </>
        }
      />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Metric icon={<ArrowDownLeft />} label="Ingresos" value={money(income)} sub={`${real.filter((m) => m.type === 'ingreso').length} movimientos`} tone="positive" />
        <Metric icon={<ArrowUpRight />} label="Egresos" value={money(expense)} sub={`${real.filter((m) => m.type === 'egreso').length} movimientos`} />
        <Metric icon={<Scale />} label="Resultado (caja)" value={money(income - expense)} tone={income - expense >= 0 ? 'positive' : 'negative'} sub="Ingresos − egresos filtrados" />
        <Metric icon={<Wallet />} label="Saldo total en cuentas" value={money(cash)} sub="A la fecha" />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 mb-6">
        <Card className="xl:col-span-2">
          <CardHeader title="Flujo de fondos" subtitle={flowSeries.monthly ? 'Por mes' : 'Según movimientos filtrados'} actions={<Legend items={[{ label: 'Ingresos', color: INCOME }, { label: 'Egresos', color: EXPENSE }]} />} />
          <div className="px-3 pb-4">
            <BarsChart data={flowSeries.data} xKey="key" xFormat={(v) => (v.length === 7 ? v.slice(5) + '/' + v.slice(2, 4) : dateShort(v))} series={[{ key: 'ingresos', label: 'Ingresos', color: INCOME }, { key: 'egresos', label: 'Egresos', color: EXPENSE }]} height={220} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Saldos por cuenta" subtitle="Al día de hoy" />
          <ul className="px-5 pb-4 divide-y divide-line">
            {db.accounts.map((a) => {
              const bal = accountBalance(db, a.id)
              return (
                <li key={a.id} className="py-2.5 flex items-center justify-between gap-3">
                  <button onClick={() => setAccount(account === a.id ? '' : a.id)} className={cn('text-left cursor-pointer', account === a.id && 'text-brand-700')}>
                    <div className="text-[13px] font-medium">{a.name}</div>
                    <div className="text-[12px] text-muted">{a.kind}</div>
                  </button>
                  <span className={cn('text-[13.5px] font-semibold tabular', bal < 0 ? 'text-negative' : 'text-ink')}>{money(bal)}</span>
                </li>
              )
            })}
          </ul>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <Toolbar>
          <Tabs value={type} onChange={setType} items={[
            { value: 'todos', label: 'Todos', count: inDates.length },
            { value: 'ingreso', label: 'Ingresos', count: inDates.filter((m) => m.type === 'ingreso').length },
            { value: 'egreso', label: 'Egresos', count: inDates.filter((m) => m.type === 'egreso').length },
          ]} />
          <SearchInput value={q} onChange={setQ} placeholder="Buscar descripción, N°, comprobante…" className="w-full sm:w-72 sm:ml-auto" />
        </Toolbar>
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
          <span className="ml-auto text-[12.5px] text-muted tabular">{rows.length} resultados</span>
        </Toolbar>
        <DataTable
          key={`${type}-${cat}-${act}-${method}-${account}-${q}-${from}-${to}`}
          rows={rows}
          columns={cols}
          pageSize={15}
          defaultSort={{ key: 'date', dir: 'desc' }}
          onRowClick={(m) => open({ kind: 'view-movement', id: m.id })}
          empty={<EmptyState icon={<Wallet />} title="No hay movimientos" description="Probá cambiar los filtros o el rango de fechas." action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind: 'movement' })}>Nuevo movimiento</Button>} />}
        />
      </Card>
    </div>
  )
}

function weekStart(iso: string) {
  const d = new Date(iso + 'T00:00:00')
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
