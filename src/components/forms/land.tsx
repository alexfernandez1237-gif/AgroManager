import { useState } from 'react'
import { Droplets, FileSignature, PackageMinus, Plus, Trash2 } from 'lucide-react'
import { useStore } from '@/data/store'
import { nextNo, productLabel, stockByProduct, stockLevels } from '@/data/selectors'
import { CURRENCIES, type Currency, type Lease, type UnitKey } from '@/data/types'
import { Button, Checkbox, Field, Input, Modal, NumberInput, Select, Textarea, useToast } from '@/components/ui'
import { useForm, num, positive, required } from '@/lib/useForm'
import { setTenancy, splitInstallments } from '@/lib/land'
import { formatQty, kgPerUnit, WEIGHT_UNITS } from '@/lib/units'
import { addDays, plural } from '@/lib/format'
import { uid } from '@/lib/utils'

const footer = (onClose: () => void, save: () => void, label: string) => <><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save}>{label}</Button></>
type Cuota = Lease['installments'][number]

/** Alta y edición de un contrato de arrendamiento (lo que tomo o lo que cedo). */
export function LeaseForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const { db, today, transact } = useStore()
  const toast = useToast()
  const ex = db.leases.find((l) => l.id === id)
  const current = db.campaigns.find((c) => c.status === 'En curso') ?? db.campaigns.at(-1)
  const f = useForm({
    direction: ex?.direction ?? ('tomado' as Lease['direction']), partyName: ex?.partyName ?? '', campaignId: ex?.campaignId ?? current?.id ?? '',
    startDate: ex?.startDate ?? current?.startDate ?? today, endDate: ex?.endDate ?? current?.endDate ?? addDays(today, 365),
    priceType: ex?.priceType ?? ('fijo' as Lease['priceType']), currency: ex?.currency ?? ('ARS' as Currency),
    kindProductId: ex?.kindProductId ?? db.products[0]?.id ?? '', kindUnit: ex?.kindUnit ?? ('bolsa25' as UnitKey), percent: (ex?.percent ?? '') as number | '',
    notes: ex?.notes ?? '',
  })
  const v = f.values
  const [plotIds, setPlotIds] = useState<string[]>(ex?.plotIds ?? [])
  const [cuotas, setCuotas] = useState<Cuota[]>(ex?.installments ?? [])
  const [gen, setGen] = useState({ total: '' as number | '', count: 2 as number | '', first: v.startDate, every: 6 as number | '' })
  const inKind = v.priceType === 'especie'
  const ha = db.plots.filter((p) => plotIds.includes(p.id)).reduce((s, p) => s + p.hectares, 0)
  const parties = [...new Set([...db.suppliers.map((s) => s.name), ...db.clients.map((c) => c.name)])].sort()
  const togglePlot = (pid: string, on: boolean) => setPlotIds((l) => (on ? [...l, pid] : l.filter((x) => x !== pid)))
  const generate = () => {
    if (!(num(gen.total) > 0) || !(num(gen.count) >= 1)) return toast({ tone: 'warning', title: 'Completá el total y la cantidad de cuotas' })
    setCuotas(splitInstallments(num(gen.total), num(gen.count), gen.first, num(gen.every) || 1, inKind || v.currency === 'USD' ? 2 : 0))
  }
  const setCuota = (cid: string, patch: Partial<Cuota>) => setCuotas((l) => l.map((c) => (c.id === cid ? { ...c, ...patch } : c)))
  const save = () => {
    const ok = f.validate({
      partyName: required(v.direction === 'tomado' ? 'El propietario' : 'El arrendatario'),
      campaignId: required('La campaña'),
      endDate: (x) => (String(x) < v.startDate ? 'La fecha de fin no puede ser anterior al inicio' : undefined),
      percent: (x) => (v.priceType === 'porcentaje' && !(num(x) > 0 && num(x) < 100) ? 'Poné un porcentaje entre 0 y 100' : undefined),
      kindProductId: (x) => (v.priceType !== 'fijo' && !x ? 'Elegí el producto con el que se paga' : undefined),
    })
    if (!ok) return
    if (plotIds.length === 0) return toast({ tone: 'warning', title: 'Marcá al menos un lote', description: 'El contrato tiene que decir qué tierra incluye.' })
    if (v.priceType !== 'porcentaje' && (cuotas.length === 0 || cuotas.some((c) => !(c.amount > 0) || !c.dueDate))) return toast({ tone: 'warning', title: 'Revisá las cuotas', description: 'Cada cuota necesita fecha y un importe mayor a cero.' })
    // Un contrato con pagos o cobros no puede cambiar de sentido: lo pagado pasaría a ser cobrado.
    if (ex && v.direction !== ex.direction && db.movements.some((m) => m.link?.kind === 'lease' && m.link.id === ex.id)) {
      return toast({ tone: 'error', title: 'El contrato ya tiene movimientos', description: `Ya se ${ex.direction === 'tomado' ? 'pagaron' : 'cobraron'} cuotas de este contrato: no puede pasar a ser ${v.direction === 'tomado' ? 'tomado' : 'cedido'}. Creá un contrato nuevo.` })
    }
    const unitKg = kgPerUnit(v.kindUnit, db.settings.units) ?? 1
    const data: Omit<Lease, 'id' | 'number'> = {
      direction: v.direction, partyName: v.partyName.trim(), plotIds, campaignId: v.campaignId, startDate: v.startDate, endDate: v.endDate,
      priceType: v.priceType, currency: v.currency, notes: v.notes,
      kindProductId: v.priceType === 'fijo' ? undefined : v.kindProductId, kindUnit: inKind ? v.kindUnit : v.priceType === 'porcentaje' ? 'kg' : undefined,
      kindUnitKg: inKind ? unitKg : v.priceType === 'porcentaje' ? 1 : undefined, percent: v.priceType === 'porcentaje' ? num(v.percent) : undefined,
      installments: v.priceType === 'porcentaje' ? [{ id: ex?.installments[0]?.id ?? uid('cu-'), dueDate: v.endDate, amount: 0, note: 'Al cierre de la cosecha' }] : [...cuotas].sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    }
    let number = ex?.number ?? ''
    transact((d) => {
      const kind = v.direction === 'tomado' ? 'arrendado' : 'cedido'
      let leaseId = ex?.id
      if (ex) Object.assign(d.leases.find((l) => l.id === ex.id)!, data)
      else { leaseId = uid('ar-'); number = nextNo(d.leases, 'ARR-', 3); d.leases.push({ ...data, id: leaseId, number }) }
      for (const t of d.tenancies) if (t.leaseId === leaseId && (!plotIds.includes(t.plotId) || t.campaignId !== v.campaignId)) t.leaseId = undefined
      for (const pid of plotIds) setTenancy(d, pid, v.campaignId, kind, leaseId)
    })
    toast({ tone: 'success', title: ex ? 'Contrato actualizado' : `Contrato ${number} creado`, description: `${data.partyName} · ${ha} ha` })
    onClose()
  }
  const unitLabel = inKind ? WEIGHT_UNITS.find((u) => u.key === v.kindUnit)?.plural ?? '' : v.currency === 'USD' ? 'US$' : '$'
  return (
    <Modal open onClose={onClose} size="lg" icon={<FileSignature className="size-4.5" />} title={ex ? `Editar ${ex.number}` : 'Nuevo arrendamiento'}
      description="Contrato de tierra por campaña: qué lotes, cuánto y cuándo se paga (en pesos, dólares, en especie o un porcentaje de la cosecha)." footer={footer(onClose, save, ex ? 'Guardar' : 'Crear contrato')}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Tipo"><Select value={v.direction} onChange={(e) => f.set('direction', e.target.value as Lease['direction'])}><option value="tomado">Tomo tierra (pago yo)</option><option value="cedido">Cedo tierra (me pagan)</option></Select></Field>
        <Field label={v.direction === 'tomado' ? 'Propietario' : 'Arrendatario'} required error={f.errors.partyName}><Input value={v.partyName} onChange={(e) => f.set('partyName', e.target.value)} list="lease-parties" invalid={!!f.errors.partyName} placeholder="Nombre o razón social" /><datalist id="lease-parties">{parties.map((p) => <option key={p} value={p} />)}</datalist></Field>
        <Field label="Campaña" required error={f.errors.campaignId}><Select value={v.campaignId} onChange={(e) => { f.set('campaignId', e.target.value); const c = db.campaigns.find((x) => x.id === e.target.value); if (c && !ex) { f.set('startDate', c.startDate); f.set('endDate', c.endDate) } }}>{db.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Desde"><Input type="date" value={v.startDate} onChange={(e) => f.set('startDate', e.target.value)} /></Field>
          <Field label="Hasta" error={f.errors.endDate}><Input type="date" value={v.endDate} onChange={(e) => f.set('endDate', e.target.value)} invalid={!!f.errors.endDate} /></Field>
        </div>
        <div className="sm:col-span-2">
          <div className="text-[13px] font-medium text-ink-2 mb-1.5">Lotes incluidos <span className="text-muted font-normal">· {ha} ha</span></div>
          <div className="grid sm:grid-cols-2 gap-x-4 gap-y-1 max-h-48 overflow-y-auto scrollbar-thin rounded-xl border border-line p-3">
            {db.fields.map((fl) => db.plots.filter((p) => p.fieldId === fl.id).map((p) => (
              <Checkbox key={p.id} checked={plotIds.includes(p.id)} onChange={(on) => togglePlot(p.id, on)} label={`${fl.name} · ${p.name}`} description={`${p.hectares} ha${p.irrigable ? ' · regable' : ''}`} />
            )))}
            {db.plots.length === 0 && <p className="text-[13px] text-muted">Primero cargá los lotes físicos en Tierras.</p>}
          </div>
        </div>
        <Field label="Forma de pago"><Select value={v.priceType} onChange={(e) => f.set('priceType', e.target.value as Lease['priceType'])}><option value="fijo">Monto fijo ($ o US$)</option><option value="especie">En especie (bolsas, kg…)</option><option value="porcentaje">Porcentaje de la cosecha</option></Select></Field>
        {v.priceType === 'fijo' && <Field label="Moneda"><Select value={v.currency} onChange={(e) => f.set('currency', e.target.value as Currency)}>{CURRENCIES.map((c) => <option key={c} value={c}>{c === "USD" ? "Dólares (US$)" : "Pesos ($)"}</option>)}</Select></Field>}
        {v.priceType !== 'fijo' && <Field label="Producto" error={f.errors.kindProductId}><Select value={v.kindProductId} onChange={(e) => f.set('kindProductId', e.target.value)}>{db.products.map((p) => <option key={p.id} value={p.id}>{productLabel(p)}</option>)}</Select></Field>}
        {inKind && <Field label="Unidad"><Select value={v.kindUnit} onChange={(e) => f.set('kindUnit', e.target.value as UnitKey)}>{WEIGHT_UNITS.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}</Select></Field>}
        {v.priceType === 'porcentaje' && <Field label="Porcentaje de la cosecha" required error={f.errors.percent} hint="Se calcula sobre lo cosechado en los lotes del contrato."><NumberInput value={v.percent} onChange={(x) => f.set('percent', x)} suffix="%" invalid={!!f.errors.percent} /></Field>}
        {v.priceType !== 'porcentaje' && (
          <div className="sm:col-span-2 rounded-xl border border-line p-3">
            <div className="text-[13px] font-medium text-ink-2 mb-2">Cuotas</div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
              <Field label={`Total (${unitLabel})`}><NumberInput value={gen.total} onChange={(x) => setGen((g) => ({ ...g, total: x }))} /></Field>
              <Field label="Cuotas"><NumberInput value={gen.count} onChange={(x) => setGen((g) => ({ ...g, count: x }))} /></Field>
              <Field label="Primera"><Input type="date" value={gen.first} onChange={(e) => setGen((g) => ({ ...g, first: e.target.value }))} /></Field>
              <Field label="Cada (meses)"><NumberInput value={gen.every} onChange={(x) => setGen((g) => ({ ...g, every: x }))} /></Field>
              <Button onClick={generate} className="col-span-2 sm:col-span-1">Generar</Button>
            </div>
            <div className="mt-3 flex flex-col gap-2">
              {cuotas.map((c) => (
                <div key={c.id} className="grid grid-cols-[1fr_1fr_auto] sm:grid-cols-[150px_150px_1fr_auto] gap-2 items-center">
                  <Input type="date" value={c.dueDate} onChange={(e) => setCuota(c.id, { dueDate: e.target.value })} aria-label="Vencimiento" />
                  <NumberInput value={c.amount} onChange={(x) => setCuota(c.id, { amount: num(x) })} suffix={inKind ? unitLabel.split(' ')[0] : undefined} prefix={inKind ? undefined : unitLabel} />
                  <Input className="hidden sm:block" value={c.note} onChange={(e) => setCuota(c.id, { note: e.target.value })} aria-label="Detalle" />
                  <Button size="icon-sm" variant="ghost" aria-label="Quitar cuota" onClick={() => setCuotas((l) => l.filter((x) => x.id !== c.id))}><Trash2 className="size-3.5" /></Button>
                </div>
              ))}
              <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} className="self-start" onClick={() => setCuotas((l) => [...l, { id: uid('cu-'), dueDate: l.at(-1)?.dueDate ?? v.startDate, amount: 0, note: `Cuota ${l.length + 1}` }])}>Agregar cuota</Button>
            </div>
          </div>
        )}
        <Field label="Observaciones" className="sm:col-span-2"><Textarea rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} placeholder="Cláusulas, mejoras, quién paga el canon…" /></Field>
      </div>
    </Modal>
  )
}

