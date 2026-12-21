import { useMemo, useState } from 'react'
import { FlaskConical, Wallet, History, PackagePlus, Pencil, Plus, Scale, Trash2 } from 'lucide-react'
import { useStore } from '@/data/store'
import { INPUT_KINDS, type InputMove } from '@/data/types'
import { Badge, Button, Card, Drawer, EmptyState, FilterSelect, Metric, PageHeader, SearchInput, useConfirm, useToast } from '@/components/ui'
import { InputCountForm, InputForm, InputPurchaseForm } from '@/components/forms/fieldwork'
import { QuickPayment } from '@/components/forms/QuickPayment'
import { consumptionARS, inputBalance, INPUT_CATEGORY, INPUT_EXPENSE, INPUT_UNIT_SHORT, inputRows } from '@/lib/fieldwork'
import { formatMoney } from '@/lib/currency'
import { date, money } from '@/lib/format'
import { cn, matches } from '@/lib/utils'
import { useUndoableTransact } from '@/lib/useUndo'
import { releaseLinks } from '@/lib/onaccount'
import { useParamOnce } from '@/lib/useParamOnce'

const nf = (n: number) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 }).format(n)

/** Insumos: stock, costo promedio, compras y consumos en las labores. */
export function Insumos() {
  const { db } = useStore()
  const toast = useToast()
  const undoTransact = useUndoableTransact()
  const confirm = useConfirm()
  const current = db.campaigns.find((c) => c.status === 'En curso') ?? db.campaigns.at(-1)
  const [kind, setKind] = useState('')
  const [q, setQ] = useState('')
  const [form, setForm] = useState<{ k: 'input'; id?: string } | { k: 'buy'; inputId?: string } | { k: 'count'; inputId: string } | null>(null)
  const [hist, setHist] = useState<string | null>(null)
  const pagar = useParamOnce('pagar')
  // Desde la agenda: abre el pago de esa compra si todavía debe algo.
  const [pay, setPay] = useState<{ m: InputMove; balance: number } | null>(() => {
    const m = pagar ? db.inputMoves.find((x) => x.id === pagar) : undefined
    const b = m ? inputBalance(db, m).balance : 0
    return m && b > 0.5 ? { m, balance: b } : null
  })
  const rows = useMemo(() => inputRows(db, current?.id), [db, current?.id])
  const byId = new Map(rows.map((r) => [r.id, r]))
  const list = db.inputs.filter((i) => (!kind || i.kind === kind) && matches(q, i.name, i.kind, i.notes)).sort((a, b) => INPUT_KINDS.indexOf(a.kind) - INPUT_KINDS.indexOf(b.kind) || a.name.localeCompare(b.name))
  const paidOf = (m: InputMove) => inputBalance(db, m).paid
  const unpaid = db.inputMoves.filter((m) => inputBalance(db, m).balance > 0)
  const curLots = new Set(db.lots.filter((l) => l.campaignId === current?.id).map((l) => l.id))
  const usedValue = db.inputMoves.filter((m) => m.qty < 0 && m.lotId && curLots.has(m.lotId)).reduce((s, m) => s + consumptionARS(db, m), 0)
  const value = rows.reduce((s, r) => s + r.value, 0)
  const low = rows.filter((r) => r.low).length

  const delInput = async (id: string) => {
    const i = db.inputs.find((x) => x.id === id)!
    if (db.inputMoves.some((m) => m.inputId === id)) return toast({ tone: 'warning', title: 'El insumo tiene movimientos', description: 'No se puede borrar porque ya se compró o se usó.' })
    if (await confirm({ title: 'Eliminar insumo', description: i.name, danger: true, confirmLabel: 'Eliminar' })) undoTransact((d) => { d.inputs = d.inputs.filter((x) => x.id !== id) }, 'Insumo eliminado')
  }
  const delMove = async (m: InputMove) => {
    if (m.taskId) return toast({ tone: 'info', title: 'Es un consumo de una labor', description: 'Editalo o borralo desde Labores.' })
    const sup = m.supplierId ? db.suppliers.find((x) => x.id === m.supplierId) : undefined
    if (await confirm({ title: 'Eliminar movimiento', description: `${m.qty > 0 ? 'Entrada' : 'Salida'} de ${nf(Math.abs(m.qty))} del ${date(m.date)}. ${sup ? `Si tenía un pago, queda como anticipo a ${sup.name}, para imputarlo a otra compra.` : 'Si tenía un pago, queda en Finanzas sin vínculo.'}`, danger: true, confirmLabel: 'Eliminar' })) {
      undoTransact((d) => {
        d.inputMoves = d.inputMoves.filter((x) => x.id !== m.id)
        releaseLinks(d, 'input', m.id, sup?.id)
      }, 'Movimiento eliminado')
    }
  }
  const open = db.inputs.find((i) => i.id === hist)

  return (
    <div>
      <PageHeader eyebrow={<><FlaskConical className="size-3.5" /> Producción</>} title="Insumos"
        description="Semillas, fertilizantes, fitosanitarios y combustible: lo que hay, cuánto costó y en qué lote se usó."
        actions={<><Button icon={<Plus className="size-4" />} onClick={() => setForm({ k: 'input' })}>Nuevo insumo</Button><Button variant="primary" icon={<PackagePlus className="size-4" />} onClick={() => setForm({ k: 'buy' })} disabled={!db.inputs.length}>Registrar compra</Button></>} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <Metric label="Valor del stock" value={money(value)} sub="a costo promedio" />
        <Metric label={`Usado en ${current?.name ?? 'la campaña'}`} value={money(usedValue)} />
        <Metric label="Bajo el mínimo" value={low} tone={low ? 'negative' : undefined} />
        <Metric label="Compras sin pago" value={unpaid.length} sub={unpaid.length ? 'Pagalas desde el historial' : undefined} />
      </div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <FilterSelect label="Tipo" value={kind} onChange={setKind} options={[{ value: '', label: 'Todos los tipos' }, ...INPUT_KINDS.map((k) => ({ value: k, label: k }))]} />
        <SearchInput value={q} onChange={setQ} placeholder="Buscar insumo…" className="w-full sm:w-60" />
      </div>
      {list.length === 0 ? (
        <Card className="py-14"><EmptyState icon={<FlaskConical />} title="No hay insumos" description="Cargá las semillas, fertilizantes y fitosanitarios que usás." action={<Button variant="primary" onClick={() => setForm({ k: 'input' })}>Nuevo insumo</Button>} /></Card>
      ) : (
        <Card className="overflow-x-auto">
          <ul className="md:hidden divide-y divide-line/60">
            {list.map((i) => {
              const r = byId.get(i.id)!
              const u = INPUT_UNIT_SHORT[i.unit]
              return (
                <li key={i.id} className="px-4 py-3.5">
                  <button className="w-full flex items-start justify-between gap-3 text-left cursor-pointer" onClick={() => setHist(i.id)}>
                    <span className="min-w-0">
                      <span className="block font-medium text-[14px] text-ink">{i.name}</span>
                      <span className="block text-[12px] text-muted">{INPUT_CATEGORY[i.kind]}{r.avgCost ? ` · ${money(r.avgCost)}/${u}` : ''}</span>
                    </span>
                    <span className="text-right shrink-0 tabular">
                      <span className={cn('block text-[14px] font-semibold', r.low ? 'text-negative' : 'text-ink')}>{nf(r.stock)} {u}</span>
                      <span className={cn('block text-[12px]', r.low ? 'text-negative' : 'text-muted')}>{r.low ? `mín. ${nf(i.minStock)} ${u}` : money(r.value)}</span>
                    </span>
                  </button>
                  <div className="mt-2 flex items-center gap-1 -ml-2">
                    <Button size="sm" variant="ghost" icon={<PackagePlus className="size-3.5" />} onClick={() => setForm({ k: 'buy', inputId: i.id })}>Compra</Button>
                    <Button size="sm" variant="ghost" icon={<Scale className="size-3.5" />} onClick={() => setForm({ k: 'count', inputId: i.id })}>Recuento</Button>
                    <span className="flex-1" />
                    <Button size="icon-sm" variant="ghost" aria-label={`Editar ${i.name}`} onClick={() => setForm({ k: 'input', id: i.id })}><Pencil className="size-3.5" /></Button>
                    <Button size="icon-sm" variant="ghost" aria-label={`Eliminar ${i.name}`} onClick={() => delInput(i.id)}><Trash2 className="size-3.5" /></Button>
                  </div>
                </li>
              )
            })}
          </ul>
          <table className="hidden md:table w-full text-[13px] min-w-[640px]">
            <thead><tr className="bg-subtle text-[12px] text-muted">
              <th className="text-left font-medium px-4 py-2.5">Insumo</th>
              <th className="text-right font-medium px-4 py-2.5">Stock</th>
              <th className="text-right font-medium px-4 py-2.5">Costo prom.</th>
              <th className="text-right font-medium px-4 py-2.5">Valor</th>
              <th className="text-right font-medium px-4 py-2.5 hidden md:table-cell">Usado en la campaña</th>
              <th><span className="sr-only">Acciones</span></th>
            </tr></thead>
            <tbody>
              {list.map((i) => {
                const r = byId.get(i.id)!
                const u = INPUT_UNIT_SHORT[i.unit]
                return (
                  <tr key={i.id} className="border-t border-line/60">
                    <td className="px-4 py-2.5"><button className="text-left cursor-pointer" onClick={() => setHist(i.id)}><div className="font-medium text-ink hover:underline">{i.name}</div><div className="text-[12px] text-muted">{i.kind} · {INPUT_CATEGORY[i.kind]}</div></button></td>
                    <td className="px-4 py-2.5 text-right tabular whitespace-nowrap"><span className={cn(r.low && 'text-negative font-semibold')}>{nf(r.stock)} {u}</span>{i.minStock > 0 && <div className="text-[11.5px] text-muted">mín. {nf(i.minStock)}</div>}</td>
                    <td className="px-4 py-2.5 text-right tabular whitespace-nowrap">{r.avgCost ? `${money(r.avgCost)}/${u}` : '—'}</td>
                    <td className="px-4 py-2.5 text-right tabular">{money(r.value)}</td>
                    <td className="px-4 py-2.5 text-right tabular hidden md:table-cell">{r.usedCampaign ? `${nf(r.usedCampaign)} ${u}` : '—'}</td>
                    <td className="px-2 py-2.5 whitespace-nowrap text-right">
                      <Button size="sm" variant="ghost" icon={<PackagePlus className="size-3.5" />} onClick={() => setForm({ k: 'buy', inputId: i.id })}>Compra</Button>
                      <Button size="icon-sm" variant="ghost" aria-label={`Recuento de ${i.name}`} onClick={() => setForm({ k: 'count', inputId: i.id })}><Scale className="size-3.5" /></Button>
                      <Button size="icon-sm" variant="ghost" aria-label={`Movimientos de ${i.name}`} onClick={() => setHist(i.id)}><History className="size-3.5" /></Button>
                      <Button size="icon-sm" variant="ghost" aria-label={`Editar ${i.name}`} onClick={() => setForm({ k: 'input', id: i.id })}><Pencil className="size-3.5" /></Button>
                      <Button size="icon-sm" variant="ghost" aria-label={`Eliminar ${i.name}`} onClick={() => delInput(i.id)}><Trash2 className="size-3.5" /></Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Card>
      )}

      {open && (
        <Drawer open onClose={() => setHist(null)} title={open.name} subtitle={`${open.kind} · stock ${nf(byId.get(open.id)?.stock ?? 0)} ${INPUT_UNIT_SHORT[open.unit]} · costo promedio ${money(byId.get(open.id)?.avgCost ?? 0)}`}
          actions={<Button size="sm" icon={<PackagePlus className="size-3.5" />} onClick={() => setForm({ k: 'buy', inputId: open.id })}>Compra</Button>}>
          <Card className="divide-y divide-line/60">
            {db.inputMoves.filter((m) => m.inputId === open.id).sort((a, b) => b.date.localeCompare(a.date)).map((m) => {
              const lot = db.lots.find((l) => l.id === m.lotId)
              const task = db.fieldTasks.find((t) => t.id === m.taskId)
              const paid = m.qty > 0 && m.unitCost ? paidOf(m) : 0
              const due = m.qty > 0 && m.unitCost ? m.qty * m.unitCost : 0
              return (
                <div key={m.id} className="px-4 py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2"><span className="text-[12.5px] tabular text-muted">{date(m.date)}</span><Badge tone={m.qty > 0 ? (m.unitCost ? 'positive' : 'neutral') : 'warning'}>{m.qty > 0 ? (m.unitCost ? 'Compra' : 'Ajuste') : m.taskId ? 'Consumo' : 'Ajuste'}</Badge>{due > 0 && due - paid > 1 && <Badge tone="negative" dot>Sin pagar</Badge>}</div>
                    <div className="text-[13px] text-ink mt-0.5">
                      {task ? `${task.kind} · ${db.fields.find((f) => f.id === lot?.fieldId)?.name ?? ''} ${lot?.name ?? ''}` : m.supplierId ? db.suppliers.find((s) => s.id === m.supplierId)?.name : m.notes}
                    </div>
                    {m.unitCost !== undefined && <div className="text-[12px] text-muted">{formatMoney(m.unitCost, m.currency)}/{INPUT_UNIT_SHORT[open.unit]} · total {formatMoney(due, m.currency)}{paid > 0 && due - paid > 1 ? ` · pagado ${formatMoney(paid, m.currency)}` : ''}</div>}
                    {m.qty < 0 && <div className="text-[12px] text-muted">Costo imputado: {money(consumptionARS(db, m))}</div>}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className={cn('tabular text-[13.5px] font-medium', m.qty > 0 ? 'text-positive' : 'text-ink')}>{m.qty > 0 ? '+' : ''}{nf(m.qty)} {INPUT_UNIT_SHORT[open.unit]}</span>
                    {due > 0 && due - paid > 1 && <Button size="sm" variant="primary" icon={<Wallet className="size-3.5" />} onClick={() => setPay({ m, balance: due - paid })}>Pagar</Button>}
                    {!m.taskId && <Button size="icon-sm" variant="ghost" aria-label="Eliminar movimiento" onClick={() => delMove(m)}><Trash2 className="size-3.5" /></Button>}
                  </div>
                </div>
              )
            })}
            {!db.inputMoves.some((m) => m.inputId === open.id) && <p className="px-4 py-6 text-[13px] text-muted">Todavía no hay movimientos.</p>}
          </Card>
        </Drawer>
      )}
      {form?.k === 'input' && <InputForm id={form.id} onClose={() => setForm(null)} />}
      {form?.k === 'buy' && <InputPurchaseForm inputId={form.inputId} onClose={() => setForm(null)} />}
      {form?.k === 'count' && <InputCountForm inputId={form.inputId} onClose={() => setForm(null)} />}
      {pay && (() => {
        const i = db.inputs.find((x) => x.id === pay.m.inputId)!
        return <QuickPayment title="Pagar compra de insumo" type="egreso" currency={pay.m.currency} suggested={pay.balance} link={{ kind: 'input', id: pay.m.id }}
          description={`${i.name} ${nf(pay.m.qty)} ${INPUT_UNIT_SHORT[i.unit]} (${date(pay.m.date)})`} category={{ match: INPUT_EXPENSE[i.kind], name: INPUT_CATEGORY[i.kind] }} partyId={pay.m.supplierId} onClose={() => setPay(null)} />
      })()}
    </div>
  )
}
