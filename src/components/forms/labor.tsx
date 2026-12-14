import { useState } from 'react'
import { FileText, Hammer, HandCoins, IdCard, Trash2, Wallet } from 'lucide-react'
import { useStore } from '@/data/store'
import { crewJobBalance, crewJobTotal, mvARS, productLabel, settlementBalance, settlementGross, workerName } from '@/data/selectors'
import { PAY_BASES, PAYMENT_METHODS, type CrewJob, type Employee, type PayBasis, type PaymentMethod } from '@/data/types'
import { useUI } from '@/components/layout/ui-state'
import { useUndoableRemove } from '@/lib/useUndo'
import { Button, Checkbox, Field, Input, Modal, NumberInput, Select, Textarea, useConfirm, useToast } from '@/components/ui'
import { MediaGallery } from '@/components/media'
import { DocModal } from '@/components/docs/DocModal'
import { Header, Sheet, Sign } from '@/components/docs/BusinessDocs'
import { useForm, num, positive, required } from '@/lib/useForm'
import { addAdvance, LaborError, monthName, monthRange, monthsBetween, openAdvances, parseTarget, pendingJobs, pendingSalaryMonths, removeSettlement, saveSettlement, suggestedSalary, type Target } from '@/lib/labor'
import { date, money, money2, number as fmtNum } from '@/lib/format'
import { toWords } from '@/lib/words'
import { cn, uid } from '@/lib/utils'
import { SummaryBox, FormError, NeedsFirst } from './shared'
import { useOverdraftGuard } from './guards'

const footer = (onClose: () => void, save: () => void, label: string) => <><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save}>{label}</Button></>
const basisOf = (b?: PayBasis) => PAY_BASES.find((x) => x.value === (b ?? 'jornal'))!
/** Detalle de un trabajo: "10 personas × 2 días × $ 48.000" o "1.200 bolsas × $ 700". */
export const jobDetail = (j: CrewJob) =>
  !j.basis || j.basis === 'jornal' ? `${j.workers} pers. × ${fmtNum(j.days)} días × ${money(j.rate)}` : `${fmtNum(j.qty ?? 0)} ${basisOf(j.basis).units} × ${money(j.rate)}`

/** Selector de personal: cuadrillas y empleados (valor "crew:id" o "employee:id"). */
function PeopleSelect({ value, onChange, jornalOnly, includeId }: { value: string; onChange: (v: string) => void; jornalOnly?: boolean; includeId?: string }) {
  const { db } = useStore()
  const crews = db.crews.filter((c) => c.active || c.id === includeId)
  const emps = db.employees.filter((e) => (e.active || e.id === includeId) && (!jornalOnly || e.pay === 'jornal'))
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)}>
      {!value && <option value="">Elegí…</option>}
      {crews.length > 0 && <optgroup label="Cuadrillas">{crews.map((c) => <option key={c.id} value={`crew:${c.id}`}>{c.name}</option>)}</optgroup>}
      {emps.length > 0 && <optgroup label="Empleados">{emps.map((e) => <option key={e.id} value={`employee:${e.id}`}>{e.name}{e.position ? ` — ${e.position}` : ''}</option>)}</optgroup>}
    </Select>
  )
}

/** Lotes agrupados por campaña, la campaña en curso primero. */
function LotOptions() {
  const { db } = useStore()
  const cps = [...db.campaigns].sort((a, b) => Number(b.status === 'En curso') - Number(a.status === 'En curso') || b.startDate.localeCompare(a.startDate))
  return <>{cps.map((c) => {
    const lots = db.lots.filter((l) => l.campaignId === c.id)
    return lots.length ? <optgroup key={c.id} label={c.name}>{lots.map((l) => <option key={l.id} value={l.id}>{db.fields.find((x) => x.id === l.fieldId)?.name} · {l.name} — {productLabel(db.products.find((p) => p.id === l.productId))}</option>)}</optgroup> : null
  })}</>
}

const accountFor = (db: ReturnType<typeof useStore>['db'], method: PaymentMethod) =>
  (method === 'Efectivo' ? db.accounts.find((a) => a.kind === 'Caja' && a.currency === 'ARS') : undefined) ?? db.accounts.find((a) => a.kind === 'Banco' && a.currency === 'ARS') ?? db.accounts.find((a) => a.currency === 'ARS') ?? db.accounts[0]

