import { AlertTriangle, Receipt, Sparkles } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useStore } from '@/data/store'
import { ACTIVITIES, PAYMENT_METHODS, SALE_STATUSES, type Activity, type Movement, type PaymentMethod, type Sale, type SaleStatus } from '@/data/types'
import { latestRefPrice, nextNo, productLabel, saleTotal, stockAt, stockLevels } from '@/data/selectors'
import { Button, Field, Input, Modal, NumberInput, Select, Textarea, useToast } from '@/components/ui'
import { useForm, num, positive, required } from '@/lib/useForm'
import { addDays, date, diffDays, kg, money, money2 } from '@/lib/format'
import { uid } from '@/lib/utils'
import { SectionTitle, Steps, SummaryBox } from './shared'

export function SaleForm({ id, clientId, onClose }: { id?: string; clientId?: string; onClose: () => void }) {
  const { db, idx, today, transact, nextNumber } = useStore()
  const toast = useToast()
  const existing = id ? db.sales.find((s) => s.id === id) : undefined
  const collectedSoFar = existing ? idx.collected.get(existing.id) ?? 0 : 0
  const levels = useMemo(() => stockLevels(db, { excludeSaleId: existing?.id }), [db, existing?.id])

  const defaultActivity = (pid: string, lid: string): Activity => {
    const p = idx.byId.product.get(pid)
    if (!p) return 'Reventa de cebolla'
    if (p.own && lid !== 'l-aco') return 'Producción propia'
    return p.line === 'Cebolla' ? 'Reventa de cebolla' : 'Otros productos'
  }
  // depósito por defecto: el de mayor stock del producto
  const bestLocation = (pid: string) => [...db.locations].sort((a, b) => stockAt(levels, pid, b.id) - stockAt(levels, pid, a.id))[0]?.id ?? ''

  const f = useForm({
    clientId: existing?.clientId ?? clientId ?? '',
    productId: existing?.productId ?? 'p-val',
    locationId: existing?.locationId ?? bestLocation('p-val'),
    date: existing?.date ?? today,
    kg: (existing?.kg ?? '') as number | '',
    pricePerKg: (existing?.pricePerKg ?? '') as number | '',
    expenses: (existing?.expenses ?? '') as number | '',
    collected: '' as number | '',
    status: (existing?.status ?? 'Entregada') as SaleStatus,
    activity: (existing?.activity ?? defaultActivity('p-val', bestLocation('p-val'))) as Activity,
    method: 'Transferencia' as PaymentMethod,
    accountId: 'a-nac',
    dueDate: existing?.dueDate ?? addDays(today, 30),
    notes: existing?.notes ?? '',
  })
  const v = f.values
  const available = stockAt(levels, v.productId, v.locationId)
  const total = Math.round(num(v.kg) * num(v.pricePerKg))
  const collected = existing ? collectedSoFar : num(v.collected)
  const balance = v.status === 'Anulada' ? 0 : Math.max(0, total - collected)
  const net = total - num(v.expenses)
  const overStock = num(v.kg) > available && v.status !== 'Anulada'

  // último precio de venta para sugerir
  const lastPrice = useMemo(() => {
    const s = [...db.sales].filter((x) => x.productId === v.productId && x.status !== 'Anulada').sort((a, b) => b.date.localeCompare(a.date))[0]
    return s?.pricePerKg
  }, [db.sales, v.productId])

  // Autocompletado: al elegir un cliente en una venta nueva se proponen los datos de su última venta
  const [suggested, setSuggested] = useState<string | null>(null)
  const onClient = (cid: string) => {
    f.set('clientId', cid)
    if (existing || !cid) return
    const last = [...db.sales].filter((x) => x.clientId === cid && x.status !== 'Anulada').sort((a, b) => b.date.localeCompare(a.date))[0]
    if (!last) { setSuggested(null); return }
    const loc = stockAt(levels, last.productId, last.locationId) > 0 ? last.locationId : bestLocation(last.productId)
    f.set('productId', last.productId)
    f.set('locationId', loc)
    f.set('activity', defaultActivity(last.productId, loc))
    if (!v.pricePerKg) f.set('pricePerKg', last.pricePerKg)
    f.set('dueDate', addDays(v.date, Math.max(0, diffDays(last.dueDate, last.date))))
    setSuggested(`Completado según la última venta a este cliente (${last.number}, ${date(last.date)}): producto, depósito, precio y plazo de cobro. Podés cambiar cualquier dato.`)
  }
  const ref = latestRefPrice(db, v.productId)
  const onProduct = (pid: string) => {
    const loc = bestLocation(pid)
    f.set('productId', pid)
    f.set('locationId', loc)
    f.set('activity', defaultActivity(pid, loc))
  }

  const STEPS = ['Operación', 'Cantidades', 'Cobro']
  const [step, setStep] = useState(0)
  const STEP_KEYS: string[][] = [["clientId", "productId", "locationId", "date"], ["kg", "pricePerKg"], ["collected"]]
  const allRules = () => ({
      clientId: required('El cliente'),
      productId: required('El producto'),
      locationId: required('El depósito'),
      date: required('La fecha'),
      kg: (x) => positive('La cantidad')(x) || (overStock ? `Stock insuficiente: hay ${kg(available)} disponibles` : undefined),
      pricePerKg: positive('El precio'),
      collected: (x) => (!existing && num(x) > total ? 'El cobro no puede superar el total' : undefined),
  }) as Parameters<typeof f.validate>[0]
  const pick = (keys: string[]) => Object.fromEntries(Object.entries(allRules()).filter(([k]) => keys.includes(k))) as Parameters<typeof f.validate>[0]
  const next = () => {
    if (f.validate(pick(STEP_KEYS[step]))) setStep(step + 1)
    else toast({ tone: 'error', title: 'Completá los datos marcados para continuar' })
  }
  const save = () => {
    // valida etapa por etapa y lleva al usuario a la primera con errores
    for (let i = 0; i < STEP_KEYS.length; i++) {
      if (!f.validate(pick(STEP_KEYS[i]))) { setStep(i); toast({ tone: 'error', title: 'Revisá los datos marcados', description: `Etapa ${i + 1}: ${STEPS[i]}` }); return }
    }
    const ok = f.validate(allRules())
    if (!ok) {
      toast({ tone: 'error', title: 'No se pudo registrar la venta', description: overStock ? 'La cantidad supera el stock disponible.' : 'Revisá los campos marcados.' })
      return
    }
    const data = {
      clientId: v.clientId, productId: v.productId, locationId: v.locationId, date: v.date, kg: num(v.kg), pricePerKg: num(v.pricePerKg),
      expenses: num(v.expenses), status: v.status, activity: v.activity, dueDate: v.dueDate, notes: v.notes.trim(),
    }
    const cli = idx.byId.client.get(v.clientId)!
    const product = idx.byId.product.get(v.productId)!
    const now = new Date().toISOString()
    if (existing) {
      if (saleTotal({ ...existing, ...data }) < collectedSoFar) {
        toast({ tone: 'error', title: 'El total no puede ser menor a lo ya cobrado', description: `Cobrado: ${money(collectedSoFar)}` })
        return
      }
      transact((d) => {
        Object.assign(d.sales.find((x) => x.id === existing.id)!, data)
        // gastos asociados: sincroniza el egreso vinculado
        const expMov = d.movements.find((m) => m.link?.id === existing.id && m.type === 'egreso')
        if (expMov && data.expenses > 0) expMov.amount = data.expenses
        else if (expMov && data.expenses === 0) d.movements = d.movements.filter((m) => m !== expMov)
        else if (!expMov && data.expenses > 0) {
          d.movements.push({
            id: uid('m-'), number: nextNo(d.movements, 'M-', 5), type: 'egreso', date: data.date, amount: data.expenses, categoryId: 'c-fle', activity: data.activity,
            accountId: 'a-gal', method: 'Transferencia', description: `Gastos venta ${existing.number} — ${cli.name}`, receipt: '', notes: '', link: { kind: 'sale', id: existing.id }, createdAt: now,
          } as Movement)
        }
      })
      toast({ tone: 'success', title: `Venta ${existing.number} actualizada` })
    } else {
      const number = nextNumber('sales')
      const sid = uid('sa-')
      transact((d) => {
        d.sales.push({ ...data, id: sid, number, createdAt: now } as Sale)
        if (num(v.collected) > 0) {
          d.movements.push({
            id: uid('m-'), number: nextNo(d.movements, 'M-', 5), type: 'ingreso', date: v.date, amount: num(v.collected), categoryId: product.line === 'Cebolla' ? 'c-vcb' : 'c-vot',
            activity: data.activity, accountId: v.accountId, method: v.method, description: `${num(v.collected) >= total ? 'Cobro' : 'Cobro parcial'} venta ${number} — ${cli.name}`,
            receipt: '', notes: '', link: { kind: 'sale', id: sid }, partyId: v.clientId, createdAt: now,
          } as Movement)
        }
        if (data.expenses > 0) {
          d.movements.push({
            id: uid('m-'), number: nextNo(d.movements, 'M-', 5), type: 'egreso', date: v.date, amount: data.expenses, categoryId: 'c-fle', activity: data.activity,
            accountId: 'a-gal', method: 'Transferencia', description: `Gastos venta ${number} — ${cli.name}`, receipt: '', notes: '', link: { kind: 'sale', id: sid }, createdAt: now,
          } as Movement)
        }
      })
      toast({ tone: 'success', title: `Venta ${number} registrada`, description: `${kg(data.kg)} de ${productLabel(product)} · quedan ${kg(available - data.kg)}` })
    }
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      icon={<Receipt className="size-4.5" />}
      title={existing ? `Editar venta ${existing.number}` : 'Nueva venta'}
      description="La mercadería se descuenta del stock del depósito de origen."
      footer={
        <>
          {step > 0 ? <Button onClick={() => setStep(step - 1)}>Atrás</Button> : <Button onClick={onClose}>Cancelar</Button>}
          {existing && step < STEPS.length - 1 && <Button onClick={save}>Guardar cambios</Button>}
          {step < STEPS.length - 1 ? <Button variant="primary" onClick={next}>Siguiente</Button> : <Button variant="primary" onClick={save}>{existing ? 'Guardar cambios' : 'Registrar venta'}</Button>}
        </>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_260px] gap-6">
        <div className="min-w-0">
        <Steps steps={STEPS} current={step} onJump={setStep} />
        <div key={step} className="grid grid-cols-1 sm:grid-cols-2 gap-4 content-start animate-fade-in">
          <div className={step === 0 ? 'contents' : 'hidden'}>
          <SectionTitle>Operación</SectionTitle>
          <Field label="Cliente" required error={f.errors.clientId} className="sm:col-span-2">
            <Select value={v.clientId} onChange={(e) => onClient(e.target.value)} placeholder="Seleccioná un cliente" invalid={!!f.errors.clientId}>
              {db.clients.map((c) => <option key={c.id} value={c.id}>{c.name} — {c.city}</option>)}
            </Select>
          </Field>
          {suggested && <div className="sm:col-span-2 flex items-start gap-2 rounded-lg bg-brand-50 text-brand-800 px-3 py-2 text-[12.5px]"><Sparkles className="size-4 shrink-0 mt-px" />{suggested}</div>}
          <Field label="Producto" required>
            <Select value={v.productId} onChange={(e) => onProduct(e.target.value)}>
              {db.products.map((p) => <option key={p.id} value={p.id}>{productLabel(p)}</option>)}
            </Select>
          </Field>
          <Field label="Fecha" required error={f.errors.date}>
            <Input type="date" value={v.date} max={today} onChange={(e) => f.set('date', e.target.value)} />
          </Field>
          <Field label="Depósito de origen" required className="sm:col-span-2" hint={<span>Disponible: <b className={available > 0 ? 'text-ink' : 'text-negative'}>{kg(available)}</b></span>}>
            <Select value={v.locationId} onChange={(e) => { f.set('locationId', e.target.value); f.set('activity', defaultActivity(v.productId, e.target.value)) }}>
              {db.locations.map((l) => <option key={l.id} value={l.id}>{l.name} — {kg(stockAt(levels, v.productId, l.id))}</option>)}
            </Select>
          </Field>
          </div>
          <div className={step === 1 ? 'contents' : 'hidden'}>
          <SectionTitle>Cantidades y precio</SectionTitle>
          <Field label="Cantidad" required error={f.errors.kg}>
            <NumberInput value={v.kg} onChange={(x) => f.set('kg', x)} suffix="kg" invalid={!!f.errors.kg || overStock} step="1" />
          </Field>
          <Field label="Precio por kg" required error={f.errors.pricePerKg} hint={<span className="flex flex-col gap-0.5">
              {lastPrice && !v.pricePerKg && <button type="button" className="text-brand-700 hover:underline cursor-pointer text-left" onClick={() => f.set('pricePerKg', lastPrice)}>Usar último precio ({money2(lastPrice)})</button>}
              {ref && <span>Referencia de mercado: <b className="tabular">{money2(ref.price)}</b> · {date(ref.date)}{num(v.pricePerKg) > 0 && <span className={num(v.pricePerKg) >= ref.price ? 'text-positive' : 'text-warning'}> ({num(v.pricePerKg) >= ref.price ? '+' : ''}{Math.round(((num(v.pricePerKg) - ref.price) / ref.price) * 100)}%)</span>}</span>}
            </span>}>
            <NumberInput value={v.pricePerKg} onChange={(x) => f.set('pricePerKg', x)} prefix="$" invalid={!!f.errors.pricePerKg} />
          </Field>
          {overStock && (
            <div className="sm:col-span-2 flex items-center gap-2 rounded-lg bg-negative-soft text-negative px-3 py-2 text-[12.5px]">
              <AlertTriangle className="size-4 shrink-0" /> La cantidad supera el stock disponible en este depósito ({kg(available)}).
            </div>
          )}
          <Field label="Gastos asociados" hint="Flete, comisiones, descarga a nuestro cargo.">
            <NumberInput value={v.expenses} onChange={(x) => f.set('expenses', x)} prefix="$" />
          </Field>
          <Field label="Actividad">
            <Select value={v.activity} onChange={(e) => f.set('activity', e.target.value as Activity)}>
              {ACTIVITIES.filter((a) => a !== 'Administración').map((a) => <option key={a}>{a}</option>)}
            </Select>
          </Field>
          </div>
          <div className={step === 2 ? 'contents' : 'hidden'}>
          <SectionTitle>Cobro y estado</SectionTitle>
          {existing ? (
            <div className="sm:col-span-2 rounded-lg bg-subtle border border-line px-3 py-2.5 text-[12.5px] text-muted">
              Cobrado hasta ahora: <b className="text-ink tabular">{money(collectedSoFar)}</b>. Para nuevos cobros usá <b>Registrar cobro</b>.
            </div>
          ) : (
            <>
              <Field label="Importe cobrado" error={f.errors.collected} hint={total > 0 ? <button type="button" className="text-brand-700 hover:underline cursor-pointer" onClick={() => f.set('collected', total)}>Cobrar total ({money(total)})</button> : undefined}>
                <NumberInput value={v.collected} onChange={(x) => f.set('collected', x)} prefix="$" invalid={!!f.errors.collected} />
              </Field>
              <Field label="Medio de cobro">
                <Select value={v.method} onChange={(e) => f.set('method', e.target.value as PaymentMethod)}>
                  {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
                </Select>
              </Field>
              <Field label="Cuenta de destino">
                <Select value={v.accountId} onChange={(e) => f.set('accountId', e.target.value)}>
                  {db.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </Select>
              </Field>
            </>
          )}
          <Field label="Vencimiento de cobro">
            <Input type="date" value={v.dueDate} onChange={(e) => f.set('dueDate', e.target.value)} />
          </Field>
          <Field label="Estado de la operación">
            <Select value={v.status} onChange={(e) => f.set('status', e.target.value as SaleStatus)}>
              {SALE_STATUSES.map((s) => <option key={s}>{s}</option>)}
            </Select>
          </Field>
          <Field label="Observaciones" className="sm:col-span-2">
            <Textarea rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} placeholder="Calibre, remito, transporte…" />
          </Field>
          </div>
        </div>
        </div>
        <div className="lg:sticky lg:top-0 self-start flex flex-col gap-3">
          <SummaryBox
            rows={[
              { label: 'Cantidad', value: kg(num(v.kg)) },
              { label: 'Precio por kg', value: money2(num(v.pricePerKg)) },
              { label: 'Total de la venta', value: money(total), strong: true },
              { label: existing ? 'Cobrado' : 'Importe cobrado', value: money(collected), tone: 'positive' },
              { label: 'Saldo pendiente', value: money(balance), tone: balance > 0 ? 'warning' : 'muted' },
            ]}
          />
          <SummaryBox
            rows={[
              { label: 'Gastos asociados', value: `− ${money(num(v.expenses))}` },
              { label: 'Ingreso neto', value: money(net), strong: true, tone: net >= 0 ? undefined : 'negative' },
              { label: 'Stock luego de la venta', value: kg(Math.max(0, available - num(v.kg))), tone: overStock ? 'negative' : 'muted' },
            ]}
          />
        </div>
      </div>
    </Modal>
  )
}
