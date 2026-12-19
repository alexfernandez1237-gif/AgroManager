import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ExportButtons } from '@/components/ExportButtons'
import { chequesDoc } from '@/lib/exports'
import { AlertTriangle, ArrowUpRight, Ban, Banknote, CalendarClock, CheckCircle2, Landmark, ScrollText, Send } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import type { Cheque, ChequeStatus, DB } from '@/data/types'
import { Badge, Button, Card, Drawer, EmptyState, Field, Input, Metric, Modal, PageHeader, SearchInput, Select, Tabs, Textarea, Toolbar, useToast } from '@/components/ui'
import { MediaGallery } from '@/components/media'
import { chequeEvents, chequeFunds, chequeSummary, daysToDue, depositCheque, markDebited, presentBy, rejectCheque, PRESENT_DAYS, type ChequeEvent } from '@/lib/cheques'
import { latestRate } from '@/data/selectors'
import { formatMoney } from '@/lib/currency'
import { addDays, date, diffDays, money, moneyShort, parseDate, plural } from '@/lib/format'
import { cn, matches } from '@/lib/utils'

const TONE: Record<ChequeStatus, 'neutral' | 'positive' | 'negative' | 'warning' | 'info'> = {
  'En cartera': 'info', Depositado: 'info', Acreditado: 'positive', Endosado: 'neutral', Rechazado: 'negative', Emitido: 'warning', Debitado: 'positive', Anulado: 'neutral',
}

