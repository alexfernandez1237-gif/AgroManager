import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarDays, ChevronLeft, ChevronRight, HandCoins, ScrollText, Wallet } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { type Due } from '@/data/selectors'
import { allDues } from '@/lib/dues'
import { chequeEvents, type ChequeEvent } from '@/lib/cheques'
import { Badge, Button, Card, EmptyState, PageHeader, StatStrip, Tabs } from '@/components/ui'
import { addDays, date, diffDays, money, moneyShort, parseDate, toISO, plural } from '@/lib/format'
import { cn } from '@/lib/utils'
import { ExportButtons } from '@/components/ExportButtons'
import { duesDoc } from '@/lib/exports'

const WEEK = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const kindStyle = {
  cobro: { dot: 'bg-positive', chip: 'bg-positive-soft text-positive', label: 'Cobro' },
  pago: { dot: 'bg-warning', chip: 'bg-warning-soft text-warning', label: 'Pago' },
  jornal: { dot: 'bg-transfer', chip: 'bg-transfer-soft text-transfer', label: 'Jornales' },
  liquidacion: { dot: 'bg-info', chip: 'bg-info-soft text-info', label: 'Liquidación' },
  arrendamiento: { dot: 'bg-ink', chip: 'bg-ink/[0.07] text-ink', label: 'Arrendamiento' },
  canon: { dot: 'bg-accent', chip: 'bg-accent-soft text-ink', label: 'Canon de riego' },
}
/** Los cheques van aparte: no son deudas (ya se cobraron o pagaron con el cheque), sino fechas a tener en cuenta. */
const chequeStyle = { dot: 'ring-[1.5px] ring-inset ring-brand-600', chip: 'bg-surface text-brand-700 ring-1 ring-inset ring-brand-300', label: 'Cheque' }
const chequeLabel = (e: ChequeEvent) => (e.type === 'depositar' ? 'Depositar' : e.type === 'plazo' ? 'Último día para depositar' : 'Se debita')

