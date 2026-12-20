import { useState } from 'react'
import { ArrowRightLeft, ClipboardList, FlaskConical, PackageMinus, PackagePlus, Plus, Scale, Trash2, Warehouse } from 'lucide-react'
import { useStore } from '@/data/store'
import { applyCredits, onAccountOf } from '@/lib/commercial'
import { mvARS, nextNo, productLabel, stockLevels } from '@/data/selectors'
import { INPUT_KINDS, TASK_KINDS, type Currency, type FieldStockFormat, type FieldTask, type InputKind, type InputUnit, type TaskKind, type UnitKey } from '@/data/types'
import { Button, Checkbox, Field, Input, Modal, NumberInput, Select, Textarea, useConfirm, useToast } from '@/components/ui'
import { CurrencyFields, QtyField, unitWeight } from './trade-inputs'
import { ensureCategory } from './QuickPayment'
import { useOverdraftGuard } from './guards'
import { NeedsFirst } from './shared'
import { useForm, num, positive, required } from '@/lib/useForm'
import { contractorBalance, doseCheck, inputBalance, INPUT_CATEGORY, INPUT_EXPENSE, INPUT_UNIT_SHORT, inputAvgCost, inputStock, saveTask, StockError, transferStock, usualDose } from '@/lib/fieldwork'
import { formatMoney, suggestedRate, validateRate } from '@/lib/currency'
import { kg as fmtKg, money } from '@/lib/format'
import { uid } from '@/lib/utils'

const footer = (onClose: () => void, save: () => void, label: string) => <><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save}>{label}</Button></>
const nf = (n: number) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 }).format(n)

/** Dosis como la escribiría una persona: 249,68 → 250; 4,37 → 4,4; 0,834 → 0,83. */
const roundDose = (d: number) => (d >= 10 ? Math.round(d) : d >= 1 ? Math.round(d * 10) / 10 : Math.round(d * 100) / 100)

type Use = { key: string; inputId: string; dose: number | ''; total: number | '' }

/** Labor del cuaderno de campo: qué se hizo, en qué lote, quién (propio o contratista) y qué insumos se usaron. */
export function TaskForm(props: { id?: string; lotId?: string; contractorId?: string; onClose: () => void }) {
  const { db } = useStore()
  if (!props.id && !db.lots.length) return <NeedsFirst title="Registrar labor" icon={<ClipboardList className="size-4.5" />} onClose={props.onClose} to="/produccion/campos" action="Cargar campos y lotes"
    text="Las labores se registran por lote (siembra, riego, pulverización…) y su costo se imputa al lote. Primero cargá el campo y sus lotes." />
  return <TaskFormInner {...props} />
}