export function EmployeeForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const { db, insert, update, today } = useStore()
  const toast = useToast()
  const ex = db.employees.find((e) => e.id === id)
  const f = useForm({
    name: ex?.name ?? '', cuil: ex?.cuil ?? '', phone: ex?.phone ?? '', position: ex?.position ?? '', pay: ex?.pay ?? ('mensual' as Employee['pay']),
    salary: (ex?.salary ?? '') as number | '', startDate: ex?.startDate ?? today, active: ex?.active ?? true, notes: ex?.notes ?? '',
  })
  const v = f.values
  const save = () => {
    if (!f.validate({
      name: required('El nombre'),
      cuil: (x) => (String(x).trim() && String(x).replace(/\D/g, '').length !== 11 ? 'El CUIL tiene que tener 11 números (p. ej. 20-12345678-3)' : undefined),
      salary: positive(v.pay === 'mensual' ? 'El sueldo' : 'El valor del jornal'),
    })) return
    const data = { ...v, name: v.name.trim(), cuil: v.cuil.trim(), position: v.position.trim(), salary: num(v.salary) }
    if (ex) update('employees', ex.id, data)
    else insert('employees', { ...data, id: uid('em-') })
    toast({ tone: 'success', title: ex ? 'Empleado actualizado' : 'Empleado agregado', description: data.name })
    onClose()
  }
  return (
    <Modal open onClose={onClose} icon={<IdCard className="size-4.5" />} title={ex ? `Editar ${ex.name}` : 'Nuevo empleado'} description="Personal permanente (mensual) o que cobra por día trabajado." footer={footer(onClose, save, ex ? 'Guardar' : 'Agregar empleado')}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Nombre y apellido" required error={f.errors.name}><Input value={v.name} onChange={(e) => f.set('name', e.target.value)} invalid={!!f.errors.name} autoFocus /></Field>
        <Field label="Puesto"><Input value={v.position} onChange={(e) => f.set('position', e.target.value)} list="puestos" placeholder="Encargado, tractorista…" />
          <datalist id="puestos">{['Encargado', 'Tractorista', 'Regador', 'Peón general', 'Sereno', 'Galponero', 'Administrativo'].map((p) => <option key={p} value={p} />)}</datalist>
        </Field>
        <Field label="CUIL" error={f.errors.cuil}><Input value={v.cuil} onChange={(e) => f.set('cuil', e.target.value)} inputMode="numeric" placeholder="20-12345678-3" invalid={!!f.errors.cuil} /></Field>
        <Field label="Teléfono"><Input value={v.phone} onChange={(e) => f.set('phone', e.target.value)} inputMode="tel" /></Field>
        <Field label="Cobra"><Select value={v.pay} onChange={(e) => f.set('pay', e.target.value as Employee['pay'])}><option value="mensual">Sueldo mensual</option><option value="jornal">Por día trabajado (jornal)</option></Select></Field>
        <Field label={v.pay === 'mensual' ? 'Sueldo mensual' : 'Valor del jornal'} required error={f.errors.salary} hint={v.pay === 'mensual' ? 'Lo que cobra por mes (con cargas, si las pagás vos)' : 'Por día trabajado'}>
          <NumberInput value={v.salary} onChange={(x) => f.set('salary', x)} prefix="$" invalid={!!f.errors.salary} />
        </Field>
        <Field label="Fecha de ingreso"><Input type="date" value={v.startDate} onChange={(e) => f.set('startDate', e.target.value)} /></Field>
        <div className="self-end pb-2"><Checkbox checked={v.active} onChange={(x) => f.set('active', x)} label="Trabaja actualmente" /></div>
        <Field label="Observaciones" className="sm:col-span-2"><Textarea rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} /></Field>
        {ex && <div className="sm:col-span-2"><MediaGallery kind="employee" refId={ex.id} title="Documentos" hint="Alta temprana, DNI, contrato, recibos firmados" accept="image/*,application/pdf" cols={4} emptyText="Sin documentos." /></div>}
      </div>
    </Modal>
  )
}

/** Trabajo de una cuadrilla o de un empleado por jornal: por jornal o a destajo (bolsa, big bag, kg, ha). */
export function CrewJobForm(props: { id?: string; crewId?: string; employeeId?: string; onClose: () => void }) {
  const { db } = useStore()
  if (!props.id && !db.crews.some((c) => c.active) && !db.employees.some((e) => e.active && e.pay === 'jornal'))
    return <NeedsFirst title="Registrar trabajo" icon={<Hammer className="size-4.5" />} onClose={props.onClose} to="/produccion/cuadrillas" action="Agregar cuadrilla o empleado"
      text="Primero agregá la cuadrilla o el empleado por jornal que hizo el trabajo, con lo que se le paga (por día, por bolsa, por hectárea…). Después cada trabajo se carga en segundos." />
  return <CrewJobFormInner {...props} />
}