/** Entrega (o recepción) de mercadería como pago de un arrendamiento en especie o porcentaje. Mueve stock. */
export function LeaseDeliveryForm({ lease, suggestedKg, onClose }: { lease: Lease; suggestedKg: number; onClose: () => void }) {
  const { db, today, transact } = useStore()
  const toast = useToast()
  const unit = lease.kindUnit ?? 'kg'
  const unitKg = lease.kindUnitKg || 1
  const out = lease.direction === 'tomado'
  const levels = stockLevels(db)
  // Entrega: el depósito con más de ese producto. Recepción: un galpón.
  const locFor = (pid: string) => out
    ? [...db.locations].sort((a, b) => (levels.get(`${pid}|${b.id}`) ?? 0) - (levels.get(`${pid}|${a.id}`) ?? 0))[0]?.id ?? ''
    : db.locations.find((l) => l.kind === 'Galpón')?.id ?? db.locations[0]?.id ?? ''
  const pid0 = lease.kindProductId ?? db.products[0]?.id ?? ''
  const f = useForm({ date: today, productId: pid0, locationId: locFor(pid0), qty: (Math.round((suggestedKg / unitKg) * 100) / 100 || '') as number | '' })
  const v = f.values
  const available = out ? (levels.get(`${v.productId}|${v.locationId}`) ?? 0) : Infinity
  const total = stockByProduct(levels).get(v.productId) ?? 0
  const save = () => {
    if (!f.validate({ qty: (x) => positive('La cantidad')(x) || (out && num(x) * unitKg > available + 0.01 ? `En ese depósito hay ${formatQty(Math.max(0, available), unit, db.settings.units)}` : undefined) })) return
    transact((d) => {
      d.adjustments.push({ id: uid('aj-'), date: v.date, productId: v.productId, locationId: v.locationId, kg: (out ? -1 : 1) * num(v.qty) * unitKg, reason: `${out ? 'Pago' : 'Cobro'} de arrendamiento ${lease.number} · ${lease.partyName}`, ref: { kind: 'lease', id: lease.id } })
    })
    toast({ tone: 'success', title: out ? 'Entrega registrada' : 'Recepción registrada', description: `${formatQty(num(v.qty) * unitKg, unit, db.settings.units)} · ${out ? 'sale' : 'entra'} del stock` })
    onClose()
  }
  return (
    <Modal open onClose={onClose} size="sm" icon={<PackageMinus className="size-4.5" />} title={out ? 'Entregar mercadería' : 'Recibir mercadería'} description={`${lease.number} · ${lease.partyName}`} footer={footer(onClose, save, out ? 'Registrar entrega' : 'Registrar recepción')}>
      <div className="grid gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Fecha"><Input type="date" value={v.date} max={today} onChange={(e) => f.set('date', e.target.value)} /></Field>
          <Field label={`Cantidad (${unit === 'kg' ? 'kg' : WEIGHT_UNITS.find((u) => u.key === unit)?.plural})`} required error={f.errors.qty}><NumberInput value={v.qty} onChange={(x) => f.set('qty', x)} invalid={!!f.errors.qty} /></Field>
        </div>
        <Field label="Producto"><Select value={v.productId} onChange={(e) => { f.set('productId', e.target.value); if (out) f.set('locationId', locFor(e.target.value)) }}>{db.products.map((p) => <option key={p.id} value={p.id}>{productLabel(p)}</option>)}</Select></Field>
        <Field label={out ? 'Sale del depósito' : 'Entra al depósito'} hint={out ? `Disponible ahí: ${formatQty(Math.max(0, available), unit, db.settings.units)} · total: ${formatQty(Math.max(0, total), unit, db.settings.units)}` : undefined}>
          <Select value={v.locationId} onChange={(e) => f.set('locationId', e.target.value)}>{db.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>
        </Field>
      </div>
    </Modal>
  )
}

/** Derecho de riego de un establecimiento (consorcio y hectáreas empadronadas). */
export function WaterRightForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const { db, insert, update } = useStore()
  const toast = useToast()
  const ex = db.waterRights.find((w) => w.id === id)
  const f = useForm({ fieldId: ex?.fieldId ?? db.fields[0]?.id ?? '', consortium: ex?.consortium ?? 'CORFO Río Colorado', rightHa: (ex?.rightHa ?? '') as number | '', notes: ex?.notes ?? '' })
  const v = f.values
  const field = db.fields.find((x) => x.id === v.fieldId)
  const save = () => {
    if (!f.validate({ consortium: required('El consorcio'), rightHa: (x) => positive('Las hectáreas')(x) || (field && num(x) > field.hectares ? `El establecimiento tiene ${field.hectares} ha` : undefined) })) return
    const data = { fieldId: v.fieldId, consortium: v.consortium.trim(), rightHa: num(v.rightHa), notes: v.notes }
    if (ex) update('waterRights', ex.id, data)
    else insert('waterRights', { ...data, id: uid('ri-') })
    toast({ tone: 'success', title: ex ? 'Derecho de riego actualizado' : 'Derecho de riego cargado', description: `${field?.name} · ${data.rightHa} ha` })
    onClose()
  }
  return (
    <Modal open onClose={onClose} size="sm" icon={<Droplets className="size-4.5" />} title={ex ? 'Editar derecho de riego' : 'Nuevo derecho de riego'} footer={footer(onClose, save, 'Guardar')}>
      <div className="grid gap-4">
        <Field label="Establecimiento"><Select value={v.fieldId} onChange={(e) => f.set('fieldId', e.target.value)}>{db.fields.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
        <Field label="Consorcio / ente" required error={f.errors.consortium}><Input value={v.consortium} onChange={(e) => f.set('consortium', e.target.value)} list="consortia" invalid={!!f.errors.consortium} /><datalist id="consortia"><option value="CORFO Río Colorado" /><option value="Consorcio de Riego Valle Inferior (IDEVI)" /><option value="Consorcio de Riego Río Colorado" /><option value="Perforación propia" /></datalist></Field>
        <Field label="Hectáreas con derecho" required error={f.errors.rightHa}><NumberInput value={v.rightHa} onChange={(x) => f.set('rightHa', x)} suffix="ha" invalid={!!f.errors.rightHa} /></Field>
        <Field label="Observaciones"><Textarea rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} placeholder="Número de padrón, compuerta, toma…" /></Field>
      </div>
    </Modal>
  )
}

