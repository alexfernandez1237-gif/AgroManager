import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ExportButtons } from '@/components/ExportButtons'
import { chequesDoc } from '@/lib/exports'
import { Ban, Banknote, CheckCircle2, Landmark, ScrollText, Send } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import type { Cheque, ChequeStatus, DB } from '@/data/types'
import { Badge, Button, Card, Drawer, EmptyState, Field, Input, Metric, Modal, PageHeader, SearchInput, Select, Tabs, Textarea, Toolbar, useToast } from '@/components/ui'
import { MediaGallery } from '@/components/media'
import { chequeSummary, daysToDue, depositCheque, markDebited, rejectCheque } from '@/lib/cheques'
import { formatMoney } from '@/lib/currency'
import { date, money, plural } from '@/lib/format'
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
  useEffect(() => {
    if (!linked) return
    const c = db.cheques.find((x) => x.id === linked)
    if (c) { setTab(c.direction); setStatus(''); setSel(c.id) }
    setParams((p) => { p.delete('id'); return p }, { replace: true })
  }, [linked, db.cheques, setParams])
  const [deposit, setDeposit] = useState<Cheque | null>(null)
  const [reject, setReject] = useState<Cheque | null>(null)
  const sum = useMemo(() => chequeSummary(db.cheques, today), [db.cheques, today])
  const party = (c: Cheque) => (c.partyId ? db.clients.find((x) => x.id === c.partyId)?.name ?? db.suppliers.find((x) => x.id === c.partyId)?.name : undefined) ?? c.drawer
  const rows = db.cheques
    .filter((c) => c.direction === tab && (!status || c.status === status) && matches(q, c.number, c.bank, c.drawer, party(c)))
    .sort((a, b) => {
      const pend = (c: Cheque) => (c.status === 'En cartera' || c.status === 'Emitido' ? 0 : 1)
      return pend(a) - pend(b) || a.dueDate.localeCompare(b.dueDate)
    })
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
        <Metric label="En cartera" value={money(sum.walletTotal)} sub={`${plural(sum.inWallet.length, 'cheque', 'cheques')}`} />
        <Metric label="Para depositar hoy" value={String(sum.toDeposit.length)} tone={sum.toDeposit.length ? 'warning' : undefined} sub={sum.dueSoonIn.length ? `${sum.toDeposit.length ? `${sum.dueSoonIn.length} más` : sum.dueSoonIn.length} en los próximos 7 días` : 'Ninguno en los próximos 7 días'} />
        <Metric label="Emitidos sin debitar" value={money(sum.issuedTotal)} sub={sum.dueSoonOut.length ? `${sum.dueSoonOut.length} se ${sum.dueSoonOut.length === 1 ? 'debita' : 'debitan'} en 7 días: tener la plata en el banco` : `${plural(sum.issued.length, 'cheque', 'cheques')}`} tone={sum.dueSoonOut.length ? 'warning' : undefined} />
        <Metric label="Rechazados" value={String(sum.rejected.length)} tone={sum.rejected.length ? 'negative' : undefined} />
      </div>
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
            {rows.map((c) => {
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
                  </div>
                  <div className="w-32 text-right text-[14px] font-semibold tabular">{formatMoney(c.amount, c.currency)}</div>
                  <div className="lg:w-24"><Badge tone={TONE[c.status]} dot>{c.status}</Badge></div>
                  <div className="flex gap-1.5 w-full sm:w-auto lg:w-[23rem] justify-end">
                    {c.direction === 'recibido' && c.status === 'En cartera' && (d > 0
                      // Antes de la fecha de pago no se puede depositar: se dice desde cuándo (un botón gris sin explicación no sirve en el celular).
                      ? <span className="h-8 inline-flex items-center gap-1.5 rounded-full bg-ink/[0.04] px-3 text-[12.5px] text-muted whitespace-nowrap"><Landmark className="size-3.5" />Se deposita desde el {date(c.dueDate).slice(0, 5)}</span>
                      : <Button size="sm" icon={<Landmark className="size-3.5" />} onClick={() => setDeposit(c)}>Depositar</Button>)}
                    {c.direction === 'recibido' && ['En cartera', 'Acreditado'].includes(c.status) && <Button size="sm" variant="ghost" className="text-negative" icon={<Ban className="size-3.5" />} onClick={() => setReject(c)}>Marcar rechazado</Button>}
                    {c.direction === 'emitido' && c.status === 'Emitido' && <Button size="sm" icon={<CheckCircle2 className="size-3.5" />} onClick={() => run((d) => markDebited(d, c.id, today), 'Cheque marcado como debitado')}>Marcar debitado</Button>}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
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
            </dl>
            <div>
              <div className="text-[13px] font-semibold text-ink mb-2">Historial</div>
              <ol className="flex flex-col gap-2">
                {selected.history.map((h, i) => <li key={i} className="flex gap-3 text-[13px]"><span className="w-24 text-muted tabular">{date(h.date)}</span><Badge tone={TONE[h.status]}>{h.status}</Badge><span className="text-ink-2">{h.note}</span></li>)}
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