function CrewJobFormInner({ id, crewId, employeeId, onClose }: { id?: string; crewId?: string; employeeId?: string; onClose: () => void }) {
  const { db, idx, insert, update, today } = useStore()
  const toast = useToast()
  const { open } = useUI()
  const confirm = useConfirm()
  const undoRemove = useUndoableRemove()
  const ex = db.crewJobs.find((j) => j.id === id)
  const settledIn = ex ? db.settlements.find((s) => s.jobs.some((j) => j.jobId === ex.id)) : undefined
  const balance = ex ? crewJobBalance(ex, idx) : 0
  const initialKey = ex ? (ex.employeeId ? `employee:${ex.employeeId}` : `crew:${ex.crewId}`) : employeeId ? `employee:${employeeId}` : `crew:${crewId ?? db.crews.find((c) => c.active)?.id ?? ''}`
  const crew0 = db.crews.find((c) => `crew:${c.id}` === initialKey)
  const emp0 = db.employees.find((e) => `employee:${e.id}` === initialKey)
  const basis0: PayBasis = ex?.basis ?? crew0?.basis ?? 'jornal'
  const f = useForm({
    who: initialKey, basis: basis0, lotId: ex?.lotId ?? '', task: ex?.task ?? '', date: ex?.date ?? today,
    workers: (ex?.workers ?? (emp0 ? 1 : crew0?.members) ?? '') as number | '', days: (ex?.days ?? 1) as number | '',
    rate: (ex?.rate ?? (basis0 === 'jornal' ? (emp0?.salary ?? crew0?.dailyRate) : crew0?.unitRate) ?? '') as number | '',
    qty: (ex?.qty ?? '') as number | '', notes: ex?.notes ?? '',
  })
  const v = f.values
  const t = parseTarget(v.who)
  const isEmp = t?.kind === 'employee'
  const crew = t?.kind === 'crew' ? db.crews.find((c) => c.id === t.id) : undefined
  const emp = isEmp ? db.employees.find((e) => e.id === t!.id) : undefined
  const b = basisOf(v.basis)
  const jornal = v.basis === 'jornal'
  const total = crewJobTotal({ workers: num(v.workers), days: num(v.days), rate: num(v.rate), basis: v.basis, qty: num(v.qty) } as CrewJob)
  const locked = !!settledIn

  const onWho = (k: string) => {
    f.set('who', k)
    const tt = parseTarget(k)
    if (tt?.kind === 'employee') {
      const e = db.employees.find((x) => x.id === tt.id)
      f.set('basis', 'jornal'); f.set('workers', 1); if (e) f.set('rate', e.salary)
    } else {
      const c = db.crews.find((x) => x.id === tt?.id)
      if (c) { const bb = c.basis ?? 'jornal'; f.set('basis', bb); f.set('workers', c.members); f.set('rate', (bb === 'jornal' ? c.dailyRate : c.unitRate) ?? '') }
    }
  }
  const onBasis = (bb: PayBasis) => {
    f.set('basis', bb)
    f.set('rate', (bb === 'jornal' ? (emp?.salary ?? crew?.dailyRate) : crew?.basis === bb ? crew.unitRate : '') ?? '')
  }
  const del = async () => {
    if (!ex) return
    if (await confirm({ title: 'Eliminar trabajo', description: <>Se eliminará el trabajo y sus pagos vinculados ({money(crewJobTotal(ex) - balance)}).</>, danger: true, confirmLabel: 'Eliminar' })) { undoRemove('crewJobs', ex.id, 'Trabajo eliminado'); onClose() }
  }
  const save = () => {
    if (!f.validate({
      who: required('Quién hizo el trabajo'), task: required('La tarea'),
      workers: (x) => (jornal ? positive('La cantidad de personas')(x) : undefined),
      days: (x) => (jornal ? positive('Los días')(x) : undefined),
      qty: (x) => (!jornal ? positive(`La cantidad de ${b.units}`)(x) : undefined),
      rate: positive(jornal ? 'El jornal' : `El precio por ${b.unit}`),
    })) return
    if (!t) return
    const data: Omit<CrewJob, 'id'> = {
      date: v.date, crewId: t.kind === 'crew' ? t.id : '', employeeId: t.kind === 'employee' ? t.id : undefined, lotId: v.lotId, task: v.task.trim(),
      workers: num(v.workers) || 1, days: jornal ? num(v.days) : num(v.days) || 1, rate: num(v.rate), basis: v.basis, qty: jornal ? undefined : num(v.qty), notes: v.notes,
      harvestId: ex?.harvestId,
    }
    if (ex) update('crewJobs', ex.id, data)
    else insert('crewJobs', { ...data, id: uid('cj-') })
    toast({ tone: 'success', title: ex ? 'Trabajo actualizado' : 'Trabajo registrado', description: `${money(total)} pendiente de pago` })
    onClose()
  }
  return (
    <Modal open onClose={onClose} icon={<Hammer className="size-4.5" />} title={ex ? 'Editar trabajo' : 'Registrar trabajo'} description="Queda pendiente hasta que lo pagues o lo incluyas en una liquidación. Si elegís un lote, su costo se imputa al lote." footer={ex ? (
      <>
        {!locked && <Button variant="ghost" className="mr-auto text-negative" icon={<Trash2 className="size-4" />} onClick={del}>Eliminar</Button>}
        {balance > 0 && <Button icon={<HandCoins className="size-4" />} onClick={() => { onClose(); open({ kind: 'payment', mode: 'pago', crewJobId: ex.id }) }}>Pagar {money(balance)}</Button>}
        <Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save}>Guardar</Button>
      </>
    ) : footer(onClose, save, 'Registrar trabajo')}>
      {locked && <div className="mb-4 rounded-xl bg-info-soft text-info px-3 py-2 text-[12.5px]">Incluido en la liquidación <b>{settledIn!.number}</b>. Para cambiar el importe, eliminá primero esa liquidación.</div>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Quién" required error={f.errors.who}><PeopleSelect value={v.who} onChange={onWho} jornalOnly includeId={ex?.employeeId ?? ex?.crewId} /></Field>
        <Field label="Fecha"><Input type="date" value={v.date} max={today} onChange={(e) => f.set('date', e.target.value)} /></Field>
        <Field label="Tarea" required error={f.errors.task}><Input value={v.task} onChange={(e) => f.set('task', e.target.value)} placeholder="Ej.: Carpida manual" invalid={!!f.errors.task} list="tareas" />
          <datalist id="tareas">{['Carpida manual', 'Desmalezado', 'Trasplante', 'Arrancado y descolado', 'Cosecha', 'Cosecha y carga', 'Carga de camión', 'Embolsado y clasificación en galpón', 'Riego'].map((x) => <option key={x} value={x} />)}</datalist>
        </Field>
        <Field label="Lote (opcional)" hint="Imputa el costo al lote"><Select value={v.lotId} onChange={(e) => f.set('lotId', e.target.value)}><option value="">Galpón / general</option><LotOptions /></Select></Field>
        <Field label="Forma de pago"><Select value={v.basis} disabled={locked || isEmp} onChange={(e) => onBasis(e.target.value as PayBasis)}>{PAY_BASES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</Select></Field>
        {jornal ? (
          <>
            {!isEmp && <Field label="Personas" required error={f.errors.workers}><NumberInput value={v.workers} onChange={(x) => f.set('workers', x)} invalid={!!f.errors.workers} disabled={locked} /></Field>}
            <Field label="Días" required error={f.errors.days}><NumberInput value={v.days} onChange={(x) => f.set('days', x)} step="0.5" invalid={!!f.errors.days} disabled={locked} /></Field>
            <Field label={isEmp ? 'Jornal' : 'Jornal (persona/día)'} required error={f.errors.rate}><NumberInput value={v.rate} onChange={(x) => f.set('rate', x)} prefix="$" invalid={!!f.errors.rate} disabled={locked} /></Field>
          </>
        ) : (
          <>
            <Field label={`Cantidad (${b.units})`} required error={f.errors.qty}><NumberInput value={v.qty} onChange={(x) => f.set('qty', x)} suffix={b.units} invalid={!!f.errors.qty} disabled={locked} /></Field>
            <Field label={`Precio por ${b.unit}`} required error={f.errors.rate}><NumberInput value={v.rate} onChange={(x) => f.set('rate', x)} prefix="$" invalid={!!f.errors.rate} disabled={locked} /></Field>
            <Field label="Personas" hint="Para saber cuántos trabajaron (no cambia el total)"><NumberInput value={v.workers} onChange={(x) => f.set('workers', x)} disabled={locked} /></Field>
          </>
        )}
        <div className={cn('self-end', !jornal && 'sm:col-span-1')}><SummaryBox rows={[{ label: jornal ? `${isEmp ? 1 : num(v.workers)} × ${fmtNum(num(v.days))} días` : `${fmtNum(num(v.qty))} ${b.units}`, value: money(total) }]} /></div>
        <Field label="Observaciones" className="sm:col-span-2"><Textarea rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} /></Field>
      </div>
    </Modal>
  )
}