/** Cartera de cheques y e-cheq: recibidos (por depositar, endosar o rechazados) y emitidos (por debitar). */
export function Cheques() {
  const { db, today, transact } = useStore()
  const { open } = useUI()
  const toast = useToast()
  const [tab, setTab] = useState<'recibido' | 'emitido'>('recibido')
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<string | null>(null)
  const [params, setParams] = useSearchParams()
  // ?id=… (desde el buscador o una alerta): abre ese cheque en su pestaña.
  const linked = params.get('id')
  // ?tab=emitido (desde el aviso de fondos): abre la pestaña de emitidos.
  const tabParam = params.get('tab')
  useEffect(() => {
    if (tabParam !== 'emitido' && tabParam !== 'recibido') return
    setTab(tabParam); setStatus('')
    setParams((p) => { p.delete('tab'); return p }, { replace: true })
  }, [tabParam, setParams])
  useEffect(() => {
    if (!linked) return
    const c = db.cheques.find((x) => x.id === linked)
    if (c) { setTab(c.direction); setStatus(''); setSel(c.id) }
    setParams((p) => { p.delete('id'); return p }, { replace: true })
  }, [linked, db.cheques, setParams])
  const [deposit, setDeposit] = useState<Cheque | null>(null)
  const [reject, setReject] = useState<Cheque | null>(null)
  const sum = useMemo(() => chequeSummary(db.cheques, today, latestRate(db, today)), [db, today])
  const events = useMemo(() => chequeEvents(db, today), [db, today])
  const short = useMemo(() => chequeFunds(db, today).filter((f) => f.short > 0.5), [db, today])
  const openCheque = (id: string) => { const c = db.cheques.find((x) => x.id === id); if (c) { setTab(c.direction); setStatus(''); setSel(id) } }
  const party = (c: Cheque) => (c.partyId ? db.clients.find((x) => x.id === c.partyId)?.name ?? db.suppliers.find((x) => x.id === c.partyId)?.name : undefined) ?? c.drawer
  const rows = db.cheques
    .filter((c) => c.direction === tab && (!status || c.status === status) && matches(q, c.number, c.bank, c.drawer, party(c)))
    .sort((a, b) => {
      const pend = (c: Cheque) => (c.status === 'En cartera' || c.status === 'Emitido' ? 0 : 1)
      return pend(a) - pend(b) || a.dueDate.localeCompare(b.dueDate)
    })
  // La lista se muestra de a 25 (los pendientes van primero); el cheque abierto desde un aviso siempre queda a la vista.
  const [limit, setLimit] = useState(25)
  const selAt = sel ? rows.findIndex((c) => c.id === sel) : -1
  const shown = rows.slice(0, Math.max(limit, selAt + 1))
  const statuses: ChequeStatus[] = tab === 'recibido' ? ['En cartera', 'Acreditado', 'Endosado', 'Rechazado'] : ['Emitido', 'Debitado', 'Anulado']
  /** Ensaya la acción sobre una copia (para mostrar el error sin tocar nada) y, si es válida, la aplica. */
  const run = (fn: (d: DB) => void, ok: string, description?: string) => {
    try { fn(structuredClone(db)) } catch (e) { toast({ tone: 'error', title: e instanceof Error ? e.message : 'No se pudo completar' }); return false }
    transact(fn)
    toast({ tone: 'success', title: ok, description })
    return true
  }
  const selected = db.cheques.find((c) => c.id === sel)

  return (
    <div>
      <PageHeader eyebrow={<><ScrollText className="size-3.5" /> Gestión</>} title="Cheques y e-cheq"
        description="Cartera de cheques recibidos y seguimiento de los emitidos. Se cargan al registrar un cobro o un pago con medio Cheque o Echeq."
        actions={<><Button icon={<Banknote className="size-4" />} onClick={() => open({ kind: 'payment', mode: 'cobro' })}>Registrar cobro</Button><ExportButtons size="md" build={() => chequesDoc(db, today, rows, tab === 'recibido' ? 'Cheques recibidos' : 'Cheques emitidos')} /><Button variant="primary" icon={<Send className="size-4" />} onClick={() => open({ kind: 'payment', mode: 'pago' })}>Pagar / endosar</Button></>} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <Metric label="En cartera" value={money(sum.walletTotal)} tone={sum.closing.length ? 'negative' : undefined} sub={sum.closing.length ? `${plural(sum.closing.length, 'tiene', 'tienen')} el plazo por vencer` : `${plural(sum.inWallet.length, 'cheque', 'cheques')}`} />
        <Metric label="Para depositar hoy" value={String(sum.toDeposit.length)} tone={sum.toDeposit.length ? 'warning' : undefined} sub={sum.dueSoonIn.length ? `${sum.toDeposit.length ? `${sum.dueSoonIn.length} más` : sum.dueSoonIn.length} en los próximos 7 días` : 'Ninguno en los próximos 7 días'} />
        <Metric label="Emitidos sin debitar" value={money(sum.issuedTotal)} sub={short.length ? `Faltan ${moneyShort(short.reduce((t, f) => t + f.short, 0))} en ${short.map((f) => f.name.split(' —')[0]).join(' y ')} para los de esta semana` : sum.dueSoonOut.length ? `${sum.dueSoonOut.length} se ${sum.dueSoonOut.length === 1 ? 'debita' : 'debitan'} en 7 días: tener la plata en el banco` : `${plural(sum.issued.length, 'cheque', 'cheques')}`} tone={short.length ? 'negative' : sum.dueSoonOut.length ? 'warning' : undefined} />
        <Metric label="Rechazados" value={String(sum.rejected.length)} tone={sum.rejected.length ? 'negative' : undefined} />
      </div>
      <Upcoming events={events} today={today} onOpen={openCheque} />
      <Card className="overflow-hidden">
        <Toolbar>
          <Tabs value={tab} onChange={(t) => { setTab(t); setStatus('') }} items={[
            { value: 'recibido', label: 'Recibidos', count: db.cheques.filter((c) => c.direction === 'recibido').length },
            { value: 'emitido', label: 'Emitidos', count: db.cheques.filter((c) => c.direction === 'emitido').length },
          ]} />
          <Select aria-label="Estado" value={status} onChange={(e) => setStatus(e.target.value)} className="w-auto">
            <option value="">Todos los estados</option>
            {statuses.map((s) => <option key={s}>{s}</option>)}
          </Select>
          <SearchInput value={q} onChange={setQ} placeholder="N°, banco, librador…" className="w-full sm:w-60 sm:ml-auto" />
        </Toolbar>
        {rows.length === 0 ? (
          <div className="py-14"><EmptyState icon={<ScrollText />} title="No hay cheques" description="Se agregan solos al registrar un cobro o pago con medio Cheque o Echeq." /></div>
        ) : (
          <ul className="divide-y divide-line/70">
            {shown.map((c) => {
              const d = daysToDue(c, today)
              const pending = c.status === 'En cartera' || c.status === 'Emitido'
              return (
                <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <button className="flex-1 min-w-[220px] text-left cursor-pointer" onClick={() => setSel(c.id)}>
                    <div className="text-[13.5px] font-medium text-ink">{c.kind === 'Echeq' ? 'E-cheq' : 'Cheque'} N° {c.number} <span className="text-muted font-normal">· {c.bank || 'banco sin indicar'}</span></div>
                    <div className="text-[12px] text-muted">{tab === 'recibido' ? 'De' : 'A'} {party(c)} · emitido {date(c.issueDate)}</div>
                  </button>
                  <div className="w-44 text-[12.5px]">
                    <div className="text-muted">Fecha de pago</div>
                    <div className={cn('font-medium tabular whitespace-nowrap', pending && d < 0 ? 'text-negative' : pending && d <= 7 ? 'text-warning' : 'text-ink')}>{date(c.dueDate)}{pending && <span className="font-normal"> · {d === 0 ? 'hoy' : d > 0 ? `en ${d} día${d === 1 ? '' : 's'}` : `hace ${-d} día${d === -1 ? '' : 's'}`}</span>}</div>
                    {c.direction === 'recibido' && c.status === 'En cartera' && <Deadline c={c} today={today} />}
                  </div>
                  <div className="w-32 text-right text-[14px] font-semibold tabular">{formatMoney(c.amount, c.currency)}</div>
                  <div className="lg:w-24"><Badge tone={TONE[c.status]} dot>{c.status}</Badge></div>
                  <div className="flex flex-wrap gap-1.5 w-full sm:w-auto lg:w-[23rem] justify-end">
                    {c.direction === 'recibido' && c.status === 'En cartera' && (d > 0
                      // Antes de la fecha de pago no se puede depositar: se dice desde cuándo (un botón gris sin explicación no sirve en el celular).
                      ? <span className="h-8 inline-flex items-center gap-1.5 rounded-full bg-ink/[0.04] px-3 text-[12.5px] text-muted whitespace-nowrap"><Landmark className="size-3.5" /><span className="max-sm:hidden">Se deposita desde el</span><span className="sm:hidden">Desde el</span>{date(c.dueDate).slice(0, 5)}</span>
                      : <Button size="sm" icon={<Landmark className="size-3.5" />} onClick={() => setDeposit(c)}>Depositar</Button>)}
                    {c.direction === 'recibido' && ['En cartera', 'Acreditado'].includes(c.status) && <Button size="sm" variant="ghost" className="text-negative" icon={<Ban className="size-3.5" />} onClick={() => setReject(c)}>Marcar rechazado</Button>}
                    {c.direction === 'emitido' && c.status === 'Emitido' && <Button size="sm" icon={<CheckCircle2 className="size-3.5" />} onClick={() => run((d) => markDebited(d, c.id, today), 'Cheque marcado como debitado')}>Marcar debitado</Button>}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        {rows.length > shown.length && <div className="flex justify-center py-3 border-t border-line/70"><Button onClick={() => setLimit((n) => n + 50)}>Mostrar más ({rows.length - shown.length} restantes)</Button></div>}
      </Card>
      <p className="mt-3 text-[12px] text-faint">Los cheques emitidos se descuentan de la cuenta al registrar el pago; acá sólo se sigue si ya se debitaron. Para endosar uno de la cartera, registrá un pago con medio Cheque y elegilo de la lista.</p>

      {deposit && <DepositModal c={deposit} onClose={() => setDeposit(null)} onDone={(acc, dt) => { if (run((d) => depositCheque(d, deposit.id, acc, dt), 'Cheque depositado', `${formatMoney(deposit.amount, deposit.currency)} pasan de la cartera al banco.`)) setDeposit(null) }} />}
      {reject && <RejectModal c={reject} onClose={() => setReject(null)} onDone={(dt, why) => { if (run((d) => rejectCheque(d, reject.id, dt, why), 'Cheque marcado como rechazado', 'Sale de la cuenta y la deuda del cliente vuelve a quedar pendiente.')) setReject(null) }} />}
      {selected && (
        <Drawer open onClose={() => setSel(null)} title={`${selected.kind === 'Echeq' ? 'E-cheq' : 'Cheque'} N° ${selected.number}`} subtitle={`${selected.bank} · ${formatMoney(selected.amount, selected.currency)}`}>
          <div className="flex flex-col gap-5">
            <dl className="grid grid-cols-2 gap-3 text-[13px]">
              <div><dt className="text-muted text-[12px]">{selected.direction === 'recibido' ? 'Librador' : 'Beneficiario'}</dt><dd className="text-ink">{party(selected)}</dd></div>
              <div><dt className="text-muted text-[12px]">Estado</dt><dd><Badge tone={TONE[selected.status]} dot>{selected.status}</Badge></dd></div>
              <div><dt className="text-muted text-[12px]">Emisión</dt><dd className="text-ink">{date(selected.issueDate)}</dd></div>
              <div><dt className="text-muted text-[12px]">Fecha de pago</dt><dd className="text-ink">{date(selected.dueDate)}</dd></div>
              {selected.direction === 'recibido' && selected.status === 'En cartera' && <div className="col-span-2"><dt className="text-muted text-[12px]">Plazo para depositar</dt><dd className="text-ink">Hasta el {date(presentBy(selected))} ({PRESENT_DAYS} días desde la fecha de pago)</dd></div>}
            </dl>
            <div>
              <div className="text-[13px] font-semibold text-ink mb-2">Historial</div>
              <ol className="flex flex-col gap-2">
                {selected.history.map((h, i) => <li key={i} className="flex flex-wrap items-start gap-x-3 gap-y-1 text-[13px]"><span className="w-[5.5rem] shrink-0 text-muted tabular leading-6">{date(h.date)}</span><Badge tone={TONE[h.status]} className="shrink-0 whitespace-nowrap">{h.status}</Badge><span className="min-w-0 flex-1 basis-40 text-ink-2 leading-6">{h.note}</span></li>)}
              </ol>
            </div>
            <MediaGallery kind="cheque" refId={selected.id} title="Foto o PDF del cheque" accept="image/*,application/pdf" emptyText="Todavía no adjuntaste la imagen del cheque." />
          </div>
        </Drawer>
      )}
    </div>
  )


}

function DepositModal({ c, onClose, onDone }: { c: Cheque; onClose: () => void; onDone: (accountId: string, date: string) => void }) {
  const { db, today } = useStore()
  const banks = db.accounts.filter((a) => a.kind === 'Banco' && a.currency === c.currency)
  const [acc, setAcc] = useState(banks[0]?.id ?? '')
  const [dt, setDt] = useState(today)
  return (
    <Modal open onClose={onClose} size="sm" icon={<Landmark className="size-4.5" />} title="Depositar cheque" description={`N° ${c.number} · ${formatMoney(c.amount, c.currency)}`}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" disabled={!acc} onClick={() => onDone(acc, dt)}>Depositar</Button></>}>
      <div className="grid gap-4">
        <Field label="Cuenta"><Select value={acc} onChange={(e) => setAcc(e.target.value)}>{banks.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
        <Field label="Fecha"><Input type="date" value={dt} min={c.dueDate} max={today} onChange={(e) => setDt(e.target.value)} /></Field>
      </div>
    </Modal>
  )
}

function RejectModal({ c, onClose, onDone }: { c: Cheque; onClose: () => void; onDone: (date: string, reason: string) => void }) {
  const { today } = useStore()
  const [dt, setDt] = useState(today)
  const [why, setWhy] = useState('Sin fondos')
  return (
    <Modal open onClose={onClose} size="sm" icon={<Ban className="size-4.5" />} title="Cheque rechazado" description={`N° ${c.number} · ${formatMoney(c.amount, c.currency)}. Sale de la cuenta y la deuda del cliente vuelve a quedar pendiente.`}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="danger" onClick={() => onDone(dt, why)}>Marcar rechazado</Button></>}>
      <div className="grid gap-4">
        <Field label="Fecha del rechazo"><Input type="date" value={dt} max={today} onChange={(e) => setDt(e.target.value)} /></Field>
        <Field label="Motivo"><Textarea rows={2} value={why} onChange={(e) => setWhy(e.target.value)} /></Field>
      </div>
    </Modal>
  )
}

/** Hasta cuándo se puede depositar un cheque recibido: en rojo cuando quedan 7 días o menos. */
function Deadline({ c, today }: { c: Cheque; today: string }) {
  const left = diffDays(presentBy(c), today)
  if (daysToDue(c, today) > 0) return <div className="text-[11.5px] text-faint whitespace-nowrap">se puede depositar hasta el {date(presentBy(c)).slice(0, 5)}</div>
  return <div className={cn('text-[11.5px] whitespace-nowrap', left <= 7 ? 'text-negative font-medium' : 'text-muted')}>{left < 0 ? `plazo vencido el ${date(presentBy(c)).slice(0, 5)}` : left === 0 ? 'hoy es el último día' : `depositar antes del ${date(presentBy(c)).slice(0, 5)}`}</div>
}

const EV = {
  depositar: { icon: <Landmark className="size-4" />, tint: 'bg-positive-soft text-positive' },
  plazo: { icon: <AlertTriangle className="size-4" />, tint: 'bg-negative-soft text-negative' },
  debito: { icon: <ArrowUpRight className="size-4" />, tint: 'bg-warning-soft text-warning' },
}

/** Próximos 30 días de la cartera: qué se puede depositar, qué plazos vencen y qué cheques propios se debitan. */
function Upcoming({ events, today, onOpen }: { events: ChequeEvent[]; today: string; onOpen: (chequeId: string) => void }) {
  const [all, setAll] = useState(false)
  const horizon = addDays(today, 30)
  // El plazo de 30 días sólo se muestra cuando está cerca (o ya pasó): si no, cada cheque aparecería dos veces.
  const list = events.filter((e) => e.date <= horizon && (e.type !== 'plazo' || diffDays(e.date, today) <= 10))
  // Lo que se puede depositar desde antes de hoy se muestra hoy: es lo que hay que hacer ahora.
  const when = (e: ChequeEvent) => (e.date < today && e.type === 'depositar' ? today : e.date)
  const sorted = [...list].sort((a, b) => when(a).localeCompare(when(b)) || b.amount - a.amount)
  const groups: { label: string; items: ChequeEvent[] }[] = [
    { label: 'Hoy y atrasados', items: sorted.filter((e) => when(e) <= today) },
    { label: 'Próximos 7 días', items: sorted.filter((e) => when(e) > today && diffDays(when(e), today) <= 7) },
    { label: 'Del día 8 al 30', items: sorted.filter((e) => diffDays(when(e), today) > 7) },
  ].filter((g) => g.items.length)
  const inflow = list.filter((e) => e.type === 'depositar').reduce((s, e) => s + e.amount, 0)
  const outflow = list.filter((e) => e.type === 'debito').reduce((s, e) => s + e.amount, 0)
  const LIMIT = 6
  let shown = 0
  if (!list.length) return null
  return (
    <Card className="mb-5 overflow-hidden">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 px-5 pt-5 pb-3 border-b border-line/70">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold text-ink"><CalendarClock className="size-4 text-brand-600" />Próximos 30 días</h2>
          <p className="text-[12.5px] text-muted mt-0.5">Cuándo depositar, hasta cuándo se puede y qué cheques propios se debitan. También te avisa al celular.</p>
        </div>
        <div className="flex gap-4 text-[12.5px] tabular">
          {inflow > 0 && <span className="text-muted">Para depositar <b className="text-positive font-semibold">+{'\u00a0'}{moneyShort(inflow)}</b></span>}
          {outflow > 0 && <span className="text-muted">Se debitan <b className="text-ink font-semibold">−{'\u00a0'}{moneyShort(outflow)}</b></span>}
        </div>
      </div>
      <div className="px-3 py-2">
        {groups.map((g) => {
          const items = all ? g.items : g.items.slice(0, Math.max(0, LIMIT - shown))
          shown += items.length
          if (!items.length) return null
          return (
            <div key={g.label} className="py-1">
              <div className="px-2 pt-2 pb-1 text-[12px] font-medium text-muted">{g.label}</div>
              <ul>
                {items.map((e) => {
                  const d = when(e)
                  const late = e.date < today
                  const label = e.type === 'depositar' ? (late ? 'Ya se puede depositar' : 'Se puede depositar') : e.type === 'plazo' ? (late ? 'Se pasó el plazo para depositar' : 'Último día para depositar') : late ? '¿Ya se debitó?' : 'Se debita'
                  const num = e.title.match(/(e-cheq|cheque) N° \S+/)?.[0]
                  return (
                    <li key={e.id}>
                      <button onClick={() => onOpen(e.chequeId)} className="w-full flex items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-ink/[0.03] cursor-pointer">
                        <span className="w-11 shrink-0 text-center leading-tight">
                          <span className="block text-[15px] font-semibold text-ink tabular">{parseDate(d).getDate()}</span>
                          <span className="block text-[11px] text-muted">{parseDate(d).toLocaleDateString('es-AR', { month: 'short' }).replace('.', '')}</span>
                        </span>
                        <span className={cn('max-sm:hidden grid place-items-center size-8 shrink-0 rounded-full', EV[e.type].tint)}>{EV[e.type].icon}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-medium text-ink truncate">{label}<span className="max-sm:hidden"> · {num}</span></span>
                          <span className="block text-[12px] text-muted truncate"><span className="sm:hidden">{num?.replace(/^e-cheq/, 'E-cheq').replace(/^cheque/, 'Cheque')} · </span>{e.detail}</span>
                        </span>
                        <span className={cn('shrink-0 text-[13.5px] font-semibold tabular whitespace-nowrap', e.type === 'debito' ? 'text-ink' : 'text-positive')}>{e.type === 'debito' ? '−' : '+'}{'\u00a0'}{money(e.amount)}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </div>
      {list.length > LIMIT && <div className="px-5 pb-4"><Button size="sm" variant="ghost" onClick={() => setAll(!all)}>{all ? 'Ver menos' : `Ver los ${list.length}`}</Button></div>}
    </Card>
  )
}
