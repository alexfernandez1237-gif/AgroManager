import { useMemo, useState } from 'react'
import { Droplets, Pencil, Plus, Trash2, Wallet } from 'lucide-react'
import { useStore } from '@/data/store'
import { arsOf, latestRate } from '@/data/selectors'
import type { CanonInstallment } from '@/data/types'
import { Badge, Button, Card, CardHeader, EmptyState, Metric, PageHeader, useConfirm, useToast } from '@/components/ui'
import { CanonForm, TurnForm, WaterRightForm } from '@/components/forms/land'
import { QuickPayment } from '@/components/forms/QuickPayment'
import { canonStatus, type CanonStatus } from '@/lib/land'
import { useParamOnce } from '@/lib/useParamOnce'
import { formatMoney } from '@/lib/currency'
import { addDays, date, number, plural } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useUndoableRemove } from '@/lib/useUndo'

const TONE: Record<CanonStatus, 'positive' | 'warning' | 'neutral' | 'negative'> = { Pagada: 'positive', Parcial: 'warning', Pendiente: 'neutral', Vencida: 'negative' }

/** Riego: derechos por establecimiento, canon (cuotas y pagos) y turnos de riego por lote. */
export function Riego() {
  const { db, today } = useStore()
  const toast = useToast()
  const undoRemove = useUndoableRemove()
  const confirm = useConfirm()
  const [rightForm, setRightForm] = useState<{ id?: string } | null>(null)
  const [canonForm, setCanonForm] = useState<{ waterRightId?: string } | null>(null)
  const [turn, setTurn] = useState<{ plotId?: string } | null>(null)
  const pagar = useParamOnce('pagar')
  const [pay, setPay] = useState<{ c: CanonInstallment; balance: number } | null>(() => {
    const c = pagar ? db.canonInstallments.find((x) => x.id === pagar) : undefined
    const b = c ? canonStatus(db, c, today).balance : 0
    return c && b > 0.5 ? { c, balance: b } : null
  })
  const [showPaid, setShowPaid] = useState(false)
  const [allTurns, setAllTurns] = useState(false)

  const cuotas = useMemo(() => db.canonInstallments.map((c) => ({ c, ...canonStatus(db, c, today) })).sort((a, b) => a.c.dueDate.localeCompare(b.c.dueDate)), [db, today])
  const visible = cuotas.filter((x) => showPaid || x.status !== 'Pagada')
  // En pesos, con la cotización del día para las cuotas en dólares (igual que en la Agenda).
  const rate = latestRate(db, today)
  const ars = (x: (typeof cuotas)[number]) => arsOf(x.balance, x.c.currency, rate)
  const open = cuotas.filter((x) => x.balance > 0.5)
  const owed = open.reduce((s, x) => s + ars(x), 0)
  const overdue = cuotas.filter((x) => x.status === 'Vencida')
  const since = addDays(today, -30)
  const turns = [...db.irrigationTurns].sort((a, b) => b.date.localeCompare(a.date))
  const hours30 = turns.filter((t) => t.date >= since).reduce((s, t) => s + t.hours, 0)
  const lastByPlot = new Map<string, string>()
  for (const t of turns) if (!lastByPlot.has(t.plotId)) lastByPlot.set(t.plotId, t.date)
  const plotName = (id: string) => { const p = db.plots.find((x) => x.id === id); return p ? `${db.fields.find((f) => f.id === p.fieldId)?.name} · ${p.name}` : '—' }
  const rightName = (id: string) => { const w = db.waterRights.find((x) => x.id === id); return w ? db.fields.find((f) => f.id === w.fieldId)?.name ?? w.consortium : '—' }

  const delCanon = async (c: CanonInstallment, paid: number) => {
    if (paid > 0) return toast({ tone: 'warning', title: 'La cuota tiene pagos', description: 'Primero eliminá el pago en Finanzas.' })
    if (await confirm({ title: 'Eliminar cuota', description: <>{c.period} · vence {date(c.dueDate)}</>, danger: true, confirmLabel: 'Eliminar' })) undoRemove('canonInstallments', c.id, 'Cuota eliminada')
  }

  return (
    <div>
      <PageHeader eyebrow={<><Droplets className="size-3.5" /> Producción</>} title="Riego"
        description="Derechos de riego, canon del consorcio y turnos de agua por lote."
        actions={<><Button icon={<Plus className="size-4" />} onClick={() => setCanonForm({})} disabled={!db.waterRights.length}>Cuotas de canon</Button><Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setTurn({})}>Turno de riego</Button></>} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <Metric label="Hectáreas con derecho" value={`${number(db.waterRights.reduce((s, w) => s + w.rightHa, 0))} ha`} sub={`${plural(db.waterRights.length, 'derecho', 'derechos')}`} />
        <Metric label="Canon adeudado" value={formatMoney(owed, 'ARS')} sub={open.length ? plural(open.length, 'cuota pendiente', 'cuotas pendientes') : 'Nada pendiente'} />
        <Metric label="Cuotas vencidas" value={overdue.length} tone={overdue.length ? 'negative' : undefined} sub={overdue.length ? formatMoney(overdue.reduce((s, x) => s + ars(x), 0), 'ARS') : undefined} />
        <Metric label="Horas de riego (30 días)" value={`${number(hours30)} h`} />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader title="Derechos de riego" actions={<Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setRightForm({})}>Nuevo</Button>} />
          {db.waterRights.length === 0 ? <div className="pb-6"><EmptyState icon={<Droplets />} title="Sin derechos cargados" description="Cargá el padrón de riego de cada establecimiento." /></div> : (
            <ul className="divide-y divide-line/60">
              {db.waterRights.map((w) => (
                <li key={w.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1"><div className="text-[13.5px] font-medium text-ink">{rightName(w.id)}</div><div className="text-[12.5px] text-muted truncate">{w.consortium}{w.notes ? ` · ${w.notes}` : ''}</div></div>
                  <div className="flex items-center gap-1 shrink-0"><span className="tabular text-[13.5px] text-ink whitespace-nowrap mr-1">{number(w.rightHa)} ha</span><Button size="icon-sm" variant="ghost" aria-label="Editar derecho" onClick={() => setRightForm({ id: w.id })}><Pencil className="size-3.5" /></Button><Button size="sm" variant="ghost" onClick={() => setCanonForm({ waterRightId: w.id })}>+ Canon</Button></div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Canon" subtitle={showPaid ? 'Todas las cuotas' : 'Cuotas pendientes'} actions={<Button size="sm" variant="ghost" onClick={() => setShowPaid((x) => !x)}>{showPaid ? 'Ocultar pagadas' : 'Ver pagadas'}</Button>} />
          {visible.length === 0 ? <p className="px-5 pb-5 text-[13px] text-muted">{cuotas.length ? 'No hay cuotas pendientes. 👌' : 'Todavía no hay cuotas cargadas.'}</p> : (
            <ul className="divide-y divide-line/60">
              {visible.map(({ c, paid, balance, status }) => (
                <li key={c.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                  <div className="min-w-0 flex-1 basis-[220px]"><div className="text-[13.5px] font-medium text-ink">{rightName(c.waterRightId)} · <span className="text-ink-2 font-normal">{c.period}</span></div><div className="text-[12.5px] text-muted">Vence {date(c.dueDate)} · {formatMoney(c.amount, c.currency)}{paid > 0 && balance > 0 ? ` · pagado ${formatMoney(paid, c.currency)}` : ''}</div></div>
                  <div className="flex items-center gap-2 shrink-0 max-sm:w-full max-sm:justify-end">
                    <Badge tone={TONE[status]}>{status}</Badge>
                    {balance > 0.5 && <Button size="sm" variant={status === 'Vencida' ? 'primary' : 'secondary'} icon={<Wallet className="size-3.5" />} onClick={() => setPay({ c, balance })}>Pagar</Button>}
                    <Button size="icon-sm" variant="ghost" aria-label="Eliminar cuota" onClick={() => delCanon(c, paid)}><Trash2 className="size-3.5" /></Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="mt-5">
        <CardHeader title="Turnos de riego" subtitle="Último turno de cada lote regable y registro reciente" actions={<Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setTurn({})}>Registrar</Button>} />
        <div className="px-5 pb-4 flex flex-wrap gap-2">
          {db.plots.filter((p) => p.irrigable).map((p) => {
            const last = lastByPlot.get(p.id)
            const days = last ? Math.round((Date.parse(today) - Date.parse(last)) / 86400000) : null
            // Sólo avisa si el lote tiene un cultivo en pie (sembrado, creciendo o en cosecha).
            const growing = db.lots.find((l) => l.plotId === p.id && ['Sembrado', 'En crecimiento', 'En cosecha'].includes(l.status))
            const idle = !growing && (days === null || days > 12)
            return (
              <button key={p.id} onClick={() => setTurn({ plotId: p.id })} className={cn('text-left rounded-xl border px-3 py-2 text-[12.5px] cursor-pointer hover:bg-subtle', !idle && (days === null || days > 12) ? 'border-warning/50' : 'border-line')}>
                <div className="font-medium text-ink">{plotName(p.id)}</div>
                <div className="text-muted">{last ? (days === 0 ? 'Regado hoy' : days === 1 ? 'Regado ayer' : `Regado hace ${plural(days ?? 0, 'día', 'días')}`) : 'Sin turnos registrados'}{idle && <span className="text-faint"> · sin cultivo</span>}</div>
              </button>
            )
          })}
        </div>
        {turns.length > 0 && (
          <div className="overflow-x-auto border-t border-line">
            <table className="w-full text-[13px]">
              <thead><tr className="bg-subtle text-[12px] text-muted"><th className="text-left font-medium px-4 py-2.5">Fecha</th><th className="text-left font-medium px-4 py-2.5">Lote</th><th className="text-right font-medium px-4 py-2.5">Horas</th><th className="text-left font-medium px-4 py-2.5 hidden sm:table-cell">Observaciones</th><th><span className="sr-only">Acciones</span></th></tr></thead>
              <tbody>
                {(allTurns ? turns : turns.slice(0, 12)).map((t) => (
                  <tr key={t.id} className="border-t border-line/60">
                    <td className="px-4 py-2 tabular">{date(t.date)}</td>
                    <td className="px-4 py-2">{plotName(t.plotId)}</td>
                    <td className="px-4 py-2 text-right tabular">{number(t.hours)} h</td>
                    <td className="px-4 py-2 text-muted hidden sm:table-cell">{t.notes}</td>
                    <td className="px-2 py-2"><Button size="icon-sm" variant="ghost" aria-label="Eliminar turno" onClick={() => undoRemove('irrigationTurns', t.id, 'Turno eliminado')}><Trash2 className="size-3.5" /></Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {turns.length > 12 && <div className="border-t border-line px-4 py-2"><Button size="sm" variant="ghost" onClick={() => setAllTurns((x) => !x)}>{allTurns ? 'Ver menos' : `Ver todos (${turns.length})`}</Button></div>}
          </div>
        )}
      </Card>

      {rightForm && <WaterRightForm id={rightForm.id} onClose={() => setRightForm(null)} />}
      {canonForm && <CanonForm waterRightId={canonForm.waterRightId} onClose={() => setCanonForm(null)} />}
      {turn && <TurnForm plotId={turn.plotId} onClose={() => setTurn(null)} />}
      {pay && (
        <QuickPayment title="Pagar canon de riego" type="egreso" currency={pay.c.currency} suggested={pay.balance} link={{ kind: 'canon', id: pay.c.id }}
          description={`Canon de riego · ${rightName(pay.c.waterRightId)} · ${pay.c.period}`} category={{ match: /riego|canon/i, name: 'Canon de riego' }} onClose={() => setPay(null)} />
      )}
    </div>
  )
}