function TaskFormInner({ id, lotId, contractorId, onClose }: { id?: string; lotId?: string; contractorId?: string; onClose: () => void }) {
  const { db, today, transact } = useStore()
  const toast = useToast()
  const confirm = useConfirm()
  const ex = db.fieldTasks.find((t) => t.id === id)
  const current = db.campaigns.find((c) => c.status === 'En curso') ?? db.campaigns.at(-1)
  const lots = [...db.lots].sort((a, b) => (a.campaignId === current?.id ? -1 : 0) - (b.campaignId === current?.id ? -1 : 0))
  const firstLot = db.lots.find((l) => l.id === (ex?.lotId ?? lotId)) ?? lots[0]
  const contractors = [...db.suppliers].sort((a, b) => Number(/contrat/i.test(b.type)) - Number(/contrat/i.test(a.type)))
  const f = useForm({
    lotId: firstLot?.id ?? '', date: ex?.date ?? today, kind: ex?.kind ?? ('Pulverización' as TaskKind), mode: ex?.mode ?? ((contractorId ? 'contratista' : 'propio') as FieldTask['mode']),
    contractorId: ex?.contractorId ?? contractorId ?? contractors[0]?.id ?? '', hectares: (ex?.hectares ?? firstLot?.hectares ?? '') as number | '', costPerHa: (ex?.costPerHa || '') as number | '',
    currency: ex?.currency ?? ('ARS' as Currency), fxRate: (ex?.fxRate ?? '') as number | '', notes: ex?.notes ?? '', updateLot: false, useCredits: true,
  })
  const v = f.values
  const lot = db.lots.find((l) => l.id === v.lotId)
  const prevUses = ex ? db.inputMoves.filter((m) => m.taskId === ex.id) : []
  const [uses, setUses] = useState<Use[]>(() => prevUses.map((m) => ({ key: m.id, inputId: m.inputId, total: -m.qty, dose: ex?.hectares ? Math.round((-m.qty / ex.hectares) * 1000) / 1000 : '' })))
  const ha = num(v.hectares)
  const setUse = (key: string, patch: Partial<Use>) => setUses((l) => l.map((u) => {
    if (u.key !== key) return u
    const n = { ...u, ...patch }
    if ('dose' in patch) n.total = patch.dose === '' || !ha ? '' : Math.round(num(patch.dose) * ha * 100) / 100
    if ('total' in patch) n.dose = patch.total === '' || !ha ? '' : Math.round((num(patch.total) / ha) * 1000) / 1000
    return n
  }))
  const onLot = (lid: string) => { f.set('lotId', lid); const l = db.lots.find((x) => x.id === lid); if (l) { f.set('hectares', l.hectares); f.set('updateLot', false) } }
  const own = (inputId: string) => -prevUses.filter((m) => m.inputId === inputId).reduce((s, m) => s + m.qty, 0)
  const inputsCost = uses.reduce((s, u) => s + num(u.total) * inputAvgCost(db, u.inputId, v.date), 0)
  const contractor = v.mode === 'contratista' ? ha * num(v.costPerHa) : 0
  // Lo que el contratista tiene a cuenta (anticipos sin imputar), en pesos: se ofrece imputarlo a la labor nueva.
  const credit = !ex && v.mode === 'contratista' && v.contractorId ? onAccountOf(db, v.contractorId).filter((m) => m.type === 'egreso').reduce((t, m) => t + mvARS(m), 0) : 0
  const sowingUpdate = (v.kind === 'Siembra' || v.kind === 'Trasplante') && lot && (!lot.sowingDate || lot.status === 'En preparación')

  const pickInput = (key: string, inputId: string) => {
    const u = uses.find((x) => x.key === key)
    const usual = inputId ? usualDose(db, inputId, ex?.id) : undefined
    setUse(key, u && u.dose === '' && u.total === '' && usual ? { inputId, dose: roundDose(usual) } : { inputId })
  }

  const save = async () => {
    const ok = f.validate({
      lotId: required('El lote'), date: required('La fecha'),
      hectares: (x) => positive('La superficie')(x) || (lot && num(x) > lot.hectares + 0.001 ? `El lote tiene ${lot.hectares} ha` : undefined),
      costPerHa: (x) => (v.mode === 'contratista' ? positive('El precio por hectárea')(x) : undefined),
      fxRate: (x) => (v.mode === 'contratista' && v.currency === 'USD' ? validateRate(x === '' ? '' : Number(x)) : undefined),
    })
    if (!ok || !lot) return
    if (uses.some((u) => !u.inputId || !(num(u.total) > 0))) return toast({ tone: 'warning', title: 'Revisá los insumos', description: 'Cada insumo necesita una cantidad mayor a cero.' })
    for (const u of uses) {
      const chk = doseCheck(db, u.inputId, num(u.total) / ha, ex?.id)
      if (!chk) continue
      const inp = db.inputs.find((i) => i.id === u.inputId)
      const unit = INPUT_UNIT_SHORT[inp?.unit ?? 'kg']
      const times = chk.ratio >= 1 ? `${nf(Math.round(chk.ratio))} veces más alta` : `${nf(Math.round(1 / chk.ratio))} veces más baja`
      const go = await confirm({
        title: `La dosis de ${inp?.name ?? 'insumo'} es ${times} de lo habitual`,
        description: `Cargaste ${nf(num(u.total) / ha)} ${unit}/ha (${nf(num(u.total))} ${unit} en ${nf(ha)} ha). En las últimas labores se usó ${nf(chk.usual)} ${unit}/ha. ¿Registrar igual?`,
        confirmLabel: 'Registrar igual',
      })
      if (!go) return
    }
    // Al editar: lo que se le debe al contratista no puede quedar por debajo de lo ya pagado.
    if (ex?.mode === 'contratista' && v.mode === 'contratista' && v.currency === ex.currency) {
      const paid = contractorBalance(db, ex).paid
      if (contractor < paid - 1) return toast({ tone: 'error', title: 'El total no puede ser menor a lo ya pagado', description: `Pagado: ${formatMoney(paid, ex.currency)}` })
    }
    // Una labor de contratista con pagos que pasa a ser propia: los pagos quedan a cuenta del contratista.
    if (ex?.mode === 'contratista' && v.mode !== 'contratista') {
      const paid = contractorBalance(db, ex).paid
      if (paid > 0.5) {
        const who = db.suppliers.find((s) => s.id === ex.contractorId)?.name ?? 'el contratista'
        const go = await confirm({ title: 'La labor ya tiene pagos', description: `Se le pagaron ${money(paid)} a ${who}. Si la labor pasa a ser propia, ese dinero queda a cuenta de ${who}, como saldo a favor.`, confirmLabel: 'Guardar igual' })
        if (!go) return
      }
    }
    const task: FieldTask = {
      id: ex?.id ?? uid('ft-'), lotId: lot.id, date: v.date, kind: v.kind, mode: v.mode, contractorId: v.mode === 'contratista' ? v.contractorId : undefined,
      hectares: ha, costPerHa: v.mode === 'contratista' ? num(v.costPerHa) : 0, currency: v.currency, fxRate: v.currency === 'USD' ? num(v.fxRate) : undefined, notes: v.notes.trim(),
    }
    const list = uses.map((u) => ({ inputId: u.inputId, qty: num(u.total) }))
    try { saveTask(structuredClone(db), task, list) } catch (e) {
      if (e instanceof StockError) return toast({ tone: 'error', title: 'Falta stock', description: e.message })
      throw e
    }
    transact((d) => {
      saveTask(d, task, list)
      if (credit > 0.5 && v.useCredits) applyCredits(d, task.id)
      if (v.updateLot && sowingUpdate) { const l = d.lots.find((x) => x.id === lot.id)!; l.sowingDate = v.date; l.status = 'Sembrado' }
    })
    toast({ tone: 'success', title: ex ? 'Labor actualizada' : 'Labor registrada', description: `${v.kind} · ${lot.name} · ${money(contractor + inputsCost)}` })
    onClose()
  }
  return (
    <Modal open onClose={onClose} size="lg" icon={<ClipboardList className="size-4.5" />} title={ex ? 'Editar labor' : 'Registrar labor'}
      description="Queda en el cuaderno de campo del lote. Los insumos salen del stock y su costo se imputa al lote." footer={footer(onClose, save, ex ? 'Guardar' : 'Registrar labor')}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Lote" required error={f.errors.lotId} className="sm:col-span-2">
          <Select value={v.lotId} onChange={(e) => onLot(e.target.value)}>
            {db.campaigns.map((c) => (
              <optgroup key={c.id} label={c.name}>
                {lots.filter((l) => l.campaignId === c.id).map((l) => <option key={l.id} value={l.id}>{db.fields.find((x) => x.id === l.fieldId)?.name} · {l.name} — {productLabel(db.products.find((p) => p.id === l.productId))} ({l.hectares} ha)</option>)}
              </optgroup>
            ))}
          </Select>
        </Field>
        <Field label="Labor"><Select value={v.kind} onChange={(e) => f.set('kind', e.target.value as TaskKind)}>{TASK_KINDS.map((k) => <option key={k}>{k}</option>)}</Select></Field>
        <Field label="Fecha" required error={f.errors.date}><Input type="date" value={v.date} max={today} onChange={(e) => { f.set('date', e.target.value); const r = suggestedRate(db.fxRates, e.target.value); if (r && v.currency === 'USD') f.set('fxRate', r) }} /></Field>
        <Field label="Superficie trabajada" required error={f.errors.hectares}><NumberInput value={v.hectares} onChange={(x) => { f.set('hectares', x); setUses((l) => l.map((u) => ({ ...u, total: u.dose === '' || !num(x) ? u.total : Math.round(num(u.dose) * num(x) * 100) / 100 }))) }} suffix="ha" invalid={!!f.errors.hectares} /></Field>
        <Field label="La hace"><Select value={v.mode} onChange={(e) => f.set('mode', e.target.value as FieldTask['mode'])}><option value="propio">Personal y maquinaria propios</option><option value="contratista">Contratista</option></Select></Field>
        {v.mode === 'contratista' && (
          <>
            <Field label="Contratista"><Select value={v.contractorId} onChange={(e) => f.set('contractorId', e.target.value)}>{contractors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
            <Field label="Precio por hectárea" required error={f.errors.costPerHa} hint={contractor > 0 ? `Total: ${formatMoney(contractor, v.currency)}` : undefined}><NumberInput value={v.costPerHa} onChange={(x) => f.set('costPerHa', x)} prefix={v.currency === 'USD' ? 'US$' : '$'} invalid={!!f.errors.costPerHa} /></Field>
            <CurrencyFields currency={v.currency} onCurrency={(c) => f.set('currency', c)} fxRate={v.fxRate} onFxRate={(x) => f.set('fxRate', x)} rates={db.fxRates} date={v.date} error={f.errors.fxRate} />
            {credit > 0.5 && (
              <label className="sm:col-span-2 flex items-start gap-2 text-[12.5px] text-ink-2 cursor-pointer">
                <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={v.useCredits} onChange={(e) => f.set('useCredits', e.target.checked)} />
                <span>Imputar lo que se le adelantó al contratista: <b className="tabular">{money(credit)}</b> a cuenta.{v.currency === 'ARS' && contractor > 0 && credit > contractor + 0.5 ? ` Se usan ${money(contractor)}; el resto sigue a cuenta.` : ''}</span>
              </label>
            )}
          </>
        )}
        <div className="sm:col-span-2 rounded-xl border border-line p-3">
          <div className="flex items-center justify-between mb-2"><span className="text-[13px] font-medium text-ink-2">Insumos usados</span>{inputsCost > 0 && <span className="text-[12.5px] text-muted">Costo: <b className="text-ink">{money(inputsCost)}</b></span>}</div>
          {uses.length === 0 && <p className="text-[12.5px] text-muted mb-2">Sin insumos (p. ej. una labor de preparación).</p>}
          <div className="flex flex-col gap-2">
            {uses.map((u) => {
              const inp = db.inputs.find((i) => i.id === u.inputId)
              const unit = INPUT_UNIT_SHORT[inp?.unit ?? 'kg']
              const avail = u.inputId ? inputStock(db, u.inputId) + own(u.inputId) : 0
              return (
                <div key={u.key} className="grid grid-cols-[1fr_1fr_auto] sm:grid-cols-[1fr_120px_130px_auto] gap-2 items-start">
                  <div className="col-span-2 sm:col-span-1 min-w-0">
                    <Select value={u.inputId} onChange={(e) => pickInput(u.key, e.target.value)} aria-label="Insumo">
                      <option value="">Elegí un insumo</option>
                      {INPUT_KINDS.map((k) => { const l = db.inputs.filter((i) => i.kind === k); return l.length ? <optgroup key={k} label={k}>{l.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</optgroup> : null })}
                    </Select>
                    {inp && <div className={`text-[11.5px] mt-0.5 ${num(u.total) > avail + 0.0005 ? 'text-negative' : 'text-muted'}`}>Disponible: {nf(avail)} {unit}</div>}
                  </div>
                  <Button size="icon-sm" variant="ghost" className="sm:order-last mt-1" aria-label="Quitar insumo" onClick={() => setUses((l) => l.filter((x) => x.key !== u.key))}><Trash2 className="size-3.5" /></Button>
                  <NumberInput aria-label={`Dosis por hectárea${inp ? ` · ${inp.name}` : ''}`} value={u.dose} onChange={(x) => setUse(u.key, { dose: x })} suffix={`${unit}/ha`} placeholder="Dosis" />
                  <NumberInput aria-label={`Total${inp ? ` · ${inp.name}` : ''}`} value={u.total} onChange={(x) => setUse(u.key, { total: x })} suffix={unit} placeholder="Total" />
                </div>
              )
            })}
          </div>
          <Button size="sm" variant="ghost" className="mt-2" icon={<Plus className="size-3.5" />} onClick={() => setUses((l) => [...l, { key: uid('u-'), inputId: '', dose: '', total: '' }])} disabled={db.inputs.length === 0}>Agregar insumo</Button>
          {db.inputs.length === 0 && <p className="text-[12px] text-muted mt-1">Cargá los insumos en Producción → Insumos.</p>}
        </div>
        {sowingUpdate && <div className="sm:col-span-2"><Checkbox checked={v.updateLot} onChange={(x) => f.set('updateLot', x)} label="Marcar el lote como sembrado en esta fecha" description={`${lot?.name} figura ${lot?.sowingDate ? 'en preparación' : 'sin fecha de siembra'}.`} /></div>}
        <Field label="Observaciones" className="sm:col-span-2"><Textarea rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} placeholder="Condiciones, plaga o maleza, receta agronómica, carencia…" /></Field>
      </div>
    </Modal>
  )
}

/** Alta y edición de un insumo. */
export function InputForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const { db, insert, update } = useStore()
  const toast = useToast()
  const ex = db.inputs.find((i) => i.id === id)
  const f = useForm({ name: ex?.name ?? '', kind: ex?.kind ?? ('Fertilizante' as InputKind), unit: ex?.unit ?? ('kg' as InputUnit), minStock: (ex?.minStock ?? '') as number | '', notes: ex?.notes ?? '' })
  const v = f.values
  const save = () => {
    if (!f.validate({ name: (x) => required('El nombre')(String(x).trim()) || (db.inputs.some((i) => i.id !== ex?.id && i.name.trim().toLowerCase() === String(x).trim().toLowerCase()) ? 'Ya hay un insumo con ese nombre' : undefined) })) return
    const data = { name: v.name.trim(), kind: v.kind, unit: v.unit, minStock: num(v.minStock), notes: v.notes.trim() }
    if (ex) update('inputs', ex.id, data)
    else insert('inputs', { ...data, id: uid('in-') })
    toast({ tone: 'success', title: ex ? 'Insumo actualizado' : 'Insumo creado', description: data.name })
    onClose()
  }
  return (
    <Modal open onClose={onClose} size="sm" icon={<FlaskConical className="size-4.5" />} title={ex ? 'Editar insumo' : 'Nuevo insumo'} footer={footer(onClose, save, 'Guardar')}>
      <div className="grid gap-4">
        <Field label="Nombre" required error={f.errors.name}><Input value={v.name} onChange={(e) => f.set('name', e.target.value)} placeholder="Ej.: Urea granulada 46-0-0" invalid={!!f.errors.name} autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tipo" hint={`Rubro de costo: ${INPUT_CATEGORY[v.kind]}`}><Select value={v.kind} onChange={(e) => f.set('kind', e.target.value as InputKind)}>{INPUT_KINDS.map((k) => <option key={k}>{k}</option>)}</Select></Field>
          <Field label="Unidad"><Select value={v.unit} onChange={(e) => f.set('unit', e.target.value as InputUnit)} disabled={!!ex && db.inputMoves.some((m) => m.inputId === ex.id)}><option value="kg">Kilos</option><option value="l">Litros</option><option value="unidad">Unidades</option></Select></Field>
        </div>
        <Field label="Stock mínimo" hint="Avisa en el inicio cuando queda menos."><NumberInput value={v.minStock} onChange={(x) => f.set('minStock', x)} suffix={INPUT_UNIT_SHORT[v.unit]} /></Field>
        <Field label="Observaciones"><Textarea rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} placeholder="Principio activo, carencia, dónde se guarda…" /></Field>
      </div>
    </Modal>
  )
}

