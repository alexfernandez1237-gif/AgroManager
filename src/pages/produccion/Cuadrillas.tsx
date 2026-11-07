import { useMemo, useState } from 'react'
import { HandCoins, MoreHorizontal, Pencil, Phone, Plus, Trash2, UserCog, Users } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { crewJobBalance, crewJobTotal, inRange, periodRange } from '@/data/selectors'
import type { CrewJob } from '@/data/types'
import { Badge, Button, Card, DataTable, FilterSelect, MenuItem, Metric, PageHeader, Popover, SearchInput, Tabs, Toolbar, useConfirm, useToast, type Column } from '@/components/ui'
import { CrewForm, CrewJobForm } from '@/components/forms/production'
import { date, money, number } from '@/lib/format'
import { cn, matches } from '@/lib/utils'

type Row = CrewJob & { total: number; balance: number; crew: string; lot: string }

export function Cuadrillas() {
  const { db, idx, today, remove } = useStore()
  const { open } = useUI()
  const confirm = useConfirm()
  const toast = useToast()
  const [form, setForm] = useState<{ k: 'crew' | 'job'; id?: string; crewId?: string } | null>(null)
  const [tab, setTab] = useState<'todos' | 'pendientes' | 'pagados'>('todos')
  const [crew, setCrew] = useState('')
  const [q, setQ] = useState('')
  const month = periodRange('month', today).current

  const rows = useMemo<Row[]>(() => db.crewJobs.map((j) => {
    const lot = j.lotId ? idx.byId.lot.get(j.lotId) : undefined
    return { ...j, total: crewJobTotal(j), balance: crewJobBalance(j, idx), crew: idx.byId.crew.get(j.crewId)?.name ?? '—', lot: lot ? `${idx.byId.field.get(lot.fieldId)?.name} · ${lot.name}` : 'Galpón / general' }
  }), [db.crewJobs, idx])
  const filtered = rows.filter((r) => (tab === 'todos' || (tab === 'pendientes' && r.balance > 0) || (tab === 'pagados' && r.balance === 0)) && (!crew || r.crewId === crew) && matches(q, r.task, r.crew, r.lot))
  const pending = rows.reduce((s, r) => s + r.balance, 0)
  const monthRows = rows.filter((r) => inRange(r.date, month))
  const jornales = monthRows.reduce((s, r) => s + r.workers * r.days, 0)

  const cols: Column<Row>[] = [
    { key: 'date', header: 'Fecha', sort: (r) => r.date, cell: (r) => <span className="text-muted whitespace-nowrap">{date(r.date)}</span> },
    { key: 'crew', header: 'Cuadrilla', sort: (r) => r.crew, cell: (r) => <span className="text-ink font-medium whitespace-nowrap">{r.crew}</span> },
    { key: 'task', header: 'Tarea', sort: (r) => r.task, cell: (r) => <div className="min-w-[160px]"><div>{r.task}</div><div className="text-[12px] text-muted">{r.lot}</div></div> },
    { key: 'jor', header: 'Jornales', align: 'right', sort: (r) => r.workers * r.days, cell: (r) => <span className="whitespace-nowrap">{r.workers} × {number(r.days)} d</span>, hideBelow: 'md' },
    { key: 'rate', header: 'Jornal', align: 'right', cell: (r) => money(r.rate), hideBelow: 'lg' },
    { key: 'total', header: 'Total', align: 'right', sort: (r) => r.total, cell: (r) => <span className="font-medium text-ink whitespace-nowrap">{money(r.total)}</span> },
    { key: 'status', header: 'Pago', sort: (r) => r.balance, cell: (r) => (r.balance > 0 ? <Badge tone="warning" dot>Pendiente</Badge> : <Badge tone="positive" dot>Pagado</Badge>) },
    { key: 'a', header: '', width: '48px', cell: (r) => <JobMenu r={r} onEdit={() => setForm({ k: 'job', id: r.id })} onPay={() => open({ kind: 'payment', mode: 'pago', crewJobId: r.id })} onDelete={async () => {
      if (await confirm({ title: 'Eliminar trabajo', description: <>Se eliminará el trabajo y sus pagos vinculados ({money(r.total - r.balance)}).</>, danger: true, confirmLabel: 'Eliminar' })) { remove('crewJobs', r.id); toast({ tone: 'success', title: 'Trabajo eliminado' }) }
    }} /> },
  ]

  return (
    <div>
      <PageHeader
        title="Cuadrillas"
        description="Trabajos de cuadrillas, jornales devengados y pagos. Los trabajos imputados a un lote suman a sus costos de producción."
        actions={<><Button icon={<UserCog className="size-4" />} onClick={() => setForm({ k: 'crew' })}>Nueva cuadrilla</Button><Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setForm({ k: 'job' })}>Registrar trabajo</Button></>}
      />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Metric icon={<Users />} label="Cuadrillas activas" value={db.crews.filter((c) => c.active).length} sub={`${db.crews.filter((c) => c.active).reduce((s, c) => s + c.members, 0)} personas`} />
        <Metric label="Jornales este mes" value={number(jornales)} sub={`${monthRows.length} trabajos`} />
        <Metric label="Costo este mes" value={money(monthRows.reduce((s, r) => s + r.total, 0))} />
        <Metric icon={<HandCoins />} label="Pendiente de pago" value={money(pending)} tone={pending ? 'warning' : undefined} sub={`${rows.filter((r) => r.balance > 0).length} trabajos`} />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        {db.crews.map((c) => {
          const cr = rows.filter((r) => r.crewId === c.id)
          const bal = cr.reduce((s, r) => s + r.balance, 0)
          return (
            <Card key={c.id} padded className={cn(!c.active && 'opacity-60')}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[15px] font-semibold text-ink">{c.name}</div>
                  <div className="text-[12.5px] text-muted mt-0.5">{c.specialty}</div>
                </div>
                <Button variant="ghost" size="icon-sm" aria-label="Editar cuadrilla" onClick={() => setForm({ k: 'crew', id: c.id })}><Pencil className="size-3.5" /></Button>
              </div>
              <div className="mt-3 text-[13px] text-ink-2 flex flex-col gap-1">
                <span>Encargado: <b className="font-medium">{c.leader}</b></span>
                <span className="text-muted flex items-center gap-1.5"><Phone className="size-3.5" />{c.phone}</span>
              </div>
              <div className="grid grid-cols-3 gap-2 mt-4 text-[12px] text-muted">
                <div><div>Integrantes</div><div className="text-[14px] font-semibold text-ink">{c.members}</div></div>
                <div><div>Jornal</div><div className="text-[14px] font-semibold text-ink tabular">{money(c.dailyRate)}</div></div>
                <div><div>A pagar</div><div className={cn('text-[14px] font-semibold tabular', bal ? 'text-warning' : 'text-ink')}>{money(bal)}</div></div>
              </div>
              <div className="flex gap-2 mt-4">
                <Button size="sm" className="flex-1 justify-center" icon={<Plus className="size-3.5" />} onClick={() => setForm({ k: 'job', crewId: c.id })}>Trabajo</Button>
                <Button size="sm" className="flex-1 justify-center" onClick={() => { setCrew(c.id); setTab('pendientes') }}>Ver pendientes</Button>
              </div>
            </Card>
          )
        })}
      </div>
      <Card className="overflow-hidden">
        <Toolbar>
          <Tabs value={tab} onChange={setTab} items={[{ value: 'todos', label: 'Todos', count: rows.length }, { value: 'pendientes', label: 'Pendientes de pago', count: rows.filter((r) => r.balance > 0).length }, { value: 'pagados', label: 'Pagados', count: rows.filter((r) => r.balance === 0).length }]} />
          <FilterSelect label="Cuadrilla" value={crew} onChange={setCrew} options={db.crews.map((c) => ({ value: c.id, label: c.name }))} />
          <SearchInput value={q} onChange={setQ} placeholder="Buscar tarea o lote…" className="w-full sm:w-56 sm:ml-auto" />
        </Toolbar>
        <DataTable key={`${tab}${crew}${q}`} rows={filtered} columns={cols} pageSize={15} defaultSort={{ key: 'date', dir: 'desc' }} onRowClick={(r) => setForm({ k: 'job', id: r.id })} />
      </Card>
      {form?.k === 'crew' && <CrewForm id={form.id} onClose={() => setForm(null)} />}
      {form?.k === 'job' && <CrewJobForm id={form.id} crewId={form.crewId} onClose={() => setForm(null)} />}
    </div>
  )
}

function JobMenu({ r, onEdit, onPay, onDelete }: { r: Row; onEdit: () => void; onPay: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false)
  const run = (f: () => void) => () => { setOpen(false); f() }
  return (
    <div onClick={(e) => e.stopPropagation()}>
      <Popover open={open} onClose={() => setOpen(false)} anchor={<Button variant="ghost" size="icon-sm" aria-label="Acciones" onClick={() => setOpen(!open)}><MoreHorizontal className="size-4" /></Button>}>
        {r.balance > 0 && <MenuItem icon={<HandCoins />} onClick={run(onPay)}>Pagar {money(r.balance)}</MenuItem>}
        <MenuItem icon={<Pencil />} onClick={run(onEdit)}>Editar</MenuItem>
        <MenuItem danger icon={<Trash2 />} onClick={run(onDelete)}>Eliminar</MenuItem>
      </Popover>
    </div>
  )
}
