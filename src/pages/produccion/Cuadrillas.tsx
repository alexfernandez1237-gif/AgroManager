import { useMemo, useState } from 'react'
import { CheckCircle2, Hammer, HandCoins, MoreHorizontal, Pencil, Phone, Plus, Trash2, UserCog, Users } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUndoableRemove } from '@/lib/useUndo'
import { useUI } from '@/components/layout/ui-state'
import { crewJobBalance, crewJobTotal, inRange, periodRange } from '@/data/selectors'
import type { CrewJob } from '@/data/types'
import { Badge, Button, Card, DataTable, EmptyState, FilterSelect, IconBox, MenuItem, PageHeader, Popover, SearchInput, Sparkline, StackBar, StatStrip, Tabs, Timeline, Tip, Toolbar, useConfirm, useToast, type Column, type TimelineItem } from '@/components/ui'
import { BarsChart, SERIES } from '@/components/charts'
import { useListView, type ListView } from '../Ventas'
import { Kanban } from '@/components/Kanban'
import { MediaAvatar } from '@/components/media'
import { CrewForm, CrewJobForm } from '@/components/forms/production'
import { date, dayLabel, money, moneyShort, monthLabel, number } from '@/lib/format'
import { cn, matches } from '@/lib/utils'

type Row = CrewJob & { total: number; balance: number; crew: string; lot: string }

