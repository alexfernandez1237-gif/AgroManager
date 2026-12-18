import { useMemo, useState } from 'react'
import { CheckCircle2, FileText, Hammer, IdCard, Pencil, Phone, Plus, Trash2, UserCog, Users, Wallet } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { crewJobBalance, crewJobTotal, inRange, mvARS, periodRange, settlementBalance, settlementGross, settlementSalaryPart, workerName } from '@/data/selectors'
import type { CrewJob } from '@/data/types'
import { Badge, Button, Card, EmptyState, FilterSelect, IconBox, PageHeader, SearchInput, Sparkline, StackBar, StatStrip, Tabs, Timeline, Tip, Toolbar, useConfirm, type TimelineItem } from '@/components/ui'
import { BarsChart, SERIES } from '@/components/charts'
import { MediaAvatar } from '@/components/media'
import { CrewForm } from '@/components/forms/production'
import { AdvanceForm, CrewJobForm, EmployeeForm, SettlementDoc, SettlementForm, jobDetail } from '@/components/forms/labor'
import { monthName, owedTo, pendingSalaryMonths, settlementsOf } from '@/lib/labor'
import { date, dayLabel, diffDays, money, moneyShort, monthLabel, number, plural } from '@/lib/format'
import { cn, matches } from '@/lib/utils'
import { useUndoableRemove } from '@/lib/useUndo'

type Row = CrewJob & { total: number; balance: number; who: string; whoKey: string; lot: string }
type Form = { k: 'crew' | 'job' | 'employee' | 'advance' | 'settle'; id?: string; crewId?: string; employeeId?: string; target?: string }