/** Cuotas del canon de riego: una o varias de una vez (p. ej. 4 trimestrales). */
export function CanonForm({ waterRightId, onClose }: { waterRightId?: string; onClose: () => void }) {
  const { db, today, transact } = useStore()
  const toast = useToast()
  const f = useForm({ waterRightId: waterRightId ?? db.waterRights[0]?.id ?? '', amount: '' as number | '', count: 4 as number | '', first: today, every: 3 as number | '', currency: 'ARS' as Currency, label: `Canon ${today.slice(0, 4)}` })
  const v = f.values
  const save = () => {
    if (!f.validate({ waterRightId: required('El derecho de riego'), amount: positive('El importe de cada cuota'), count: (x) => (!(num(x) >= 1 && num(x) <= 24) ? 'Entre 1 y 24 cuotas' : undefined) })) return
    const n = num(v.count)
    transact((d) => {
      for (let i = 0; i < n; i++) {
        const dt = new Date(v.first + 'T00:00:00')
        dt.setMonth(dt.getMonth() + i * (num(v.every) || 1))
        d.canonInstallments.push({ id: uid('cn-'), waterRightId: v.waterRightId, period: n > 1 ? `${v.label} · ${i + 1}/${n}` : v.label, dueDate: dt.toISOString().slice(0, 10), amount: num(v.amount), currency: v.currency })
      }
    })
    toast({ tone: 'success', title: n > 1 ? `${plural(n, 'cuota', 'cuotas')} de canon cargadas` : 'Cuota de canon cargada' })
    onClose()
  }
  return (
    <Modal open onClose={onClose} size="sm" icon={<Droplets className="size-4.5" />} title="Cuotas del canon de riego" footer={footer(onClose, save, 'Cargar cuotas')}>
      <div className="grid gap-4">
        <Field label="Derecho de riego" error={f.errors.waterRightId}><Select value={v.waterRightId} onChange={(e) => f.set('waterRightId', e.target.value)}>{db.waterRights.map((w) => <option key={w.id} value={w.id}>{db.fields.find((x) => x.id === w.fieldId)?.name} · {w.consortium}</option>)}</Select></Field>
        <Field label="Período"><Input value={v.label} onChange={(e) => f.set('label', e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Importe por cuota" required error={f.errors.amount}><NumberInput value={v.amount} onChange={(x) => f.set('amount', x)} prefix={v.currency === 'USD' ? 'US$' : '$'} invalid={!!f.errors.amount} /></Field>
          <Field label="Moneda"><Select value={v.currency} onChange={(e) => f.set('currency', e.target.value as Currency)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Cantidad de cuotas" error={f.errors.count}><NumberInput value={v.count} onChange={(x) => f.set('count', x)} /></Field>
          <Field label="Cada (meses)"><NumberInput value={v.every} onChange={(x) => f.set('every', x)} /></Field>
        </div>
        <Field label="Primer vencimiento"><Input type="date" value={v.first} onChange={(e) => f.set('first', e.target.value)} /></Field>
      </div>
    </Modal>
  )
}

/** Turno de riego: qué lote, qué día y cuántas horas. */
export function TurnForm({ plotId, onClose }: { plotId?: string; onClose: () => void }) {
  const { db, today, insert } = useStore()
  const toast = useToast()
  const irrigable = db.plots.filter((p) => p.irrigable)
  const f = useForm({ plotId: plotId ?? irrigable[0]?.id ?? '', date: today, hours: 12 as number | '', notes: '' })
  const v = f.values
  const save = () => {
    if (!f.validate({ plotId: required('El lote'), hours: (x) => positive('Las horas')(x) || (num(x) > 72 ? 'Un turno no puede superar 72 horas' : undefined) })) return
    insert('irrigationTurns', { id: uid('tr-'), plotId: v.plotId, date: v.date, hours: num(v.hours), notes: v.notes.trim() })
    toast({ tone: 'success', title: 'Turno de riego registrado', description: `${db.plots.find((p) => p.id === v.plotId)?.name} · ${num(v.hours)} h` })
    onClose()
  }
  return (
    <Modal open onClose={onClose} size="sm" icon={<Droplets className="size-4.5" />} title="Registrar turno de riego" footer={footer(onClose, save, 'Registrar')}>
      <div className="grid gap-4">
        <Field label="Lote" required error={f.errors.plotId}><Select value={v.plotId} onChange={(e) => f.set('plotId', e.target.value)}>{irrigable.map((p) => <option key={p.id} value={p.id}>{db.fields.find((x) => x.id === p.fieldId)?.name} · {p.name}</option>)}</Select></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Fecha"><Input type="date" value={v.date} max={today} onChange={(e) => f.set('date', e.target.value)} /></Field>
          <Field label="Horas" required error={f.errors.hours}><NumberInput value={v.hours} onChange={(x) => f.set('hours', x)} suffix="h" invalid={!!f.errors.hours} /></Field>
        </div>
        <Field label="Observaciones"><Input value={v.notes} onChange={(e) => f.set('notes', e.target.value)} placeholder="Riego por surco, se cortó el agua…" /></Field>
      </div>
    </Modal>
  )
}
