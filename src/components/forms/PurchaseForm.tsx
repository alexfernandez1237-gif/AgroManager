import { ShoppingCart, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { useStore } from '@/data/store'
import { PAYMENT_METHODS, type Movement, type PaymentMethod, type Purchase } from '@/data/types'
import { nextNo, productLabel, purchaseTotal } from '@/data/selectors'
import { Button, Field, Input, Modal, NumberInput, Select, Textarea, useToast } from '@/components/ui'
import { useForm, num, positive, required } from '@/lib/useForm'
import { addDays, date, diffDays, kg, money, money2 } from '@/lib/format'
import { uid } from '@/lib/utils'
import { SectionTitle, Steps, SummaryBox } from './shared'

export function PurchaseForm({ id, supplierId, onClose }: { id?: string; supplierId?: string; onClose: () => void }) {
  const { db, idx, today, transact, nextNumber } = useStore()
  const toast = useToast()
  const existing = id ? db.purchases.find((p) => p.id === id) : undefined
  const paidSoFar = existing ? idx.paid.get(existing.id) ?? 0 : 0
  const f = useForm({
    supplierId: existing?.supplierId ?? supplierId ?? '',
    productId: existing?.productId ?? 'p-val',
    locationId: existing?.locationId ?? 'l-aco',
    date: existing?.date ?? today,
    kg: (existing?.kg ?? '') as number | '',
    pricePerKg: (existing?.pricePerKg ?? '') as number | '',
    freight: (existing?.freight ?? '') as number | '',
    extraCosts: (existing?.extraCosts ?? '') as number | '',
    paid: '' as number | '',
    method: 'Transferencia' as PaymentMethod,
    accountId: 'a-gal',
    dueDate: existing?.dueDate ?? addDays(today, 30),
    notes: existing?.notes ?? '',
  })
  const v = f.values
  const subtotal = num(v.kg) * num(v.pricePerKg)
  const total = Math.round(subtotal + num(v.freight) + num(v.extraCosts))
  const paid = existing ? paidSoFar : num(v.paid)
  const balance = Math.max(0, total - paid)
  const costPerKg = num(v.kg) ? total / num(v.kg) : 0
  const merchandise = db.products

  const STEPS = ['Operación', 'Cantidades', 'Pago']
  const [step, setStep] = useState(0)
  const STEP_KEYS: string[][] = [["supplierId", "productId", "locationId", "date"], ["kg", "pricePerKg"], ["paid"]]
  const allRules = () => ({
      supplierId: required('El proveedor'),
      productId: required('El producto'),
      locationId: required('El destino'),
      date: required('La fecha'),
      kg: positive('La cantidad'),
      pricePerKg: positive('El precio'),
      paid: (x) => (!existing && num(x) > total ? 'El pago no puede superar el total' : undefined),
  }) as Parameters<typeof f.validate>[0]
  const pick = (keys: string[]) => Object.fromEntries(Object.entries(allRules()).filter(([k]) => keys.includes(k))) as Parameters<typeof f.validate>[0]
  const next = () => {
    if (f.validate(pick(STEP_KEYS[step]))) setStep(step + 1)
    else toast({ tone: 'error', title: 'Completá los datos marcados para continuar' })
  }
  // Autocompletado: al elegir un proveedor en una compra nueva se proponen los datos de su última compra
  const [suggested, setSuggested] = useState<string | null>(null)
  const onSupplier = (sid: string) => {
    f.set('supplierId', sid)
    if (existing || !sid) return
    const last = [...db.purchases].filter((x) => x.supplierId === sid).sort((a, b) => b.date.localeCompare(a.date))[0]
    if (!last) { setSuggested(null); return }
    f.set('productId', last.productId)
    f.set('locationId', last.locationId)
    if (!v.pricePerKg) f.set('pricePerKg', last.pricePerKg)
    f.set('dueDate', addDays(v.date, Math.max(0, diffDays(last.dueDate, last.date))))
    setSuggested(`Completado según la última compra a este proveedor (${last.number}, ${date(last.date)}): producto, destino, precio y plazo. Podés cambiar cualquier dato.`)
  }

  const save = () => {
    // valida etapa por etapa y lleva al usuario a la primera con errores
    for (let i = 0; i < STEP_KEYS.length; i++) {
      if (!f.validate(pick(STEP_KEYS[i]))) { setStep(i); toast({ tone: 'error', title: 'Revisá los datos marcados', description: `Etapa ${i + 1}: ${STEPS[i]}` }); return }
    }
    const ok = f.validate(allRules())
    if (!ok) {
      toast({ tone: 'error', title: 'Revisá los datos de la compra' })
      return
    }
    const data = {
      supplierId: v.supplierId, productId: v.productId, locationId: v.locationId, date: v.date, kg: num(v.kg), pricePerKg: num(v.pricePerKg),
      freight: num(v.freight), extraCosts: num(v.extraCosts), dueDate: v.dueDate, notes: v.notes.trim(),
    }
    const sup = idx.byId.supplier.get(v.supplierId)!
    if (existing) {
      if (purchaseTotal({ ...existing, ...data }) < paidSoFar) {
        toast({ tone: 'error', title: 'El total no puede ser menor a lo ya pagado', description: `Pagado: ${money(paidSoFar)}` })
        return
      }
      transact((d) => {
        const p = d.purchases.find((x) => x.id === existing.id)!
        Object.assign(p, data)
      })
      toast({ tone: 'success', title: `Compra ${existing.number} actualizada` })
    } else {
      const number = nextNumber('purchases')
      const pid = uid('pu-')
      const product = idx.byId.product.get(v.productId)!
      transact((d) => {
        d.purchases.push({ ...data, id: pid, number, createdAt: new Date().toISOString() } as Purchase)
        if (num(v.paid) > 0) {
          d.movements.push({
            id: uid('m-'), number: nextNo(d.movements, 'M-', 5), type: 'egreso', date: v.date, amount: num(v.paid), categoryId: 'c-mer',
            activity: product.line === 'Cebolla' ? 'Reventa de cebolla' : 'Otros productos', accountId: v.accountId, method: v.method,
            description: `${num(v.paid) >= total ? 'Pago' : 'Pago a cuenta'} compra ${number} — ${sup.name}`, receipt: '', notes: '',
            link: { kind: 'purchase', id: pid }, partyId: v.supplierId, createdAt: new Date().toISOString(),
          } as Movement)
        }
      })
      toast({ tone: 'success', title: `Compra ${number} registrada`, description: `${kg(data.kg)} de ${productLabel(product)} · stock actualizado` })
    }
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      icon={<ShoppingCart className="size-4.5" />}
      title={existing ? `Editar compra ${existing.number}` : 'Nueva compra'}
      description="La mercadería ingresa al stock del depósito de destino."
      footer={
        <>
          {step > 0 ? <Button onClick={() => setStep(step - 1)}>Atrás</Button> : <Button onClick={onClose}>Cancelar</Button>}
          {existing && step < STEPS.length - 1 && <Button onClick={save}>Guardar cambios</Button>}
          {step < STEPS.length - 1 ? <Button variant="primary" onClick={next}>Siguiente</Button> : <Button variant="primary" onClick={save}>{existing ? 'Guardar cambios' : 'Registrar compra'}</Button>}
        </>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_260px] gap-6">
        <div className="min-w-0">
        <Steps steps={STEPS} current={step} onJump={setStep} />
        <div key={step} className="grid grid-cols-1 sm:grid-cols-2 gap-4 content-start animate-fade-in">
          <div className={step === 0 ? 'contents' : 'hidden'}>
          <SectionTitle>Operación</SectionTitle>
          <Field label="Proveedor" required error={f.errors.supplierId} className="sm:col-span-2">
            <Select value={v.supplierId} onChange={(e) => onSupplier(e.target.value)} placeholder="Seleccioná un proveedor" invalid={!!f.errors.supplierId}>
              {db.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} — {s.type}</option>)}
            </Select>
          </Field>
          {suggested && <div className="sm:col-span-2 flex items-start gap-2 rounded-lg bg-brand-50 text-brand-800 px-3 py-2 text-[12.5px]"><Sparkles className="size-4 shrink-0 mt-px" />{suggested}</div>}
          <Field label="Producto" required error={f.errors.productId}>
            <Select value={v.productId} onChange={(e) => f.set('productId', e.target.value)}>
              {merchandise.map((p) => <option key={p.id} value={p.id}>{productLabel(p)}</option>)}
            </Select>
          </Field>
          <Field label="Fecha" required error={f.errors.date}>
            <Input type="date" value={v.date} max={today} onChange={(e) => f.set('date', e.target.value)} />
          </Field>
          <Field label="Depósito de destino" required>
            <Select value={v.locationId} onChange={(e) => f.set('locationId', e.target.value)}>
              {db.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </Select>
          </Field>
          <Field label="Vencimiento de pago">
            <Input type="date" value={v.dueDate} onChange={(e) => f.set('dueDate', e.target.value)} />
          </Field>
          </div>
          <div className={step === 1 ? 'contents' : 'hidden'}>
          <SectionTitle>Cantidades y costos</SectionTitle>
          <Field label="Cantidad" required error={f.errors.kg}>
            <NumberInput value={v.kg} onChange={(x) => f.set('kg', x)} suffix="kg" invalid={!!f.errors.kg} step="1" />
          </Field>
          <Field label="Precio por kg" required error={f.errors.pricePerKg}>
            <NumberInput value={v.pricePerKg} onChange={(x) => f.set('pricePerKg', x)} prefix="$" invalid={!!f.errors.pricePerKg} />
          </Field>
          <Field label="Flete">
            <NumberInput value={v.freight} onChange={(x) => f.set('freight', x)} prefix="$" />
          </Field>
          <Field label="Gastos adicionales" hint="Descarga, bolsas, comisiones.">
            <NumberInput value={v.extraCosts} onChange={(x) => f.set('extraCosts', x)} prefix="$" />
          </Field>
          </div>
          <div className={step === 2 ? 'contents' : 'hidden'}>
          <SectionTitle>Pago</SectionTitle>
          {existing ? (
            <div className="sm:col-span-2 rounded-lg bg-subtle border border-line px-3 py-2.5 text-[12.5px] text-muted">
              Pagado hasta ahora: <b className="text-ink tabular">{money(paidSoFar)}</b>. Para nuevos pagos usá <b>Registrar pago</b> desde el detalle de la compra.
            </div>
          ) : (
            <>
              <Field label="Importe pagado" error={f.errors.paid} hint={total > 0 ? <button type="button" className="text-brand-700 hover:underline cursor-pointer" onClick={() => f.set('paid', total)}>Pagar total ({money(total)})</button> : undefined}>
                <NumberInput value={v.paid} onChange={(x) => f.set('paid', x)} prefix="$" invalid={!!f.errors.paid} />
              </Field>
              <Field label="Medio de pago">
                <Select value={v.method} onChange={(e) => f.set('method', e.target.value as PaymentMethod)}>
                  {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
                </Select>
              </Field>
              <Field label="Cuenta de origen" className="sm:col-span-2">
                <Select value={v.accountId} onChange={(e) => f.set('accountId', e.target.value)}>
                  {db.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </Select>
              </Field>
            </>
          )}
          <Field label="Observaciones" className="sm:col-span-2">
            <Textarea rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} placeholder="Calidad, calibre, condiciones…" />
          </Field>
          </div>
        </div>
        </div>
        <div className="lg:sticky lg:top-0 self-start flex flex-col gap-3">
          <SummaryBox
            rows={[
              { label: 'Mercadería', value: money(subtotal) },
              { label: 'Flete', value: money(num(v.freight)) },
              { label: 'Gastos adicionales', value: money(num(v.extraCosts)) },
              { label: 'Total de la operación', value: money(total), strong: true },
              { label: existing ? 'Pagado' : 'Importe pagado', value: money(paid), tone: 'positive' },
              { label: 'Saldo pendiente', value: money(balance), tone: balance > 0 ? 'warning' : 'muted' },
            ]}
          />
          <div className="rounded-xl border border-line px-4 py-3 text-[12.5px] text-muted">
            Costo final por kg
            <div className="text-[18px] font-semibold text-ink tabular mt-0.5">{money2(costPerKg)}</div>
            <div className="mt-1">incluye flete y gastos</div>
          </div>
        </div>
      </div>
    </Modal>
  )
}