/** Anticipo (adelanto a cuenta) a una cuadrilla o empleado. Se descuenta en la próxima liquidación. */
export function AdvanceForm({ target, onClose }: { target?: string; onClose: () => void }) {
  const { db, today, transact } = useStore()
  const toast = useToast()
  const guard = useOverdraftGuard()
  const first = target ?? (db.crews.find((c) => c.active) ? `crew:${db.crews.find((c) => c.active)!.id}` : db.employees[0] ? `employee:${db.employees[0].id}` : '')
  const f = useForm({ who: first, date: today, amount: '' as number | '', method: 'Efectivo' as PaymentMethod, accountId: accountFor(db, 'Efectivo')?.id ?? '', notes: '' })
  const v = f.values
  const save = async () => {
    if (!f.validate({ who: required('A quién'), amount: positive(), accountId: required('La cuenta') })) return
    const t = parseTarget(v.who)!
    const a = { date: v.date, amount: num(v.amount), accountId: v.accountId, method: v.method, notes: v.notes.trim() }
    try { addAdvance(structuredClone(db), t, a) } catch (e) { if (e instanceof LaborError) return toast({ tone: 'error', title: 'No se pudo registrar', description: e.message }); throw e }
    if (!(await guard(a.accountId, a.amount))) return
    transact((d) => { addAdvance(d, t, a) })
    toast({ tone: 'success', title: 'Anticipo registrado', description: `${money(num(v.amount))} · se descuenta en la próxima liquidación` })
    onClose()
  }
  return (
    <Modal open onClose={onClose} icon={<Wallet className="size-4.5" />} title="Anticipo al personal" description="Un adelanto a cuenta. Sale de la caja hoy y se descuenta cuando liquidás." footer={footer(onClose, save, 'Registrar anticipo')}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="A quién" required error={f.errors.who} className="sm:col-span-2"><PeopleSelect value={v.who} onChange={(x) => f.set('who', x)} /></Field>
        <Field label="Importe" required error={f.errors.amount}><NumberInput value={v.amount} onChange={(x) => f.set('amount', x)} prefix="$" invalid={!!f.errors.amount} /></Field>
        <Field label="Fecha"><Input type="date" value={v.date} max={today} onChange={(e) => f.set('date', e.target.value)} /></Field>
        <Field label="Forma de pago"><Select value={v.method} onChange={(e) => { const m = e.target.value as PaymentMethod; f.set('method', m); f.set('accountId', accountFor(db, m)?.id ?? v.accountId) }}>{PAYMENT_METHODS.filter((m) => m !== 'Cheque' && m !== 'Echeq').map((m) => <option key={m}>{m}</option>)}</Select></Field>
        <Field label="Sale de" required error={f.errors.accountId}><Select value={v.accountId} onChange={(e) => f.set('accountId', e.target.value)}>{db.accounts.filter((a) => a.kind !== 'Valores' && a.currency === 'ARS').map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
        <Field label="Observaciones" className="sm:col-span-2"><Input value={v.notes} onChange={(e) => f.set('notes', e.target.value)} placeholder="Ej.: adelanto de la semana" /></Field>
      </div>
    </Modal>
  )
}

type SState = { from: string; to: string; jobs: Set<string>; advances: Set<string>; salary: number | '' }

/** Liquidación: junta trabajos pendientes + sueldo + premios − descuentos y descuenta anticipos. */
export function SettlementForm({ target, onClose, onSaved }: { target?: string; onClose: () => void; onSaved?: (id: string) => void }) {
  const { db, idx, today, transact } = useStore()
  const toast = useToast()
  const guard = useOverdraftGuard()
  const firstKey = target ?? (db.employees.find((e) => e.active) ? `employee:${db.employees.find((e) => e.active)!.id}` : db.crews[0] ? `crew:${db.crews[0].id}` : '')
  const derive = (key: string, from?: string, to?: string): SState => {
    const t = parseTarget(key)
    if (!t) return { from: today, to: today, jobs: new Set(), advances: new Set(), salary: '' }
    const emp = t.kind === 'employee' ? db.employees.find((e) => e.id === t.id) : undefined
    const all = pendingJobs(db, idx, t)
    let f0 = from, t0 = to
    if (!f0 || !t0) {
      if (emp?.pay === 'mensual') { const r = monthRange(pendingSalaryMonths(db, emp, today)[0] ?? today.slice(0, 7)); f0 = r.from; t0 = r.to }
      else { f0 = all[0]?.date ?? `${today.slice(0, 7)}-01`; t0 = today }
    }
    return {
      from: f0, to: t0,
      jobs: new Set(all.filter((j) => j.date >= f0! && j.date <= t0!).map((j) => j.id)),
      advances: new Set(openAdvances(db, idx, t.id).filter((m) => m.date <= t0!).map((m) => m.id)),
      salary: emp?.pay === 'mensual' ? suggestedSalary(emp, f0, t0) : '',
    }
  }
  const [who, setWho] = useState(firstKey)
  const [st, setSt] = useState<SState>(() => derive(firstKey))
  const [extras, setExtras] = useState<number | ''>('')
  const [deductions, setDeductions] = useState<number | ''>('')
  const [alloc, setAlloc] = useState('')
  const [notes, setNotes] = useState('')
  const [payNow, setPayNow] = useState(true)
  // Sueldos mensuales: por transferencia. Cuadrillas y jornales: en efectivo.
  const methodFor = (key: string): PaymentMethod => { const x = parseTarget(key); return x?.kind === 'employee' && db.employees.find((e) => e.id === x.id)?.pay === 'mensual' ? 'Transferencia' : 'Efectivo' }
  const [method, setMethod] = useState<PaymentMethod>(() => methodFor(firstKey))
  const [accountId, setAccountId] = useState(() => accountFor(db, methodFor(firstKey))?.id ?? '')
  const [dateV, setDateV] = useState(today)
  const [err, setErr] = useState('')

  const t = parseTarget(who)
  const emp = t?.kind === 'employee' ? db.employees.find((e) => e.id === t.id) : undefined
  const jobs = t ? pendingJobs(db, idx, t) : []
  const advs = t ? openAdvances(db, idx, t.id) : []
  const jobsAmt = jobs.filter((j) => st.jobs.has(j.id)).reduce((s, j) => s + crewJobBalance(j, idx), 0)
  const advAmt = Math.round(advs.filter((m) => st.advances.has(m.id)).reduce((s, m) => s + mvARS(m), 0))
  const salaryPart = num(st.salary) + num(extras) - num(deductions)
  const gross = Math.round(jobsAmt + salaryPart)
  const net = gross - advAmt
  const toggle = (k: 'jobs' | 'advances', id: string) => setSt((s) => { const n = new Set(s[k]); if (n.has(id)) n.delete(id); else n.add(id); return { ...s, [k]: n } })
  const onWho = (k: string) => { setWho(k); setSt(derive(k)); setErr(''); const m = methodFor(k); setMethod(m); setAccountId(accountFor(db, m)?.id ?? accountId) }
  const onPeriod = (from: string, to: string) => {
    const d = derive(who, from, to)
    setSt((s) => ({ ...d, salary: emp?.pay === 'mensual' ? d.salary : s.salary }))
  }
  const save = async () => {
    if (!t) return setErr('Elegí a quién se liquida.')
    const input = {
      id: uid('st-'), date: dateV, from: st.from, to: st.to, target: t as Target, jobIds: [...st.jobs].filter((id) => jobs.some((j) => j.id === id)),
      salary: num(st.salary), extras: num(extras), deductions: num(deductions), advanceIds: [...st.advances].filter((id) => advs.some((m) => m.id === id)),
      lotId: alloc.startsWith('lot:') ? alloc.slice(4) : undefined, campaignId: alloc.startsWith('cp:') ? alloc.slice(3) : undefined, notes,
    }
    const pay = payNow && net > 0 ? { accountId, method, date: dateV } : undefined
    try { saveSettlement(structuredClone(db), input, pay) } catch (e) { if (e instanceof LaborError) return setErr(e.message); throw e }
    if (pay && !(await guard(pay.accountId, net))) return
    transact((d) => { saveSettlement(d, input, pay) })
    toast({ tone: 'success', title: 'Liquidación registrada', description: `${workerName(t.kind === 'crew' ? { crewId: t.id } : { employeeId: t.id }, idx)} · neto ${money(net)}${pay ? ' · pagado' : ' · pendiente de pago'}` })
    onSaved?.(input.id)
    onClose()
  }
  const months = emp?.pay === 'mensual' ? monthsBetween(st.from, st.to) : 0
  return (
    <Modal open onClose={onClose} size="lg" icon={<FileText className="size-4.5" />} title="Liquidar" description="Junta lo trabajado en el período, suma sueldo y premios, descuenta anticipos y te dice cuánto pagar." footer={footer(onClose, save, payNow && net > 0 ? `Liquidar y pagar ${money(net)}` : 'Liquidar')}>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Field label="A quién" required className="sm:col-span-3"><PeopleSelect value={who} onChange={onWho} /></Field>
        <Field label="Desde"><Input type="date" value={st.from} onChange={(e) => onPeriod(e.target.value, st.to)} /></Field>
        <Field label="Hasta"><Input type="date" value={st.to} onChange={(e) => onPeriod(st.from, e.target.value)} /></Field>
        <Field label="Fecha de la liquidación"><Input type="date" value={dateV} onChange={(e) => setDateV(e.target.value)} /></Field>
        {emp && emp.pay === 'mensual' && (
          <Field label="Sueldo del período" className="sm:col-span-3" hint={`${money(emp.salary)} por mes × ${fmtNum(months)} ${months === 1 ? 'mes' : 'meses'}${pendingSalaryMonths(db, emp, today).length ? ` · sin liquidar: ${pendingSalaryMonths(db, emp, today).map(monthName).join(', ')}` : ''}`}>
            <NumberInput value={st.salary} onChange={(x) => setSt((s) => ({ ...s, salary: x }))} prefix="$" />
          </Field>
        )}
        <div className="sm:col-span-3 rounded-xl border border-line">
          <div className="px-3 py-2 border-b border-line/70 text-[13px] font-medium text-ink-2 flex justify-between"><span>Trabajos pendientes</span><span className="text-muted font-normal">{jobs.length ? `${st.jobs.size} de ${jobs.length} · ${money(jobsAmt)}` : 'No hay'}</span></div>
          <div className="max-h-48 overflow-y-auto scrollbar-thin divide-y divide-line/60">
            {jobs.map((j) => {
              const lot = j.lotId ? idx.byId.lot.get(j.lotId) : undefined
              return (
                <label key={j.id} className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-ink/[0.025]">
                  <input type="checkbox" className="size-4 accent-[var(--color-brand-600)]" checked={st.jobs.has(j.id)} onChange={() => toggle('jobs', j.id)} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[13px] text-ink truncate">{date(j.date)} · {j.task}{lot && <span className="text-muted"> · {lot.name}</span>}</span>
                    <span className="block text-[11.5px] text-muted truncate">{jobDetail(j)}{(j.date < st.from || j.date > st.to) && ' · fuera del período'}</span>
                  </span>
                  <span className="text-[13px] tabular">{money(crewJobBalance(j, idx))}</span>
                </label>
              )
            })}
          </div>
        </div>
        <Field label="Premios / horas extra"><NumberInput value={extras} onChange={setExtras} prefix="$" /></Field>
        <Field label="Otros descuentos"><NumberInput value={deductions} onChange={setDeductions} prefix="$" /></Field>
        <Field label="Observaciones"><Input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        {advs.length > 0 && (
          <div className="sm:col-span-3 rounded-xl border border-line">
            <div className="px-3 py-2 border-b border-line/70 text-[13px] font-medium text-ink-2 flex justify-between"><span>Anticipos a descontar</span><span className="text-muted font-normal">{money(advAmt)}</span></div>
            {advs.map((m) => (
              <label key={m.id} className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-ink/[0.025]">
                <input type="checkbox" className="size-4 accent-[var(--color-brand-600)]" checked={st.advances.has(m.id)} onChange={() => toggle('advances', m.id)} />
                <span className="flex-1 text-[13px] text-ink">{date(m.date)} · {m.method}{m.notes && <span className="text-muted"> · {m.notes}</span>}</span>
                <span className="text-[13px] tabular">{money(mvARS(m))}</span>
              </label>
            ))}
          </div>
        )}
        {salaryPart > 0 && (
          <Field label="El sueldo se imputa a" className="sm:col-span-3" hint="Los trabajos ya tienen su lote. Esto es sólo para el sueldo, premios y descuentos.">
            <Select value={alloc} onChange={(e) => setAlloc(e.target.value)}>
              <option value="">Gastos generales (no va a ningún lote)</option>
              <optgroup label="Prorratear por hectárea entre los lotes de…">{db.campaigns.map((c) => <option key={c.id} value={`cp:${c.id}`}>{c.name}</option>)}</optgroup>
              {db.campaigns.map((c) => { const lots = db.lots.filter((l) => l.campaignId === c.id); return lots.length ? <optgroup key={c.id} label={`Un lote de ${c.name}`}>{lots.map((l) => <option key={l.id} value={`lot:${l.id}`}>{idx.byId.field.get(l.fieldId)?.name} · {l.name}</option>)}</optgroup> : null })}
            </Select>
          </Field>
        )}
        <div className="sm:col-span-3"><SummaryBox rows={[
          ...(jobsAmt ? [{ label: 'Trabajos', value: money(jobsAmt) }] : []),
          ...(num(st.salary) ? [{ label: 'Sueldo', value: money(num(st.salary)) }] : []),
          ...(num(extras) ? [{ label: 'Premios / extras', value: money(num(extras)) }] : []),
          ...(num(deductions) ? [{ label: 'Descuentos', value: `− ${money(num(deductions))}` }] : []),
          { label: 'Bruto', value: money(gross) },
          ...(advAmt ? [{ label: 'Anticipos', value: `− ${money(advAmt)}`, tone: 'warning' as const }] : []),
          { label: 'Neto a pagar', value: money(Math.max(0, net)), strong: true, tone: net < 0 ? 'negative' as const : undefined },
        ]} /></div>
        <div className="sm:col-span-3"><Checkbox checked={payNow} onChange={setPayNow} label="Pagar ahora" description="Registra el pago del neto. Si no, queda pendiente en la Agenda." /></div>
        {payNow && (
          <>
            <Field label="Forma de pago"><Select value={method} onChange={(e) => { const m = e.target.value as PaymentMethod; setMethod(m); setAccountId(accountFor(db, m)?.id ?? accountId) }}>{PAYMENT_METHODS.filter((m) => m !== 'Cheque' && m !== 'Echeq').map((m) => <option key={m}>{m}</option>)}</Select></Field>
            <Field label="Sale de" className="sm:col-span-2"><Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>{db.accounts.filter((a) => a.kind !== 'Valores' && a.currency === 'ARS').map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
          </>
        )}
        <FormError className="sm:col-span-3">{err}</FormError>
      </div>
    </Modal>
  )
}

/** Recibo imprimible de una liquidación, para que firme el trabajador o el encargado de la cuadrilla. */
export function SettlementDoc({ id, onClose }: { id: string; onClose: () => void }) {
  const { db, idx, transact } = useStore()
  const { open } = useUI()
  const confirm = useConfirm()
  const toast = useToast()
  const s = db.settlements.find((x) => x.id === id)
  if (!s) return null
  const name = workerName(s, idx)
  const emp = s.employeeId ? idx.byId.employee.get(s.employeeId) : undefined
  const crew = s.crewId ? idx.byId.crew.get(s.crewId) : undefined
  const advances = db.movements.filter((m) => s.advanceIds.includes(m.id))
  const payments = db.movements.filter((m) => m.link?.kind === 'settlement' && m.link.id === s.id)
  const gross = settlementGross(s)
  const net = idx.settlementNet.get(s.id) ?? 0
  const bal = settlementBalance(s, idx)
  const del = async () => {
    if (await confirm({ title: `Eliminar la liquidación ${s.number}`, description: <>Se eliminan también sus pagos ({money(net - bal)}). Los trabajos vuelven a quedar pendientes y los anticipos sin descontar.</>, danger: true, confirmLabel: 'Eliminar' })) {
      transact((d) => removeSettlement(d, s.id))
      toast({ tone: 'success', title: 'Liquidación eliminada' })
      onClose()
    }
  }
  const lines = s.jobs.map((x) => ({ x, j: db.crewJobs.find((j) => j.id === x.jobId) }))
  const wa = [`*Liquidación ${s.number}* — ${name}`, `Período: ${date(s.from)} al ${date(s.to)}`, `Bruto: ${money(gross)}`, advances.length ? `Anticipos: −${money(gross - net)}` : '', `*Neto: ${money(net)}*`, bal > 0 ? `Pendiente de pago: ${money(bal)}` : 'Pagado'].filter(Boolean).join('\n')
  return (
    <DocModal title={`Liquidación ${s.number}`} description={name} fileName={`Liquidacion ${s.number} ${name}`} whatsapp={wa} phone={emp?.phone ?? crew?.phone} icon={<FileText className="size-4.5" />} onClose={onClose}
      extra={<>
        <Button variant="ghost" className="text-negative" icon={<Trash2 className="size-4" />} onClick={del}>Eliminar</Button>
        {bal > 0 && <Button icon={<HandCoins className="size-4" />} onClick={() => { onClose(); open({ kind: 'payment', mode: 'pago', settlementId: s.id }) }}>Pagar {money(bal)}</Button>}
      </>}>
      <Sheet>
        <Header title="LIQUIDACIÓN" number={s.number} fecha={s.date} note={emp ? 'Comprobante interno: no reemplaza el recibo de sueldo legal' : undefined} />
        <div className="grid grid-cols-2 gap-x-6 gap-y-0.5 px-4 py-3 border-b border-[#d9d9d3]">
          <div><b>{crew ? 'Cuadrilla' : 'Empleado'}:</b> {name}</div>
          <div>{emp ? <><b>CUIL:</b> {emp.cuil || '—'}</> : <><b>Encargado:</b> {crew?.leader}</>}</div>
          <div><b>Período:</b> {date(s.from)} al {date(s.to)}</div>
          <div>{emp ? <><b>Puesto:</b> {emp.position || '—'}</> : <><b>Integrantes:</b> {crew?.members}</>}</div>
        </div>
        <table className="w-full border-collapse">
          <thead><tr className="bg-[#efefea] text-[11px]"><th className="text-left px-4 py-1.5">Fecha</th><th className="text-left px-4 py-1.5">Concepto</th><th className="text-left px-4 py-1.5">Detalle</th><th className="text-right px-4 py-1.5">Importe</th></tr></thead>
          <tbody>
            {lines.map(({ x, j }) => (
              <tr key={x.jobId} className="border-b border-[#ececE6]"><td className="px-4 py-1.5">{j ? date(j.date) : '—'}</td><td className="px-4 py-1.5">{j?.task ?? 'Trabajo'}{j?.lotId && ` · ${idx.byId.lot.get(j.lotId)?.name ?? ''}`}</td><td className="px-4 py-1.5">{j ? jobDetail(j) : ''}</td><td className="text-right px-4 py-1.5 tabular">{money2(x.amount)}</td></tr>
            ))}
            {s.salary > 0 && <tr className="border-b border-[#ececE6]"><td className="px-4 py-1.5" /><td className="px-4 py-1.5">Sueldo del período</td><td className="px-4 py-1.5">{emp ? `${money(emp.salary)} por mes` : ''}</td><td className="text-right px-4 py-1.5 tabular">{money2(s.salary)}</td></tr>}
            {s.extras > 0 && <tr className="border-b border-[#ececE6]"><td className="px-4 py-1.5" /><td className="px-4 py-1.5">Premios / horas extra</td><td /><td className="text-right px-4 py-1.5 tabular">{money2(s.extras)}</td></tr>}
            {s.deductions > 0 && <tr className="border-b border-[#ececE6]"><td className="px-4 py-1.5" /><td className="px-4 py-1.5">Descuentos</td><td /><td className="text-right px-4 py-1.5 tabular">− {money2(s.deductions)}</td></tr>}
            <tr className="font-semibold"><td colSpan={3} className="px-4 py-1.5 text-right">Total bruto</td><td className="text-right px-4 py-1.5 tabular">{money2(gross)}</td></tr>
            {advances.map((m) => <tr key={m.id}><td className="px-4 py-1.5">{date(m.date)}</td><td className="px-4 py-1.5">Anticipo</td><td className="px-4 py-1.5">{m.method}</td><td className="text-right px-4 py-1.5 tabular">− {money2(mvARS(m))}</td></tr>)}
          </tbody>
        </table>
        <div className="flex justify-between items-end border-t border-[#d9d9d3] px-4 py-3">
          <div className="text-[11.5px] text-[#5f645d] max-w-[60%]">
            {payments.length ? payments.map((p) => <div key={p.id}>Pagado el {date(p.date)} · {p.method} · {money2(p.amount)}</div>) : 'Pendiente de pago'}
            {bal > 0 && payments.length > 0 && <div><b>Saldo pendiente: {money2(bal)}</b></div>}
          </div>
          <div className="text-[15px] font-bold">NETO A COBRAR {money2(net)}</div>
        </div>
        <div className="px-4 py-2 border-t border-[#d9d9d3] text-[12.5px]">Recibí conforme la suma de <b>PESOS {toWords(net)}</b> en concepto de lo liquidado.</div>
        {s.notes && <div className="px-4 py-2 border-t border-[#d9d9d3]"><b>Observaciones:</b> {s.notes}</div>}
        <div className="grid grid-cols-2 pb-4 border-t border-[#d9d9d3]"><Sign label={crew ? 'Encargado de la cuadrilla (firma, aclaración y DNI)' : 'Firma del empleado'} /><Sign label="Por la empresa" /></div>
      </Sheet>
    </DocModal>
  )
}

