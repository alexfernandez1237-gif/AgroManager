import { useCallback, useMemo, useState } from 'react'
import { ClipboardList, Paperclip, Pencil, Plus, Trash2, Wallet } from 'lucide-react'
import { useStore } from '@/data/store'
import { productLabel } from '@/data/selectors'
import { TASK_KINDS, type FieldTask } from '@/data/types'
import { Badge, Button, Card, EmptyState, FilterSelect, Metric, PageHeader, SearchInput, Tabs, useConfirm } from '@/components/ui'
import { TaskForm } from '@/components/forms/fieldwork'
import { QuickPayment } from '@/components/forms/QuickPayment'
import { MediaGallery } from '@/components/media'
import { contractorBalance, CONTRACTOR_CATEGORY, INPUT_UNIT_SHORT, removeTask, taskCost } from '@/lib/fieldwork'
import { date, money, number, plural } from '@/lib/format'
import { matches } from '@/lib/utils'
import { useUndoableTransact } from '@/lib/useUndo'
import { useParamOnce } from '@/lib/useParamOnce'

const nf = (n: number) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 }).format(n)
/** Dosis por hectárea con los decimales que importan: 251 kg/ha, 2,5 kg/ha, 0,25 L/ha. */
const dose = (n: number) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: Math.abs(n) >= 100 ? 0 : Math.abs(n) >= 10 ? 1 : 2 }).format(n)