export function Cuadrillas() {
  const { db, idx, today } = useStore()
  const { open } = useUI()
  const confirm = useConfirm()
  const undoRemove = useUndoableRemove()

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
      if (await confirm({ title: 'Eliminar trabajo', description: <>Se eliminará el trabajo y sus pagos vinculados ({money(r.total - r.balance)}).</>, danger: true, confirmLabel: 'Eliminar' })) { undoRemove('crewJobs', r.id, 'Trabajo eliminado') }
    }} /> },
  ]

  const [view, setView] = useListView<ListView>('agromanager:cuadrillas-view')
  const [limit, setLimit] = useState(20)
  const toastInfo = useToast()
  const undoRemoveInfo = () => toastInfo({ tone: 'info', title: 'Para volver a pendiente, eliminá el pago desde Finanzas', description: 'Así el saldo de caja queda correcto.' })
  const pendingJobs = rows.filter((r) => r.balance > 0).sort((a, b) => a.date.localeCompare(b.date))
  const byTask = new Map<string, number>()
  for (const r of rows.filter((x) => inRange(x.date, periodRange('12m', today).current))) byTask.set(r.task.split(' en ')[0], (byTask.get(r.task.split(' en ')[0]) ?? 0) + r.total)
  const monthly = monthlySeries12(rows, today)
  const sortedFiltered = [...filtered].sort((a, b) => b.date.localeCompare(a.date))
  const timeline: TimelineItem[] = sortedFiltered.slice(0, limit).map((r) => ({
    id: r.id, date: r.date, icon: <Hammer />, tone: r.balance > 0 ? 'warning' : 'positive',
    title: <><b className="font-medium">{r.crew}</b> · {r.task}</>,
    sub: `${r.lot} · ${r.workers} personas × ${number(r.days)} días · ${money(r.rate)} por jornal`,
    badge: r.balance > 0 ? <Badge tone="warning">A pagar</Badge> : <Badge tone="positive">Pagado</Badge>,
    amount: <span className="text-ink">{money(r.total)}</span>,
    onClick: () => setForm({ k: 'job', id: r.id }),
  }))

  return (
    <div>
      <PageHeader
        eyebrow={<><UserCog className="size-3.5" /> Producción</>}
        title="Cuadrillas y trabajos"
        description="Trabajos realizados, jornales y pagos. Los trabajos imputados a un lote suman a sus costos de producción."
        actions={<><Button icon={<UserCog className="size-4" />} onClick={() => setForm({ k: 'crew' })}>Nueva cuadrilla</Button><Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setForm({ k: 'job' })}>Registrar trabajo</Button></>}
      />
      <Card padded className="mb-5">
        <StatStrip items={[
          { label: 'Cuadrillas activas', value: db.crews.filter((c) => c.active).length, sub: `${db.crews.filter((c) => c.active).reduce((s, c) => s + c.members, 0)} personas en total` },
          { label: 'Jornales este mes', value: number(jornales), sub: `${monthRows.length} trabajos registrados` },
          { label: 'Costo este mes', value: money(monthRows.reduce((s, r) => s + r.total, 0)), sub: 'Jornales devengados' },
          { label: 'Pendiente de pago', value: money(pending), tone: pending ? 'warning' : undefined, sub: `${pendingJobs.length} trabajos sin pagar` },
        ]} />
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6 stagger">
        {db.crews.map((c) => {
          const cr = rows.filter((r) => r.crewId === c.id)
          const bal = cr.reduce((s, r) => s + r.balance, 0)
          const last = cr.reduce((m, r) => (r.date > m ? r.date : m), '')
          return (
            <Card key={c.id} padded className={cn('flex flex-col', !c.active && 'opacity-60')}>
              <div className="flex items-start gap-3">
                <MediaAvatar kind="crew" refId={c.id} name={c.name.replace('Cuadrilla ', '')} className="size-10 rounded-xl" />
                <div className="min-w-0 flex-1">
                  <div className="text-[15px] font-semibold text-ink truncate">{c.name}</div>
                  <div className="text-[12.5px] text-muted truncate">{c.specialty || 'Sin especialidad'}</div>
                </div>
                <Button variant="ghost" size="icon-sm" aria-label="Editar cuadrilla" onClick={() => setForm({ k: 'crew', id: c.id })}><Pencil className="size-3.5" /></Button>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-3">
                {c.laborType
                  ? <Badge tone={c.laborType === 'Personal propio' ? 'brand' : c.laborType === 'Cuadrilla externa' ? 'info' : 'neutral'}>{c.laborType}</Badge>
                  : <Tip content="No hay registro de cómo trabaja este grupo con la empresa. Podés indicarlo editando la cuadrilla."><span><Badge tone="neutral" className="text-muted">Tipo de personal sin especificar</Badge></span></Tip>}
                {!c.active && <Badge>Inactiva</Badge>}
              </div>
              <div className="mt-3 flex items-center gap-2 text-[12.5px] text-ink-2">
                <Users className="size-3.5 text-faint" />{c.members} personas · encargado <b className="font-medium">{c.leader}</b>
              </div>
              {c.phone && <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`} className="mt-1 text-[12.5px] text-muted hover:text-ink flex items-center gap-2"><Phone className="size-3.5 text-faint" />{c.phone}</a>}
              <div className="grid grid-cols-3 gap-2 mt-4 text-[11.5px]">
                <div><div className="text-muted">Jornal</div><div className="text-[14px] font-semibold text-ink tabular">{money(c.dailyRate)}</div></div>
                <div><div className="text-muted">Trabajos</div><div className="text-[14px] font-semibold text-ink tabular">{cr.length}</div></div>
                <div><div className="text-muted">A pagar</div><div className={cn('text-[14px] font-semibold tabular', bal ? 'text-warning' : 'text-ink')}>{moneyShort(bal)}</div></div>
              </div>
              <div className="mt-3"><Sparkline data={monthlySeries12(cr, today).map((m) => m.v)} color="#6250d6" height={28} width={240} /></div>
              <div className="text-[11px] text-faint mt-1">Costo mensual · últimos 12 meses{last && ` · último trabajo ${date(last)}`}</div>
              <div className="flex gap-2 mt-4 pt-3 border-t border-line/70">
                <Button size="sm" className="flex-1 justify-center" icon={<Plus className="size-3.5" />} onClick={() => setForm({ k: 'job', crewId: c.id })}>Trabajo</Button>
                <Button size="sm" className="flex-1 justify-center" disabled={!bal} onClick={() => { setCrew(c.id); setTab('pendientes') }}>Ver pendientes</Button>
              </div>
            </Card>
          )
        })}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-5 mb-7">
        <Card className="xl:col-span-3">
          <div className="px-5 pt-5 pb-3 flex items-center justify-between">
            <div>
              <h3 className="text-[15px] font-semibold text-ink">Jornales pendientes de pago</h3>
              <p className="text-[12.5px] text-muted mt-0.5">{pendingJobs.length ? `${pendingJobs.length} trabajos · ${money(pending)}` : 'Todo pagado'}</p>
            </div>
          </div>
          <div className="px-3 pb-3 flex flex-col gap-1 max-h-[300px] overflow-y-auto scrollbar-thin">
            {pendingJobs.map((r) => (
              <div key={r.id} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-ink/[0.03]">
                <IconBox tone="warning" size="sm"><Hammer /></IconBox>
                <button className="flex-1 min-w-0 text-left cursor-pointer" onClick={() => setForm({ k: 'job', id: r.id })}>
                  <div className="text-[13px] text-ink truncate"><b className="font-medium">{r.crew}</b> · {r.task}</div>
                  <div className="text-[12px] text-muted truncate">{date(r.date)} · {r.lot} · {r.workers} × {number(r.days)} días</div>
                </button>
                <span className="text-[13px] font-semibold tabular whitespace-nowrap">{money(r.balance)}</span>
                <Button size="sm" variant="primary" icon={<HandCoins className="size-3.5" />} onClick={() => open({ kind: 'payment', mode: 'pago', crewJobId: r.id })}>Pagar</Button>
              </div>
            ))}
            {!pendingJobs.length && <div className="py-10"><EmptyState art="done" icon={<CheckCircle2 />} title="No hay jornales pendientes" description="Todos los trabajos registrados están pagados." /></div>}
          </div>
        </Card>
        <Card padded className="xl:col-span-2">
          <h3 className="text-[15px] font-semibold text-ink">Costo de mano de obra</h3>
          <p className="text-[12.5px] text-muted mb-3">Por mes, últimos 12 meses</p>
          <BarsChart data={monthly} xKey="key" xFormat={(v) => monthLabel(v)} series={[{ key: 'v', label: 'Jornales', color: '#6250d6' }]} height={150} />
          <div className="mt-4"><StackBar format={moneyShort} columns={1} height={8} segments={[...byTask.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([label, value], i) => ({ label, value, color: SERIES[i] }))} /></div>
        </Card>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
        <div>
          <h2 className="text-[17px] font-semibold text-ink tracking-[-0.01em]">Historial de trabajos</h2>
          <p className="text-[12.5px] text-muted mt-0.5">{filtered.length} trabajos · {money(filtered.reduce((s, r) => s + r.total, 0))}</p>
        </div>
        <Tabs value={view} onChange={setView} items={[{ value: 'lista', label: 'Línea de tiempo' }, { value: 'tablero', label: 'Tablero' }, { value: 'tabla', label: 'Tabla' }]} />
      </div>
      <Card className="overflow-hidden">
        <Toolbar>
          <Tabs value={tab} onChange={(v) => { setTab(v); setLimit(20) }} items={[{ value: 'todos', label: 'Todos', count: rows.length }, { value: 'pendientes', label: 'Pendientes de pago', count: rows.filter((r) => r.balance > 0).length }, { value: 'pagados', label: 'Pagados', count: rows.filter((r) => r.balance === 0).length }]} />
          <FilterSelect label="Cuadrilla" value={crew} onChange={setCrew} options={db.crews.map((c) => ({ value: c.id, label: c.name }))} />
          <SearchInput value={q} onChange={setQ} placeholder="Buscar tarea o lote…" className="w-full sm:w-56 sm:ml-auto" />
        </Toolbar>
        {view === 'tablero' ? (
          <Kanban
            items={filtered}
            columnOf={(r) => (r.balance > 0 ? 'pend' : 'pag')}
            columns={[
              { id: 'pend', title: 'Pendientes de pago', hint: 'Arrastrá a “Pagados” para registrar el pago', tone: 'warning', footer: <>Total <b className="tabular text-ink">{money(filtered.reduce((s, r) => s + r.balance, 0))}</b></> },
              { id: 'pag', title: 'Pagados', hint: 'Jornales liquidados', tone: 'positive' },
            ]}
            onMove={(r, col) => {
              if (col === 'pag' && r.balance > 0) open({ kind: 'payment', mode: 'pago', crewJobId: r.id })
              else if (col === 'pend') undoRemoveInfo()
            }}
            renderCard={(r) => (
              <button onClick={() => setForm({ k: 'job', id: r.id })} className="w-full text-left px-3 py-2.5 cursor-pointer">
                <div className="flex items-center justify-between gap-2"><span className="text-[13px] font-medium text-ink truncate">{r.crew}</span><span className="text-[11.5px] text-faint">{date(r.date)}</span></div>
                <div className="text-[12px] text-muted truncate">{r.task} · {r.lot}</div>
                <div className="flex items-center justify-between mt-2"><span className="text-[11.5px] text-faint">{r.workers} × {number(r.days)} días</span><span className="text-[13px] font-semibold tabular">{money(r.balance > 0 ? r.balance : r.total)}</span></div>
              </button>
            )}
          />
        ) : view === 'tabla' ? (
          <DataTable key={`${tab}${crew}${q}`} rows={filtered} columns={cols} pageSize={15} defaultSort={{ key: 'date', dir: 'desc' }} onRowClick={(r) => setForm({ k: 'job', id: r.id })} />
        ) : filtered.length === 0 ? (
          <div className="py-14"><EmptyState art="empty" icon={<Hammer />} title="Sin trabajos" description="No hay trabajos con estos filtros." action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setForm({ k: 'job' })}>Registrar trabajo</Button>} /></div>
        ) : (
          <div className="px-3 sm:px-5 py-4">
            <Timeline items={timeline} dayLabel={dayLabel(today)} />
            {filtered.length > limit && <div className="flex justify-center pt-2"><Button onClick={() => setLimit((n) => n + 30)}>Mostrar más ({filtered.length - limit} restantes)</Button></div>}
          </div>
        )}
      </Card>
      {form?.k === 'crew' && <CrewForm id={form.id} onClose={() => setForm(null)} />}
      {form?.k === 'job' && <CrewJobForm id={form.id} crewId={form.crewId} onClose={() => setForm(null)} />}
    </div>
  )
}

function monthlySeries12(rows: { date: string; total: number }[], today: string) {
  const t = new Date(today + 'T00:00:00')
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(t.getFullYear(), t.getMonth() - 11 + i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    return { key, v: rows.filter((r) => r.date.startsWith(key)).reduce((s, r) => s + r.total, 0) }
  })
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