/** Compra de un insumo: entra al stock con su costo y, si se paga en el momento, registra el egreso. */
export function InputPurchaseForm({ inputId, onClose }: { inputId?: string; onClose: () => void }) {
  const { db, today, transact } = useStore()
  const toast = useToast()
  const guard = useOverdraftGuard()
  const sup = db.suppliers.filter((s) => /insumo|agro|semill|combust|servicio/i.test(s.type + s.name))
  const f = useForm({
    inputId: inputId ?? db.inputs[0]?.id ?? '', date: today, qty: '' as number | '', unitCost: '' as number | '', currency: 'ARS' as Currency, fxRate: (suggestedRate(db.fxRates, today) ?? '') as number | '',
    supplierId: sup[0]?.id ?? db.suppliers[0]?.id ?? '', pay: true, useCredits: null as boolean | null, accountId: db.accounts.find((a) => a.kind === 'Banco' && a.currency === 'ARS')?.id ?? db.accounts[0]?.id ?? '', receipt: '',
  })
  const v = f.values
  const input = db.inputs.find((i) => i.id === v.inputId)
  const unit = INPUT_UNIT_SHORT[input?.unit ?? 'kg']
  const total = num(v.qty) * num(v.unitCost)
  const acc = db.accounts.find((a) => a.id === v.accountId)
  // Anticipos del proveedor sin imputar (en pesos): se ofrece descontarlos de esta compra.
  const credit = v.supplierId ? onAccountOf(db, v.supplierId).filter((m) => m.type === 'egreso').reduce((t, m) => t + mvARS(m), 0) : 0
  const totalARS = v.currency === 'USD' ? total * (num(v.fxRate) || 1) : total
  // Marcado de entrada solo si es un proveedor de insumos: un anticipo a un productor suele ser para una compra de cebolla.
  const useCredits = v.useCredits ?? sup.some((s) => s.id === v.supplierId)
  const creditUse = credit > 0.5 && useCredits ? Math.min(credit, totalARS) : 0
  const toPay = Math.max(0, total - (v.currency === 'USD' ? creditUse / (num(v.fxRate) || 1) : creditUse))
  const save = async () => {
    const ok = f.validate({
      inputId: required('El insumo'), qty: positive('La cantidad'), unitCost: positive('El precio'),
      fxRate: (x) => (v.currency === 'USD' || (v.pay && acc?.currency !== v.currency) ? validateRate(x === '' ? '' : Number(x)) : undefined),
      accountId: (x) => (v.pay && !x ? 'Elegí la cuenta' : undefined),
    })
    if (!ok || !input) return
    const id = uid('im-')
    const rate = num(v.fxRate) || undefined
    const pays = v.pay && acc && toPay > 0.005
    if (pays && !(await guard(acc.id, acc.currency === v.currency ? toPay : v.currency === 'USD' ? toPay * (rate ?? 1) : toPay / (rate ?? 1)))) return
    transact((d) => {
      d.inputMoves.push({ id, inputId: input.id, date: v.date, qty: num(v.qty), unitCost: num(v.unitCost), currency: v.currency, fxRate: v.currency === 'USD' ? rate : undefined, supplierId: v.supplierId || undefined, notes: 'Compra' })
      if (creditUse > 0) applyCredits(d, id)
      const rest = inputBalance(d, d.inputMoves.find((m) => m.id === id)!).balance
      if (v.pay && acc && rest > 0.005) {
        const amount = acc.currency === v.currency ? rest : v.currency === 'USD' ? rest * (rate ?? 1) : rest / (rate ?? 1)
        d.movements.push({
          id: uid('m-'), number: nextNo(d.movements, 'M-', 5), type: 'egreso', date: v.date, amount: acc.currency === 'USD' ? Math.round(amount * 100) / 100 : Math.round(amount), currency: acc.currency,
          fxRate: rate, categoryId: ensureCategory(d, INPUT_EXPENSE[input.kind], INPUT_CATEGORY[input.kind], 'egreso'), activity: 'Producción propia', accountId: acc.id, method: 'Transferencia',
          description: `${input.name} ${nf(num(v.qty))} ${unit}`, receipt: v.receipt.trim(), notes: '', partyId: v.supplierId || undefined, link: { kind: 'input', id }, createdAt: new Date().toISOString(),
        })
      }
    })
    toast({ tone: 'success', title: 'Compra registrada', description: `${nf(num(v.qty))} ${unit} de ${input.name}${creditUse > 0 ? ` · ${money(creditUse)} del anticipo` : ''}${pays ? ' · pago registrado' : ''}` })
    onClose()
  }
  return (
    <Modal open onClose={onClose} icon={<PackagePlus className="size-4.5" />} title="Compra de insumo" description="Entra al stock con su costo. El costo se pasa a los lotes cuando se usa en una labor." footer={footer(onClose, save, 'Registrar compra')}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Insumo" required error={f.errors.inputId} className="sm:col-span-2"><Select value={v.inputId} onChange={(e) => f.set('inputId', e.target.value)}>{db.inputs.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select></Field>
        <Field label="Cantidad" required error={f.errors.qty}><NumberInput value={v.qty} onChange={(x) => f.set('qty', x)} suffix={unit} invalid={!!f.errors.qty} /></Field>
        <Field label={`Precio por ${unit}`} required error={f.errors.unitCost} hint={total > 0 ? `Total: ${formatMoney(total, v.currency)}` : undefined}><NumberInput value={v.unitCost} onChange={(x) => f.set('unitCost', x)} prefix={v.currency === 'USD' ? 'US$' : '$'} invalid={!!f.errors.unitCost} /></Field>
        <Field label="Fecha"><Input type="date" value={v.date} max={today} onChange={(e) => { f.set('date', e.target.value); const r = suggestedRate(db.fxRates, e.target.value); if (r) f.set('fxRate', r) }} /></Field>
        <Field label="Proveedor"><Select value={v.supplierId} onChange={(e) => { f.set('supplierId', e.target.value); f.set('useCredits', null) }}><option value="">Sin proveedor</option>{db.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
        <CurrencyFields currency={v.currency} onCurrency={(c) => f.set('currency', c)} fxRate={v.fxRate} onFxRate={(x) => f.set('fxRate', x)} rates={db.fxRates} date={v.date} error={f.errors.fxRate} alwaysRate={v.pay && !!acc && acc.currency !== v.currency} />
        {credit > 0.5 && (
          <div className="sm:col-span-2"><Checkbox checked={useCredits} onChange={(x) => f.set('useCredits', x)} label={`Descontar el anticipo al proveedor: ${money(credit)} a cuenta`} description={total > 0 && useCredits ? (credit > totalARS + 0.5 ? `Se usan ${money(creditUse)}; el resto sigue a cuenta.` : `Cubre ${money(creditUse)}; quedan ${formatMoney(toPay, v.currency)} por pagar.`) : useCredits ? 'Lo que se le adelantó se imputa a esta compra.' : 'Marcalo si lo que se le adelantó corresponde a esta compra.'} /></div>
        )}
        {toPay > 0.005 || !total ? <div className="sm:col-span-2"><Checkbox checked={v.pay} onChange={(x) => f.set('pay', x)} label={creditUse > 0 ? 'El resto se pagó en el momento' : 'Se pagó en el momento'} description="Registra el egreso en Finanzas. Si no, lo podés pagar después desde Insumos." /></div> : null}
        {v.pay && (toPay > 0.005 || !total) && (
          <>
            <Field label="Cuenta" error={f.errors.accountId}><Select value={v.accountId} onChange={(e) => f.set('accountId', e.target.value)}>{db.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.currency === 'USD' ? ' (US$)' : ''}</option>)}</Select></Field>
            <Field label="Comprobante"><Input value={v.receipt} onChange={(e) => f.set('receipt', e.target.value)} placeholder="Factura, remito…" /></Field>
          </>
        )}
      </div>
    </Modal>
  )
}