export function Cuadrillas() {
  const { db, idx, today } = useStore()
  const { open } = useUI()
  const confirm = useConfirm()
  const undoRemove = useUndoableRemove()

  const [form, setForm] = useState<Form | null>(null)
  const [doc, setDoc] = useState<string | null>(null)
  const [section, setSection] = useState<'cuadrillas' | 'empleados' | 'liquidaciones'>('cuadrillas')
  const [tab, setTab] = useState<'todos' | 'pendientes' | 'pagados'>('todos')
  const [who, setWho] = useState('')
  const [q, setQ] = useState('')
  const [limit, setLimit] = useState(20)
  const month = periodRange('month', today).current

  const rows = useMemo<Row[]>(() => db.crewJobs.map((j) => {
    const lot = j.lotId ? idx.byId.lot.get(j.lotId) : undefined
    return { ...j, total: crewJobTotal(j), balance: crewJobBalance(j, idx), who: workerName(j, idx), whoKey: j.employeeId ? `employee:${j.employeeId}` : `crew:${j.crewId}`, lot: lot ? `${idx.byId.field.get(lot.fieldId)?.name} · ${lot.name}` : 'Galpón / general' }
  }), [db.crewJobs, idx])
  const filtered = rows.filter((r) => (tab === 'todos' || (tab === 'pendientes' && r.balance > 0) || (tab === 'pagados' && r.balance === 0)) && (!who || r.whoKey === who) && matches(q, r.task, r.who, r.lot))
  const pendingJobs = rows.filter((r) => r.balance > 0).sort((a, b) => a.date.localeCompare(b.date))
  const unpaidSett = db.settlements.filter((s) => settlementBalance(s, idx) > 0).sort((a, b) => a.date.localeCompare(b.date))
  const pending = pendingJobs.reduce((s, r) => s + r.balance, 0) + unpaidSett.reduce((s, x) => s + settlementBalance(x, idx), 0)
  const advances = db.movements.filter((m) => m.link?.kind === 'advance' && !idx.advanceApplied.has(m.id))
  const advTotal = Math.round(advances.reduce((s, m) => s + mvARS(m), 0))
  // Costo devengado: trabajos + sueldos liquidados (sin lo que ya viene de trabajos).
  const costRows = useMemo(() => [...rows.map((r) => ({ date: r.date, total: r.total, task: r.task })), ...db.settlements.map((s) => ({ date: s.date, total: settlementSalaryPart(s), task: 'Sueldos' }))], [rows, db.settlements])
  const monthCost = costRows.filter((r) => inRange(r.date, month)).reduce((s, r) => s + r.total, 0)
  const monthRows = rows.filter((r) => inRange(r.date, month))
  const jornales = monthRows.filter((r) => !r.basis || r.basis === 'jornal').reduce((s, r) => s + r.workers * r.days, 0)
  const byTask = new Map<string, number>()
  for (const r of costRows.filter((x) => inRange(x.date, periodRange('12m', today).current))) { const k = r.task.split(' en ')[0]; byTask.set(k, (byTask.get(k) ?? 0) + r.total) }
  const activeEmp = db.employees.filter((e) => e.active)
  const activeCrews = db.crews.filter((c) => c.active)

  const sortedFiltered = [...filtered].sort((a, b) => b.date.localeCompare(a.date))
  const timeline: TimelineItem[] = sortedFiltered.slice(0, limit).map((r) => ({
    id: r.id, date: r.date, icon: <Hammer />, tone: r.balance > 0 ? 'warning' : 'positive',
    title: <><b className="font-medium">{r.who}</b> · {r.task}</>,
    sub: `${r.lot} · ${jobDetail(r)}`,
    badge: r.balance > 0 ? <Badge tone="warning">A pagar</Badge> : idx.jobSettled.has(r.id) ? <Badge tone="info">Liquidado</Badge> : <Badge tone="positive">Pagado</Badge>,
    amount: <span className="text-ink">{money(r.total)}</span>,
    onClick: () => setForm({ k: 'job', id: r.id }),
  }))

  const delAdvance = async (id: string) => {
    const m = db.movements.find((x) => x.id === id)
    if (!m) return
    if (await confirm({ title: 'Eliminar anticipo', description: <>Se elimina el anticipo de {money(mvARS(m))} del {date(m.date)} y su salida de caja.</>, danger: true, confirmLabel: 'Eliminar' })) {
      undoRemove('movements', id, 'Anticipo eliminado')
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow={<><UserCog className="size-3.5" /> Producción</>}
        title="Mano de obra"
        description="Cuadrillas y empleados: trabajos por jornal o a destajo, anticipos y liquidaciones. Lo trabajado en un lote suma a su costo."
        actions={db.crews.length || db.employees.length ? <>
          <Button icon={<Wallet className="size-4" />} onClick={() => setForm({ k: 'advance' })}>Anticipo</Button>
          <Button icon={<FileText className="size-4" />} onClick={() => setForm({ k: 'settle' })}>Liquidar</Button>
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setForm({ k: 'job' })}>Registrar trabajo</Button>
        </> : undefined}
      />
      <Card padded className="mb-5">
        <StatStrip items={[
          { label: 'Personal activo', value: activeCrews.reduce((s, c) => s + c.members, 0) + activeEmp.length, sub: `${plural(activeCrews.length, 'cuadrilla', 'cuadrillas')} · ${plural(activeEmp.length, 'empleado', 'empleados')}` },
          { label: 'Costo este mes', value: money(monthCost), sub: `${number(jornales)} jornales · ${plural(monthRows.length, 'trabajo', 'trabajos')}` },
          { label: 'A pagar', value: money(pending), tone: pending ? 'warning' : undefined, sub: `${plural(pendingJobs.length, 'trabajo', 'trabajos')} · ${plural(unpaidSett.length, 'liquidación', 'liquidaciones')}` },
          { label: 'Anticipos sin descontar', value: money(advTotal), sub: advances.length ? plural(advances.length, 'anticipo', 'anticipos') : 'Ninguno' },
        ]} />
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <Tabs value={section} onChange={setSection} items={[
          { value: 'cuadrillas', label: 'Cuadrillas', count: db.crews.length },
          { value: 'empleados', label: 'Empleados', count: db.employees.length },
          { value: 'liquidaciones', label: 'Liquidaciones', count: db.settlements.length },
        ]} />
        {section === 'cuadrillas' && <Button size="sm" icon={<UserCog className="size-3.5" />} onClick={() => setForm({ k: 'crew' })}>Nueva cuadrilla</Button>}
        {section === 'empleados' && <Button size="sm" icon={<IdCard className="size-3.5" />} onClick={() => setForm({ k: 'employee' })}>Nuevo empleado</Button>}
      </div>

      {section === 'cuadrillas' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6 stagger">
          {db.crews.map((c) => {
            const cr = rows.filter((r) => r.whoKey === `crew:${c.id}`)
            const owed = owedTo(db, idx, { kind: 'crew', id: c.id })
            const last = cr.reduce((m, r) => (r.date > m ? r.date : m), '')
            const piece = c.basis && c.basis !== 'jornal'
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
                  {piece && <Badge tone="brand">A destajo</Badge>}
                  {!c.active && <Badge>Inactiva</Badge>}
                </div>
                <div className="mt-3 flex items-center gap-2 text-[12.5px] text-ink-2">
                  <Users className="size-3.5 text-faint shrink-0" /><span>{c.members} personas · encargado <b className="font-medium">{c.leader}</b></span>
                </div>
                {c.phone && <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`} className="mt-1 text-[12.5px] text-muted hover:text-ink flex items-center gap-2"><Phone className="size-3.5 text-faint" />{c.phone}</a>}
                <div className="grid grid-cols-3 gap-2 mt-4 text-[11.5px]">
                  <div><div className="text-muted">{piece ? `Por ${c.basis === 'bigbag' ? 'big bag' : c.basis === 'bolsa' ? 'bolsa' : c.basis}` : 'Jornal'}</div><div className="text-[14px] font-semibold text-ink tabular">{money(piece ? c.unitRate ?? 0 : c.dailyRate)}</div></div>
                  <div><div className="text-muted">Trabajos</div><div className="text-[14px] font-semibold text-ink tabular">{cr.length}</div></div>
                  <div><div className="text-muted">A pagar</div><div className={cn('text-[14px] font-semibold tabular', owed.net > 0 ? 'text-warning' : 'text-ink')}>{money(Math.max(0, owed.net))}</div></div>
                </div>
                {owed.advances > 0 && <div className="mt-2 text-[11.5px] text-muted">{money(owed.advances)} de anticipos a descontar</div>}
                <div className="mt-3"><Sparkline data={monthlySeries12(cr, today).map((m) => m.v)} color="var(--color-s1)" height={28} width={240} /></div>
                <div className="text-[11px] text-faint mt-1">Costo mensual · últimos 12 meses{last && ` · último trabajo ${date(last)}`}</div>
                <div className="flex-1 min-h-4" />
                <div className="grid grid-cols-3 gap-2 pt-3 border-t border-line/70">
                  <Button size="sm" className="justify-center" icon={<Plus className="size-3.5" />} onClick={() => setForm({ k: 'job', crewId: c.id })}>Trabajo</Button>
                  <Button size="sm" className="justify-center" onClick={() => setForm({ k: 'advance', target: `crew:${c.id}` })}>Anticipo</Button>
                  {(() => {
                    const sett = owed.jobs <= 0 ? unpaidSett.find((x) => x.crewId === c.id) : undefined
                    return sett
                      ? <Button size="sm" variant="primary" className="justify-center" icon={<Wallet className="size-3.5" />} onClick={() => open({ kind: 'payment', mode: 'pago', settlementId: sett.id })}>Pagar</Button>
                      : <Button size="sm" className="justify-center" disabled={owed.jobs <= 0} onClick={() => setForm({ k: 'settle', target: `crew:${c.id}` })}>Liquidar</Button>
                  })()}
                </div>
              </Card>
            )
          })}
          {db.crews.length === 0 && <Card padded className="md:col-span-3"><EmptyState art="empty" icon={<Users />} title="Sin cuadrillas" description="Cargá las cuadrillas de cosecha, carpida o galpón." action={<Button variant="primary" onClick={() => setForm({ k: 'crew' })}>Nueva cuadrilla</Button>} /></Card>}
        </div>
      )}

      {section === 'empleados' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6 stagger">
          {db.employees.map((e) => {
            const owed = owedTo(db, idx, { kind: 'employee', id: e.id })
            const missing = pendingSalaryMonths(db, e, today)
            const lastS = settlementsOf(db, { kind: 'employee', id: e.id })[0]
            const years = e.startDate ? Math.floor(diffDays(today, e.startDate) / 365) : 0
            return (
              <Card key={e.id} padded className={cn('flex flex-col', !e.active && 'opacity-60')}>
                <div className="flex items-start gap-3">
                  <MediaAvatar kind="employee" refId={e.id} name={e.name} className="size-10 rounded-xl" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-semibold text-ink truncate">{e.name}</div>
                    <div className="text-[12.5px] text-muted truncate">{e.position || 'Sin puesto'}{e.startDate && ` · ${years >= 1 ? `${years} año${years > 1 ? 's' : ''}` : `desde ${date(e.startDate)}`}`}</div>
                  </div>
                  <Button variant="ghost" size="icon-sm" aria-label="Editar empleado" onClick={() => setForm({ k: 'employee', id: e.id })}><Pencil className="size-3.5" /></Button>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-3">
                  <Badge tone={e.pay === 'mensual' ? 'brand' : 'info'}>{e.pay === 'mensual' ? 'Mensual' : 'Por jornal'}</Badge>
                  {missing.length > 0 && <Badge tone="warning">Sin liquidar: {missing.map((m) => monthName(m).split(' ')[0]).join(', ')}</Badge>}
                  {!e.active && <Badge>No trabaja más</Badge>}
                </div>
                {e.phone && <a href={`tel:${e.phone.replace(/[^\d+]/g, '')}`} className="mt-3 text-[12.5px] text-muted hover:text-ink flex items-center gap-2"><Phone className="size-3.5 text-faint" />{e.phone}</a>}
                <div className="grid grid-cols-3 gap-2 mt-4 text-[11.5px]">
                  <div><div className="text-muted">{e.pay === 'mensual' ? 'Sueldo' : 'Jornal'}</div><div className="text-[14px] font-semibold text-ink tabular">{moneyShort(e.salary)}</div></div>
                  <div><div className="text-muted">Última liq.</div><div className="text-[14px] font-semibold text-ink tabular">{lastS ? date(lastS.date).slice(0, 5) : '—'}</div></div>
                  <div><div className="text-muted">A pagar</div><div className={cn('text-[14px] font-semibold tabular', owed.net > 0 ? 'text-warning' : 'text-ink')}>{money(Math.max(0, owed.net))}</div></div>
                </div>
                {owed.advances > 0 && <div className="mt-2 text-[11.5px] text-muted">{money(owed.advances)} de anticipos a descontar</div>}
                <div className="flex-1 min-h-4" />
                <div className={cn('grid gap-2 pt-3 border-t border-line/70', e.pay === 'jornal' ? 'grid-cols-3' : 'grid-cols-2')}>
                  {e.pay === 'jornal' && <Button size="sm" className="justify-center" icon={<Plus className="size-3.5" />} onClick={() => setForm({ k: 'job', employeeId: e.id })}>Días</Button>}
                  <Button size="sm" className="justify-center" onClick={() => setForm({ k: 'advance', target: `employee:${e.id}` })}>Anticipo</Button>
                  <Button size="sm" variant={missing.length ? 'primary' : 'secondary'} className="justify-center" onClick={() => setForm({ k: 'settle', target: `employee:${e.id}` })}>Liquidar</Button>
                </div>
              </Card>
            )
          })}
          {db.employees.length === 0 && <Card padded className="md:col-span-3"><EmptyState art="empty" icon={<IdCard />} title="Sin empleados" description="Cargá el personal permanente (encargado, tractorista, regador) para liquidar sueldos y anticipos." action={<Button variant="primary" onClick={() => setForm({ k: 'employee' })}>Nuevo empleado</Button>} /></Card>}
        </div>
      )}

      {section === 'liquidaciones' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 mb-6">
          <Card className="xl:col-span-2 overflow-hidden">
            <div className="px-5 pt-5 pb-3"><h2 className="text-[15px] font-semibold text-ink">Liquidaciones</h2><p className="text-[12.5px] text-muted mt-0.5">Tocá una para ver el recibo, imprimirlo o mandarlo por WhatsApp.</p></div>
            {db.settlements.length === 0 ? <div className="pb-8"><EmptyState art="empty" icon={<FileText />} title="Todavía no liquidaste" description="Una liquidación junta los trabajos y el sueldo del período y descuenta los anticipos." action={<Button variant="primary" onClick={() => setForm({ k: 'settle' })}>Liquidar</Button>} /></div> : (
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead><tr className="text-[11.5px] text-muted border-y border-line/70 bg-subtle/50"><th className="text-left font-medium px-4 py-2">N°</th><th className="text-left font-medium px-4 py-2">Quién</th><th className="text-left font-medium px-4 py-2 hidden sm:table-cell">Período</th><th className="text-right font-medium px-4 py-2 hidden md:table-cell">Bruto</th><th className="text-right font-medium px-4 py-2">Neto</th><th className="text-left font-medium px-4 py-2">Estado</th></tr></thead>
                  <tbody>
                    {[...db.settlements].sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number)).slice(0, limit).map((s) => {
                      const bal = settlementBalance(s, idx)
                      return (
                        <tr key={s.id} className="border-b border-line/50 hover:bg-ink/[0.025] cursor-pointer" onClick={() => setDoc(s.id)}>
                          <td className="px-4 py-2 tabular whitespace-nowrap">{s.number}<div className="text-[11.5px] text-muted">{date(s.date)}</div></td>
                          <td className="px-4 py-2">{workerName(s, idx)}</td>
                          <td className="px-4 py-2 hidden sm:table-cell text-muted whitespace-nowrap">{date(s.from).slice(0, 5)} – {date(s.to)}</td>
                          <td className="px-4 py-2 text-right tabular hidden md:table-cell">{money(settlementGross(s))}</td>
                          <td className="px-4 py-2 text-right tabular font-medium">{money(idx.settlementNet.get(s.id) ?? 0)}</td>
                          <td className="px-4 py-2">{bal > 0 ? <Badge tone="warning">A pagar {moneyShort(bal)}</Badge> : <Badge tone="positive">Pagada</Badge>}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                {db.settlements.length > limit && <div className="flex justify-center py-3"><Button onClick={() => setLimit((n) => n + 30)}>Ver más ({db.settlements.length - limit})</Button></div>}
              </div>
            )}
          </Card>
          <Card padded>
            <h2 className="text-[15px] font-semibold text-ink">Anticipos sin descontar</h2>
            <p className="text-[12.5px] text-muted mb-3">Se descuentan al liquidar.</p>
            {advances.length === 0 ? <p className="text-[13px] text-muted py-6 text-center">No hay anticipos pendientes.</p> : (
              <div className="flex flex-col gap-1">
                {[...advances].sort((a, b) => b.date.localeCompare(a.date)).map((m) => {
                  const crew = idx.byId.crew.get(m.link!.id)
                  const emp = idx.byId.employee.get(m.link!.id)
                  return (
                    <div key={m.id} className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-ink/[0.03]">
                      <div className="flex-1 min-w-0"><div className="text-[13px] text-ink truncate">{crew?.name ?? emp?.name ?? '—'}</div><div className="text-[11.5px] text-muted">{date(m.date)} · {m.method}{m.notes && ` · ${m.notes}`}</div></div>
                      <span className="text-[13px] tabular font-medium">{money(mvARS(m))}</span>
                      <Button size="icon-sm" variant="ghost" aria-label="Eliminar anticipo" onClick={() => delAdvance(m.id)}><Trash2 className="size-3.5" /></Button>
                    </div>
                  )
                })}
              </div>
            )}
          </Card>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-5 mb-7">
        <Card className="xl:col-span-3">
          <div className="px-5 pt-5 pb-3">
            <h2 className="text-[15px] font-semibold text-ink">Pendiente de pago</h2>
            <p className="text-[12.5px] text-muted mt-0.5">{pending ? `${plural(pendingJobs.length + unpaidSett.length, 'pendiente', 'pendientes')} · ${money(pending)}` : 'Todo pagado'}</p>
          </div>
          <div className="px-3 pb-3 flex flex-col gap-1 max-h-[300px] overflow-y-auto scrollbar-thin">
            {unpaidSett.map((s) => (
              <div key={s.id} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-ink/[0.03]">
                <IconBox tone="info" size="sm"><FileText /></IconBox>
                <button className="flex-1 min-w-0 text-left cursor-pointer" onClick={() => setDoc(s.id)}>
                  <div className="text-[13px] text-ink truncate"><b className="font-medium">{workerName(s, idx)}</b> · Liquidación {s.number}</div>
                  <div className="text-[12px] text-muted truncate">{date(s.from)} al {date(s.to)}</div>
                </button>
                <span className="text-[13px] font-semibold tabular whitespace-nowrap">{money(settlementBalance(s, idx))}</span>
                <Button size="sm" variant="primary" icon={<Wallet className="size-3.5" />} onClick={() => open({ kind: 'payment', mode: 'pago', settlementId: s.id })}>Pagar</Button>
              </div>
            ))}
            {pendingJobs.map((r) => (
              <div key={r.id} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-ink/[0.03]">
                <IconBox tone="warning" size="sm"><Hammer /></IconBox>
                <button className="flex-1 min-w-0 text-left cursor-pointer" onClick={() => setForm({ k: 'job', id: r.id })}>
                  <div className="text-[13px] text-ink truncate"><b className="font-medium">{r.who}</b> · {r.task}</div>
                  <div className="text-[12px] text-muted truncate">{date(r.date)} · {r.lot} · {jobDetail(r)}</div>
                </button>
                <span className="text-[13px] font-semibold tabular whitespace-nowrap">{money(r.balance)}</span>
                <Button size="sm" variant="primary" icon={<Wallet className="size-3.5" />} onClick={() => open({ kind: 'payment', mode: 'pago', crewJobId: r.id })}>Pagar</Button>
              </div>
            ))}
            {!pending && <div className="py-10"><EmptyState art="done" icon={<CheckCircle2 />} title="No hay nada pendiente" description="Todos los trabajos y liquidaciones están pagados." /></div>}
          </div>
        </Card>
        <Card padded className="xl:col-span-2">
          <h2 className="text-[15px] font-semibold text-ink">Costo de mano de obra</h2>
          <p className="text-[12.5px] text-muted mb-3">Por mes, últimos 12 meses (trabajos y sueldos)</p>
          <BarsChart data={monthlySeries12(costRows, today)} xKey="key" xFormat={(v) => monthLabel(v)} series={[{ key: 'v', label: 'Mano de obra', color: 'var(--color-s1)' }]} height={150} />
          <div className="mt-4"><StackBar format={moneyShort} columns={1} height={8} segments={[...byTask.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([label, value], i) => ({ label, value, color: SERIES[i] }))} /></div>
        </Card>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
        <div>
          <h2 className="text-[17px] font-semibold text-ink tracking-[-0.01em]">Historial de trabajos</h2>
          <p className="text-[12.5px] text-muted mt-0.5">{filtered.length} trabajos · {money(filtered.reduce((s, r) => s + r.total, 0))}</p>
        </div>
      </div>
      <Card className="overflow-hidden">
        <Toolbar>
          <Tabs value={tab} onChange={(v) => { setTab(v); setLimit(20) }} items={[{ value: 'todos', label: 'Todos', count: rows.length }, { value: 'pendientes', label: 'Pendientes de pago', count: pendingJobs.length }, { value: 'pagados', label: 'Pagados', count: rows.filter((r) => r.balance === 0).length }]} />
          <FilterSelect label="Quién" value={who} onChange={setWho} options={[...db.crews.map((c) => ({ value: `crew:${c.id}`, label: c.name })), ...db.employees.map((e) => ({ value: `employee:${e.id}`, label: e.name }))]} />
          <SearchInput value={q} onChange={setQ} placeholder="Buscar tarea o lote…" className="w-full sm:w-56 sm:ml-auto" />
        </Toolbar>
        {filtered.length === 0 ? (
          <div className="py-14"><EmptyState art="empty" icon={<Hammer />} title="Sin trabajos" description="No hay trabajos con estos filtros." action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setForm({ k: 'job' })}>Registrar trabajo</Button>} /></div>
        ) : (
          <div className="px-3 sm:px-5 py-4">
            <Timeline items={timeline} dayLabel={dayLabel(today)} />
            {filtered.length > limit && <div className="flex justify-center pt-2"><Button onClick={() => setLimit((n) => n + 30)}>Mostrar más ({filtered.length - limit} restantes)</Button></div>}
          </div>
        )}
      </Card>
      {form?.k === 'crew' && <CrewForm id={form.id} onClose={() => setForm(null)} />}
      {form?.k === 'employee' && <EmployeeForm id={form.id} onClose={() => setForm(null)} />}
      {form?.k === 'job' && <CrewJobForm id={form.id} crewId={form.crewId} employeeId={form.employeeId} onClose={() => setForm(null)} />}
      {form?.k === 'advance' && <AdvanceForm target={form.target} onClose={() => setForm(null)} />}
      {form?.k === 'settle' && <SettlementForm target={form.target} onClose={() => setForm(null)} onSaved={(id) => setDoc(id)} />}
      {doc && <SettlementDoc id={doc} onClose={() => setDoc(null)} />}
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