/** Cuaderno de campo: labores por lote, propias o de contratistas, con los insumos usados y su costo. */
export function Labores() {
  const { db } = useStore()
  const undoTransact = useUndoableTransact()
  const confirm = useConfirm()
  const current = db.campaigns.find((c) => c.status === 'En curso') ?? db.campaigns.at(-1)
  const [campaign, setCampaign] = useState(current?.id ?? '')
  const [lotId, setLotId] = useState('')
  const [kind, setKind] = useState('')
  const [q, setQ] = useState('')
  const [form, setForm] = useState<{ id?: string; lotId?: string } | null>(null)
  const pagar = useParamOnce('pagar')
  // Desde la agenda: abre el pago al contratista si todavía debe algo.
  const [pay, setPay] = useState<{ t: FieldTask; balance: number } | null>(() => {
    const t = pagar ? db.fieldTasks.find((x) => x.id === pagar) : undefined
    const b = t ? contractorBalance(db, t).balance : 0
    return t && b > 0.5 ? { t, balance: b } : null
  })
  const [docs, setDocs] = useState<string | null>(null)

  const lots = db.lots.filter((l) => !campaign || l.campaignId === campaign)
  const name = useCallback((lid: string) => { const l = db.lots.find((x) => x.id === lid); return l ? `${db.fields.find((f) => f.id === l.fieldId)?.name ?? ''} · ${l.name}` : '—' }, [db])
  const rows = useMemo(() => {
    const lotIds = new Set(db.lots.filter((l) => !campaign || l.campaignId === campaign).map((l) => l.id))
    return db.fieldTasks
    .filter((t) => lotIds.has(t.lotId) && (!lotId || t.lotId === lotId) && (!kind || t.kind === kind) && matches(q, t.kind, t.notes, name(t.lotId), db.suppliers.find((s) => s.id === t.contractorId)?.name ?? ''))
    .map((t) => ({ t, cost: taskCost(db, t), bal: contractorBalance(db, t), uses: db.inputMoves.filter((m) => m.taskId === t.id) }))
    .sort((a, b) => b.t.date.localeCompare(a.t.date))
  }, [db, campaign, lotId, kind, q, name])
  const totals = rows.reduce((s, r) => ({ contractor: s.contractor + r.cost.contractor, inputs: s.inputs + r.cost.inputs, owed: s.owed + (r.bal.balance > 0.5 ? r.bal.balance * (r.t.currency === 'USD' ? r.t.fxRate ?? 0 : 1) : 0) }), { contractor: 0, inputs: 0, owed: 0 })
  const ha = lots.reduce((s, l) => s + l.hectares, 0)

  const del = async (t: FieldTask) => {
    const paid = contractorBalance(db, t).paid > 0
    if (!(await confirm({ title: 'Eliminar labor', description: <>{t.kind} del {date(t.date)} en <b>{name(t.lotId)}</b>. Los insumos vuelven al stock.{paid && (t.contractorId ? ' Los pagos al contratista quedan como anticipo, para imputarlos a otra operación.' : ' Los pagos quedan en Finanzas sin vínculo.')}</>, danger: true, confirmLabel: 'Eliminar' }))) return
    undoTransact((d) => removeTask(d, t.id), 'Labor eliminada', 'Los insumos volvieron al stock.')
  }

  return (
    <div>
      <PageHeader eyebrow={<><ClipboardList className="size-3.5" /> Producción</>} title="Labores"
        description="Cuaderno de campo: qué se hizo en cada lote, quién lo hizo y qué insumos se usaron. El costo se imputa al lote."
        actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setForm({ lotId: lotId || undefined })}>Registrar labor</Button>} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <Metric label="Labores" value={rows.length} sub={`${number(ha)} ha en ${plural(lots.length, 'lote', 'lotes')}`} />
        <Metric label="Insumos aplicados" value={money(totals.inputs)} sub={ha ? `${money(totals.inputs / ha)}/ha` : undefined} />
        <Metric label="Contratistas" value={money(totals.contractor)} sub={ha ? `${money(totals.contractor / ha)}/ha` : undefined} />
        <Metric label="Saldo a contratistas" value={money(totals.owed)} tone={totals.owed > 0.5 ? 'negative' : undefined} />
      </div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Tabs value={campaign} onChange={(v) => { setCampaign(v); setLotId('') }} items={[...db.campaigns.map((c) => ({ value: c.id, label: c.name })), { value: '', label: 'Todas' }]} />
        <FilterSelect label="Lote" value={lotId} onChange={setLotId} options={[{ value: '', label: 'Todos los lotes' }, ...lots.map((l) => ({ value: l.id, label: `${name(l.id)} — ${productLabel(db.products.find((p) => p.id === l.productId))}` }))]} />
        <FilterSelect label="Labor" value={kind} onChange={setKind} options={[{ value: '', label: 'Todas las labores' }, ...TASK_KINDS.map((k) => ({ value: k, label: k }))]} />
        <SearchInput value={q} onChange={setQ} placeholder="Buscar labor, contratista…" className="w-full sm:w-60" />
      </div>

      {rows.length === 0 ? (
        <Card className="py-14"><EmptyState icon={<ClipboardList />} title="No hay labores" description="Registrá siembras, fertilizaciones, pulverizaciones y trabajos de contratistas." action={<Button variant="primary" onClick={() => setForm({})}>Registrar labor</Button>} /></Card>
      ) : (
        <Card className="divide-y divide-line/60">
          {rows.map(({ t, cost, bal, uses }) => {
            const lot = db.lots.find((l) => l.id === t.lotId)
            const contractor = db.suppliers.find((s) => s.id === t.contractorId)
            return (
              <div key={t.id} className="px-4 sm:px-5 py-3.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[12.5px] tabular text-muted">{date(t.date)}</span>
                      <Badge tone={t.kind === 'Siembra' || t.kind === 'Trasplante' ? 'positive' : t.kind === 'Pulverización' ? 'warning' : t.kind === 'Cosecha' ? 'info' : 'neutral'}>{t.kind}</Badge>
                      {t.mode === 'contratista' ? <Badge tone="info">{contractor?.name ?? 'Contratista'}</Badge> : <span className="text-[12px] text-muted">Propio</span>}
                      {bal.balance > 0.5 && <Badge tone="negative" dot>Sin pagar</Badge>}
                    </div>
                    <div className="text-[14px] font-medium text-ink mt-1">{name(t.lotId)} <span className="text-muted font-normal">· {productLabel(db.products.find((p) => p.id === lot?.productId))} · <span className="whitespace-nowrap">{number(t.hectares)} ha</span></span></div>
                    {uses.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {uses.map((m) => { const i = db.inputs.find((x) => x.id === m.inputId); return <span key={m.id} className="text-[11.5px] px-2 py-0.5 rounded-full border border-line text-ink-2">{i?.name ?? 'Insumo'}: {nf(-m.qty)} {INPUT_UNIT_SHORT[i?.unit ?? 'kg']}{t.hectares ? ` (${dose(-m.qty / t.hectares)} ${INPUT_UNIT_SHORT[i?.unit ?? 'kg']}/ha)` : ''}</span> })}
                      </div>
                    )}
                    {t.notes && <p className="text-[12.5px] text-muted mt-1">{t.notes}</p>}
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5 max-sm:w-full">
                    <div className="text-right mr-1 max-sm:mr-auto max-sm:text-left">
                      <div className="text-[14px] font-semibold tabular text-ink">{money(cost.total)}</div>
                      <div className="text-[11.5px] text-muted">{t.hectares ? `${money(cost.total / t.hectares)}/ha` : ''}</div>
                    </div>
                    {bal.balance > 0.5 && <Button size="sm" variant="primary" icon={<Wallet className="size-3.5" />} onClick={() => setPay({ t, balance: bal.balance })}>Pagar</Button>}
                    <Button size="icon-sm" variant="ghost" aria-label="Adjuntos" onClick={() => setDocs(docs === t.id ? null : t.id)}><Paperclip className="size-3.5" /></Button>
                    <Button size="icon-sm" variant="ghost" aria-label="Editar labor" onClick={() => setForm({ id: t.id })}><Pencil className="size-3.5" /></Button>
                    <Button size="icon-sm" variant="ghost" aria-label="Eliminar labor" onClick={() => del(t)}><Trash2 className="size-3.5" /></Button>
                  </div>
                </div>
                {docs === t.id && <div className="mt-3"><MediaGallery kind="task" refId={t.id} title="Fotos y documentos" hint="Receta agronómica, remito del contratista, fotos del lote." accept="image/*,application/pdf" cols={3} emptyText="Sin archivos." /></div>}
              </div>
            )
          })}
        </Card>
      )}
      {form && <TaskForm id={form.id} lotId={form.lotId} onClose={() => setForm(null)} />}
      {pay && (
        <QuickPayment title="Pagar al contratista" type="egreso" currency={pay.t.currency} suggested={pay.balance} link={{ kind: 'task', id: pay.t.id }}
          description={`${pay.t.kind} — ${name(pay.t.lotId)} (${db.suppliers.find((s) => s.id === pay.t.contractorId)?.name ?? 'contratista'})`}
          category={{ match: /labores contratadas/i, name: CONTRACTOR_CATEGORY }} partyId={pay.t.contractorId} onClose={() => setPay(null)} />
      )}
    </div>
  )
}