/** Recuento físico: ajusta el stock de un insumo a lo que realmente hay. */
export function InputCountForm({ inputId, onClose }: { inputId: string; onClose: () => void }) {
  const { db, today, insert } = useStore()
  const toast = useToast()
  const input = db.inputs.find((i) => i.id === inputId)
  const stock = inputStock(db, inputId)
  const f = useForm({ real: '' as number | '', date: today, notes: '' })
  const v = f.values
  const unit = INPUT_UNIT_SHORT[input?.unit ?? 'kg']
  const save = () => {
    if (!f.validate({ real: (x) => (x === '' || num(x) < 0 ? 'Poné cuánto hay (puede ser 0)' : undefined) })) return
    const diff = Math.round((num(v.real) - stock) * 1000) / 1000
    if (!diff) { toast({ tone: 'info', title: 'El stock ya coincide' }); onClose(); return }
    insert('inputMoves', { id: uid('ir-'), inputId, date: v.date, qty: diff, currency: 'ARS', notes: `Recuento${v.notes ? `: ${v.notes.trim()}` : ''}` })
    toast({ tone: 'success', title: 'Stock ajustado', description: `${diff > 0 ? '+' : ''}${nf(diff)} ${unit}` })
    onClose()
  }
  return (
    <Modal open onClose={onClose} size="sm" icon={<Scale className="size-4.5" />} title={`Recuento · ${input?.name}`} description={`Según el sistema hay ${nf(stock)} ${unit}.`} footer={footer(onClose, save, 'Ajustar stock')}>
      <div className="grid gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Hay realmente" required error={f.errors.real}><NumberInput value={v.real} onChange={(x) => f.set('real', x)} suffix={unit} invalid={!!f.errors.real} /></Field>
          <Field label="Fecha"><Input type="date" value={v.date} max={today} onChange={(e) => f.set('date', e.target.value)} /></Field>
        </div>
        <Field label="Motivo"><Input value={v.notes} onChange={(e) => f.set('notes', e.target.value)} placeholder="Derrame, vencido, error de carga…" /></Field>
      </div>
    </Modal>
  )
}