/** Agenda de vencimientos: qué hay que cobrar y pagar cada día. */
export function Agenda() {
  const { db, idx, today } = useStore()
  const { open } = useUI()
  const navigate = useNavigate()
  const [cursor, setCursor] = useState(() => today.slice(0, 7))
  const [selected, setSelected] = useState(today)
  const [allLate, setAllLate] = useState(false)
  const [filter, setFilter] = useState<'todo' | 'cobro' | 'pago'>('todo')
  const dues = useMemo(() => allDues(db, idx, today).filter((d) => filter === 'todo' || (filter === 'cobro' ? d.kind === 'cobro' : d.kind !== 'cobro')), [db, idx, today, filter])
  const cheques = useMemo(() => chequeEvents(db, today).filter((e) => filter === 'todo' || (filter === 'cobro' ? e.type !== 'debito' : e.type === 'debito')), [db, today, filter])
  const chequesByDay = useMemo(() => {
    const m = new Map<string, ChequeEvent[]>()
    for (const e of cheques) m.set(e.date, [...(m.get(e.date) ?? []), e])
    return m
  }, [cheques])
  const byDay = useMemo(() => {
    const m = new Map<string, Due[]>()
    for (const d of dues) m.set(d.dueDate, [...(m.get(d.dueDate) ?? []), d])
    return m
  }, [dues])

  const first = parseDate(cursor + '-01')
  const startOffset = (first.getDay() + 6) % 7
  const gridStart = addDays(toISO(first), -startOffset)
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i))
  const monthDues = dues.filter((d) => d.dueDate.startsWith(cursor))
  const inMonth = (k: Due['kind'] | 'out') => monthDues.filter((d) => (k === 'out' ? d.kind !== 'cobro' : d.kind === k)).reduce((s, d) => s + d.balance, 0)
  const overdue = dues.filter((d) => d.overdue)
  // Cobros y pagos vencidos por separado: sumarlos en un solo monto no dice nada.
  const overIn = overdue.filter((d) => d.kind === 'cobro').reduce((s, d) => s + d.balance, 0)
  const overOut = overdue.filter((d) => d.kind !== 'cobro').reduce((s, d) => s + d.balance, 0)
  const overdueSub = !overdue.length ? 'Nada vencido' : [overIn > 0 && `${moneyShort(overIn)} a cobrar`, overOut > 0 && `${moneyShort(overOut)} a pagar`].filter(Boolean).join(' · ')
  const next7 = dues.filter((d) => !d.overdue && d.dueDate >= today && diffDays(d.dueDate, today) <= 7)
  const shift = (n: number) => { const d = new Date(first.getFullYear(), first.getMonth() + n, 1); setCursor(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`) }
  const dayItems = byDay.get(selected) ?? []
  const dayCheques = chequesByDay.get(selected) ?? []
  const monthName = first.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' })

  const act = (d: Due) => d.to ? navigate(d.to) : open(d.kind === 'jornal' ? { kind: 'payment', mode: 'pago', crewJobId: d.refId } : d.kind === 'liquidacion' ? { kind: 'payment', mode: 'pago', settlementId: d.refId } : { kind: 'payment', mode: d.kind === 'cobro' ? 'cobro' : 'pago', linkId: d.refId })

  return (
    <div>
      <PageHeader
        eyebrow={<><CalendarDays className="size-3.5" /> Gestión</>}
        title="Agenda de vencimientos"
        description="Qué tenés que cobrar y pagar cada día. Tocá un día para ver el detalle y registrar el cobro o el pago."
        actions={<><Tabs value={filter} onChange={setFilter} items={[{ value: 'todo', label: 'Todo' }, { value: 'cobro', label: 'Cobros' }, { value: 'pago', label: 'Pagos' }]} /><ExportButtons size="md" build={() => duesDoc(today, dues, filter === 'cobro' ? 'Vencimientos a cobrar' : filter === 'pago' ? 'Vencimientos a pagar' : 'Vencimientos')} /></>}
      />
      <Card padded className="mb-5">
        <StatStrip items={[
          { label: `A cobrar en ${monthName.split(' ')[0]}`, value: money(inMonth('cobro')), tone: 'positive', sub: `${plural(monthDues.filter((d) => d.kind === 'cobro').length, 'vencimiento', 'vencimientos')}` },
          { label: `A pagar en ${monthName.split(' ')[0]}`, value: money(inMonth('out')), sub: `${plural(monthDues.filter((d) => d.kind !== 'cobro').length, 'vencimiento', 'vencimientos')}` },
          { label: 'Próximos 7 días', value: next7.length, sub: next7.length ? [['cobrar', next7.filter((d) => d.kind === 'cobro')], ['pagar', next7.filter((d) => d.kind !== 'cobro')]].filter(([, xs]) => (xs as Due[]).length).map(([w, xs]) => `${moneyShort((xs as Due[]).reduce((s, d) => s + d.balance, 0))} a ${w}`).join(' · ') : 'Sin vencimientos' },
          { label: 'Vencidos', value: overdue.length, tone: overdue.length ? 'negative' : undefined, sub: overdueSub },
        ]} />
      </Card>

      {overdue.length > 0 && (
        <Card className="mb-5">
          <div className="px-5 pt-5 pb-3 border-b border-line/70">
            <h2 className="text-[16px] font-semibold text-ink">Vencidos</h2>
            <p className="text-[12.5px] text-muted">Lo que ya se tendría que haber cobrado o pagado, del más viejo al más nuevo.</p>
          </div>
          <div className="p-3 grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-2">
            {/* En el celular se ven 2 para no empujar el calendario muy abajo. */}
            {(allLate ? overdue : overdue.slice(0, 4)).map((d, i) => <div key={d.id} className={cn(!allLate && i >= 2 && 'max-md:hidden')}><DueCard d={d} late today={today} onAct={act} onView={(x) => open({ kind: x.kind === 'cobro' ? 'view-sale' : 'view-purchase', id: x.refId })} /></div>)}
          </div>
          {overdue.length > 2 && <div className={cn('px-5 pb-4', overdue.length <= 4 && 'md:hidden')}><Button size="sm" variant="ghost" onClick={() => setAllLate(!allLate)}>{allLate ? 'Ver menos' : `Ver los ${overdue.length} vencidos`}</Button></div>}
        </Card>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_360px] gap-5">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-line/70">
            <h2 className="text-[16px] font-semibold text-ink first-letter:uppercase">{monthName}</h2>
            <div className="flex items-center gap-1">
              <Button size="sm" variant="ghost" onClick={() => { setCursor(today.slice(0, 7)); setSelected(today) }}>Hoy</Button>
              <Button size="icon-sm" aria-label="Mes anterior" onClick={() => shift(-1)}><ChevronLeft className="size-4" /></Button>
              <Button size="icon-sm" aria-label="Mes siguiente" onClick={() => shift(1)}><ChevronRight className="size-4" /></Button>
            </div>
          </div>
          <div className="grid grid-cols-7 text-[12.5px] font-medium text-muted border-b border-line/70">
            {WEEK.map((w) => <div key={w} className="px-2 py-2 text-center">{w}</div>)}
          </div>
          <div className="grid grid-cols-7">
            {days.map((d) => {
              const items = byDay.get(d) ?? []
              const chq = chequesByDay.get(d) ?? []
              const out = !d.startsWith(cursor)
              const isToday = d === today
              const sel = d === selected
              const net = items.reduce((s, x) => s + (x.kind === 'cobro' ? x.balance : -x.balance), 0)
              return (
                <button
                  key={d}
                  onClick={() => setSelected(d)}
                  className={cn('relative min-h-[92px] border-b border-r border-line/60 p-1.5 text-left transition-colors cursor-pointer [&:nth-child(7n)]:border-r-0',
                    out ? 'bg-subtle/60 text-faint' : 'hover:bg-ink/[0.025]', sel && 'bg-brand-50/70 ring-2 ring-inset ring-brand-400/50')}
                >
                  <span className={cn('inline-grid place-items-center size-6 rounded-full text-[12px] tabular', isToday ? 'bg-brand-600 text-on-brand font-semibold' : out ? 'text-faint' : 'text-ink-2')}>{parseDate(d).getDate()}</span>
                  <div className="mt-1 flex flex-col gap-0.5">
                    {items.slice(0, 2).map((x) => (
                      <span key={x.id} className={cn('hidden md:block truncate rounded px-1 py-px text-[10.5px] font-medium', kindStyle[x.kind].chip, x.overdue && 'ring-1 ring-negative/40')}>{moneyShort(x.balance)} · {x.party.split(' ')[0]}</span>
                    ))}
                    {items.length < 2 && chq.slice(0, 2 - items.length).map((e) => (
                      <span key={e.id} className={cn('hidden md:block truncate rounded px-1 py-px text-[10.5px] font-medium', chequeStyle.chip)}>{e.type === 'debito' ? '−' : ''}{moneyShort(e.amount)} · cheque</span>
                    ))}
                    {items.length + chq.length > 2 && <span className="hidden md:block text-[10.5px] text-muted px-1">+{items.length + chq.length - 2} más</span>}
                    {items.length + chq.length > 0 && (
                      <span className="md:hidden flex gap-0.5 mt-0.5">{[...items.map((x) => ({ id: x.id, dot: kindStyle[x.kind].dot })), ...chq.map((e) => ({ id: e.id, dot: chequeStyle.dot }))].slice(0, 4).map((x) => <span key={x.id} className={cn('size-1.5 rounded-full', x.dot)} />)}</span>
                    )}
                  </div>
                  {items.length > 0 && <span className={cn('hidden lg:block absolute top-1.5 right-1.5 text-[10px] tabular', net >= 0 ? 'text-positive' : 'text-warning')}>{net >= 0 ? '+' : '−'}{moneyShort(Math.abs(net)).replace(/^\$\s/, '')}</span>}
                </button>
              )
            })}
          </div>
          <div className="flex flex-wrap gap-4 px-5 py-3 text-[12px] text-muted border-t border-line/70">
            {[...Object.values(kindStyle), chequeStyle].map((k) => <span key={k.label} className="inline-flex items-center gap-1.5"><span className={cn('size-2 rounded-full', k.dot)} />{k.label}</span>)}
            <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full ring-1 ring-negative" />Vencido</span>
          </div>
        </Card>

        <Card className="flex flex-col">
          <div className="px-5 pt-5 pb-3 border-b border-line/70">
            <div className="text-[12px] text-muted">{selected === today ? 'Hoy' : selected < today ? 'Día pasado' : `En ${plural(diffDays(selected, today), 'día', 'días')}`}</div>
            <h2 className="text-[16px] font-semibold text-ink first-letter:uppercase">{parseDate(selected).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
          </div>
          <div className="flex-1 p-3 flex flex-col gap-2 overflow-y-auto scrollbar-thin max-h-[560px]">
            {dayItems.map((d) => <DueCard key={d.id} d={d} onAct={act} onView={(x) => open({ kind: x.kind === 'cobro' ? 'view-sale' : 'view-purchase', id: x.refId })} />)}
            {dayCheques.map((e) => (
              <button key={e.id} onClick={() => navigate(`/cheques?id=${e.chequeId}`)} className="rounded-xl border border-line p-3 text-left hover:bg-ink/[0.02] cursor-pointer">
                <div className="flex items-center gap-2">
                  <span className={cn('inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium', chequeStyle.chip)}><ScrollText className="size-3" />{chequeLabel(e)}</span>
                  <span className={cn('ml-auto text-[14px] font-semibold tabular', e.type === 'debito' ? 'text-ink' : 'text-positive')}>{e.type === 'debito' ? '−' : '+'}{'\u00a0'}{money(e.amount)}</span>
                </div>
                <div className="mt-2 text-[13px] font-medium text-ink truncate">{e.title.match(/(e-cheq|cheque) N° \S+/)?.[0]}</div>
                <div className="text-[12px] text-muted line-clamp-2">{e.detail}</div>
              </button>
            ))}
            {!dayItems.length && !dayCheques.length && <div className="py-8"><EmptyState art="calendar" title="Sin vencimientos este día" description="Elegí otro día del calendario." /></div>}
          </div>
        </Card>
      </div>
    </div>
  )
}

/** Un vencimiento con su acción: registrar el cobro o pago, o ir a la pantalla donde se hace. */
function DueCard({ d, onAct, onView, today, late }: { d: Due; onAct: (d: Due) => void; onView: (d: Due) => void; today?: string; late?: boolean }) {
  return (
    <div className={cn('rounded-xl border p-3', d.overdue ? 'border-negative/30 bg-negative-soft/30' : 'border-line')}>
      <div className="flex items-center gap-2">
        <span className={cn('rounded px-1.5 py-0.5 text-[11px] font-medium', kindStyle[d.kind].chip)}>{kindStyle[d.kind].label}</span>
        {d.overdue && !late && <Badge tone="negative">Vencido</Badge>}
        <span className={cn('ml-auto text-[14px] font-semibold tabular', d.kind === 'cobro' ? 'text-positive' : 'text-ink')}>{d.kind === 'cobro' ? '+' : '−'} {money(d.balance)}</span>
      </div>
      <div className="mt-2 text-[13px] font-medium text-ink truncate">{d.party}</div>
      <div className="text-[12px] text-muted line-clamp-2">{d.what ? `${d.what} ${d.number}` : d.kind === 'jornal' ? `Trabajo: ${d.number}` : d.kind === 'liquidacion' ? `Liquidación ${d.number}` : d.kind === 'arrendamiento' ? `Arrendamiento ${d.number}` : d.kind === 'canon' ? d.number : `${d.kind === 'cobro' ? 'Venta' : 'Compra'} ${d.number}`} · vence {date(d.dueDate)}{late && today ? ` (hace ${plural(diffDays(today, d.dueDate), 'día', 'días')})` : ''}</div>
      <div className="flex gap-2 mt-3">
        <Button size="sm" variant="primary" icon={d.kind === 'cobro' ? <HandCoins className="size-3.5" /> : <Wallet className="size-3.5" />} onClick={() => onAct(d)}>{d.kind === 'cobro' ? (d.to ? 'Cobrar' : 'Registrar cobro') : d.to ? 'Pagar' : 'Registrar pago'}</Button>
        {(d.kind === 'cobro' || d.kind === 'pago') && !d.to && <Button size="sm" variant="ghost" onClick={() => onView(d)}>Ver operación</Button>}
      </div>
    </div>
  )
}