/** Ubicación de stock en el campo: una pila, big bags o bolsas al pie del lote. */
export function FieldLocationForm({ fieldId, onClose, onCreated }: { fieldId?: string; onClose: () => void; onCreated?: (id: string) => void }) {
  const { db, insert } = useStore()
  const toast = useToast()
  const f = useForm({ fieldId: fieldId ?? db.fields[0]?.id ?? '', format: 'Pila' as FieldStockFormat, name: '' })
  const v = f.values
  const field = db.fields.find((x) => x.id === v.fieldId)
  const placeholder = `${v.format === 'Pila' ? 'Pila' : v.format} en campo — ${field?.name ?? ''}`
  const save = () => {
    if (!f.validate({ fieldId: required('El establecimiento') })) return
    const id = uid('l-')
    const name = v.name.trim() || placeholder
    insert('locations', { id, name, kind: 'Campo', fieldId: v.fieldId, format: v.format })
    toast({ tone: 'success', title: 'Ubicación creada', description: name })
    onCreated?.(id)
    onClose()
  }
  return (
    <Modal open onClose={onClose} size="sm" icon={<Warehouse className="size-4.5" />} title="Nueva ubicación en campo" description="Donde queda la mercadería cosechada antes de ir al galpón." footer={footer(onClose, save, 'Crear')}>
      <div className="grid gap-4">
        <Field label="Establecimiento"><Select value={v.fieldId} onChange={(e) => f.set('fieldId', e.target.value)}>{db.fields.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
        <Field label="Forma"><Select value={v.format} onChange={(e) => f.set('format', e.target.value as FieldStockFormat)}><option>Pila</option><option>Big bags</option><option>Bolsas</option><option>Granel</option></Select></Field>
        <Field label="Nombre" hint="Si lo dejás vacío se usa el sugerido."><Input value={v.name} onChange={(e) => f.set('name', e.target.value)} placeholder={placeholder} /></Field>
      </div>
    </Modal>
  )
}

/** Merma o descarte de mercadería (pérdida de peso, podredumbre, bolsas rotas…). */
/** Producto con más stock en una ubicación (o el actual si todavía tiene). */
const productAt = (levels: Map<string, number>, products: { id: string }[], loc: string, current?: string) => {
  if (current && (levels.get(`${current}|${loc}`) ?? 0) > 0.5) return current
  const best = products.map((p) => [p.id, levels.get(`${p.id}|${loc}`) ?? 0] as const).sort((a, b) => b[1] - a[1])[0]
  return best && best[1] > 0.5 ? best[0] : current ?? products[0]?.id ?? ''
}

export function ShrinkForm({ locationId, productId, onClose }: { locationId?: string; productId?: string; onClose: () => void }) {
  const { db, today, insert } = useStore()
  const toast = useToast()
  const levels = stockLevels(db)
  const loc0 = locationId ?? db.locations[0]?.id ?? ''
  const f = useForm({ locationId: loc0, productId: productId ?? productAt(levels, db.products, loc0), qty: '' as number | '', unit: 'kg' as UnitKey, kind: 'merma' as 'merma' | 'descarte', reason: '', date: today })
  const v = f.values
  const available = levels.get(`${v.productId}|${v.locationId}`) ?? 0
  const kgs = num(v.qty) * unitWeight(v.unit, db.settings.units)
  const save = () => {
    if (!f.validate({ qty: (x) => positive('La cantidad')(x) || (kgs > available + 0.5 ? `Ahí hay ${fmtKg(Math.max(0, available))}` : undefined) })) return
    insert('adjustments', { id: uid('aj-'), date: v.date, productId: v.productId, locationId: v.locationId, kg: -kgs, reason: v.reason.trim() || (v.kind === 'merma' ? 'Merma' : 'Descarte'), kind: v.kind })
    toast({ tone: 'success', title: v.kind === 'merma' ? 'Merma registrada' : 'Descarte registrado', description: `${fmtKg(kgs)} menos en ${db.locations.find((l) => l.id === v.locationId)?.name}` })
    onClose()
  }
  return (
    <Modal open onClose={onClose} size="sm" icon={<PackageMinus className="size-4.5" />} title="Merma o descarte" footer={footer(onClose, save, 'Registrar')}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Ubicación" className="sm:col-span-2"><Select value={v.locationId} onChange={(e) => { f.set('locationId', e.target.value); f.set('productId', productAt(levels, db.products, e.target.value, v.productId)) }}>{db.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
        <Field label="Producto" className="sm:col-span-2" hint={`Hay ${fmtKg(Math.max(0, available))}`}><Select value={v.productId} onChange={(e) => f.set('productId', e.target.value)}>{db.products.map((p) => <option key={p.id} value={p.id}>{productLabel(p)}</option>)}</Select></Field>
        <QtyField qty={v.qty} unit={v.unit} cfg={db.settings.units} onQty={(x) => f.set('qty', x)} onUnit={(u) => f.set('unit', u)} error={f.errors.qty} />
        <Field label="Tipo"><Select value={v.kind} onChange={(e) => f.set('kind', e.target.value as 'merma' | 'descarte')}><option value="merma">Merma (pérdida de peso)</option><option value="descarte">Descarte (podrida, dañada)</option></Select></Field>
        <Field label="Fecha"><Input type="date" value={v.date} max={today} onChange={(e) => f.set('date', e.target.value)} /></Field>
        <Field label="Motivo" className="sm:col-span-2"><Input value={v.reason} onChange={(e) => f.set('reason', e.target.value)} placeholder="Deshidratación, podredumbre, big bags rotos…" /></Field>
      </div>
    </Modal>
  )
}

/** Traslado de mercadería entre ubicaciones (del campo al galpón, entre galpones…). */
export function StockMoveForm({ from, productId, onClose }: { from?: string; productId?: string; onClose: () => void }) {
  const { db, today, transact } = useStore()
  const toast = useToast()
  const levels = stockLevels(db)
  const from0 = from ?? db.locations[0]?.id ?? ''
  const destFor = (src: string, cur?: string) => (cur && cur !== src ? cur : db.locations.find((l) => l.id !== src && l.kind !== 'Campo')?.id ?? db.locations.find((l) => l.id !== src)?.id ?? '')
  const f = useForm({ from: from0, to: destFor(from0), productId: productId ?? productAt(levels, db.products, from0), qty: '' as number | '', unit: 'kg' as UnitKey, date: today, note: '' })
  const v = f.values
  const available = levels.get(`${v.productId}|${v.from}`) ?? 0
  const kgs = num(v.qty) * unitWeight(v.unit, db.settings.units)
  const save = () => {
    if (!f.validate({ qty: positive('La cantidad') })) return
    const x = { productId: v.productId, from: v.from, to: v.to, kg: kgs, date: v.date, note: v.note.trim() }
    try { transferStock(structuredClone(db), x) } catch (e) {
      if (e instanceof StockError) return f.setErrors({ qty: e.message })
      throw e
    }
    transact((d) => transferStock(d, x))
    toast({ tone: 'success', title: 'Traslado registrado', description: `${fmtKg(kgs)} a ${db.locations.find((l) => l.id === v.to)?.name}` })
    onClose()
  }
  return (
    <Modal open onClose={onClose} size="sm" icon={<ArrowRightLeft className="size-4.5" />} title="Trasladar mercadería" footer={footer(onClose, save, 'Trasladar')}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Desde"><Select value={v.from} onChange={(e) => { const src = e.target.value; f.set('from', src); f.set('to', destFor(src, v.to)); f.set('productId', productAt(levels, db.products, src, v.productId)) }}>{db.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
        <Field label="Hasta"><Select value={v.to} onChange={(e) => f.set('to', e.target.value)}>{db.locations.filter((l) => l.id !== v.from).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
        <Field label="Producto" className="sm:col-span-2" hint={`En el origen hay ${fmtKg(Math.max(0, available))}`}><Select value={v.productId} onChange={(e) => f.set('productId', e.target.value)}>{db.products.map((p) => <option key={p.id} value={p.id}>{productLabel(p)}</option>)}</Select></Field>
        <QtyField qty={v.qty} unit={v.unit} cfg={db.settings.units} onQty={(x) => f.set('qty', x)} onUnit={(u) => f.set('unit', u)} error={f.errors.qty} />
        <Field label="Fecha"><Input type="date" value={v.date} max={today} onChange={(e) => f.set('date', e.target.value)} /></Field>
        <Field label="Observaciones"><Input value={v.note} onChange={(e) => f.set('note', e.target.value)} placeholder="Camión, chofer, remito…" /></Field>
      </div>
    </Modal>
  )
}
