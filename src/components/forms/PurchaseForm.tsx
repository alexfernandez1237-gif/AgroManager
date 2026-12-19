import { ShoppingCart, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { useStore } from '@/data/store'
import { cat, pickAccount, pickLocation, pickProduct } from '@/data/defaults'
import { PAYMENT_METHODS, PAYMENT_TERMS, PURCHASE_CONDITIONS, type Currency, type PurchaseCondition, type Movement, type PaymentMethod, type Purchase, type UnitKey } from '@/data/types'
import { convert, formatMoney, suggestedRate, validateRate } from '@/lib/currency'
import { formatQty } from '@/lib/units'
import { CurrencyFields, PriceField, QtyField, unitWeight } from './trade-inputs'
import { PartyForm } from './PartyForm'
import { nextNo, productLabel, purchaseBalance, purchaseTotal, buildIndex, settledARS } from '@/data/selectors'
import { applyOnAccount, onAccountOf, unusualKg } from '@/lib/commercial'
import { Button, Field, Input, Modal, NumberInput, Select, Textarea, useConfirm, useToast } from '@/components/ui'
import { mixupHint, perUnitLabel, purchasePriceCheck } from '@/lib/prices'
import { duplicatePurchase } from '@/lib/duplicates'
import { useForm, num, positive, required } from '@/lib/useForm'
import { addDays, date, diffDays, kg, money, money2 } from '@/lib/format'
import { uid } from '@/lib/utils'
import { useOverdraftGuard } from './guards'
import { SectionTitle, Steps, SummaryBox } from './shared'

export function PurchaseForm({ id, supplierId, onClose }: { id?: string; supplierId?: string; onClose: () => void }) {
  const { db, idx, today, transact, nextNumber } = useStore()
  const toast = useToast()
  const confirm = useConfirm()
  const overdraft = useOverdraftGuard()
  const [newSupplier, setNewSupplier] = useState(false)
  const existing = id ? db.purchases.find((p) => p.id === id) : undefined
  const paidSoFar = existing ? idx.paid.get(existing.id) ?? 0 : 0
  const f = useForm({
    supplierId: existing?.supplierId ?? supplierId ?? '',
    productId: existing?.productId ?? pickProduct(db, 'p-val'),
    locationId: existing?.locationId ?? pickLocation(db, 'l-aco', 'Galpón'),
    date: existing?.date ?? today,
    // Cantidad y precio en la unidad y moneda de la operación (se guardan en kg y precio por kg).
    kg: (existing ? existing.kg / (existing.unitKg || 1) : '') as number | '',
    pricePerKg: (existing ? existing.pricePerKg * (existing.unitKg || 1) : '') as number | '',
    unit: (existing?.unit ?? 'kg') as UnitKey,
    currency: (existing?.currency ?? 'ARS') as Currency,
    fxRate: (existing?.fxRate ?? suggestedRate(db.fxRates, existing?.date ?? today) ?? '') as number | '',
    freight: (existing?.freight ?? '') as number | '',
    extraCosts: (existing?.extraCosts ?? '') as number | '',
    paid: '' as number | '',
    method: 'Transferencia' as PaymentMethod,
    accountId: pickAccount(db, 'a-gal', 'Banco'),
    dueDate: existing?.dueDate ?? addDays(today, 30),
    notes: existing?.notes ?? '',
    condition: (existing?.condition ?? '') as PurchaseCondition | '',
    terms: existing?.terms ?? '',
    renspa: existing?.origin?.renspa ?? '',
    place: existing?.origin?.place ?? '',
    useAdvances: true,
  })
  const v = f.values
  const w = existing && existing.unit === v.unit ? existing.unitKg || 1 : unitWeight(v.unit, db.settings.units)
  const kgV = num(v.kg) * w
  const ppk = w ? num(v.pricePerKg) / w : 0
  const usd = v.currency === 'USD'
  const rate = num(v.fxRate)
  const fm = (n: number) => formatMoney(n, v.currency)
  const subtotal = kgV * ppk
  const rnd = (n: number) => (usd ? Math.round(n * 100) / 100 : Math.round(n))
  const total = rnd(subtotal + num(v.freight) + num(v.extraCosts))
  // Anticipos dados a este proveedor que todavía no se imputaron (solo en compras nuevas).
  const advances = existing || !v.supplierId ? [] : onAccountOf(db, v.supplierId).filter((m) => m.type === 'egreso')
  const advanceValue = advances.reduce((t, m) => t + settledARS(m, { currency: v.currency, fxRate: rate }), 0) / (usd ? rate || 1 : 1)
  const advanceApplied = v.useAdvances ? Math.min(rnd(advanceValue), total) : 0
  const paid = existing ? paidSoFar / (usd ? existing.fxRate || rate || 1 : 1) : num(v.paid) + advanceApplied
  const balance = Math.max(0, total - paid)
  const costPerKg = kgV ? total / kgV : 0
  const merchandise = db.products

  const STEPS = ['Operación', 'Cantidades', 'Pago']
  const [step, setStep] = useState(0)
  const STEP_KEYS: string[][] = [["supplierId", "productId", "locationId", "date", "renspa"], ["kg", "pricePerKg", "fxRate"], ["paid"]]
  const allRules = () => ({
      supplierId: required('El proveedor'),
      productId: required('El producto'),
      locationId: required('El destino'),
      date: required('La fecha'),
      kg: positive('La cantidad'),
      pricePerKg: positive('El precio'),
      fxRate: (x) => (usd ? validateRate(x === '' ? '' : Number(x)) : undefined),
      paid: (x) => (!existing && num(x) > total - advanceApplied + 0.001 ? (advanceApplied > 0 ? `Con los anticipos imputados, el saldo es ${fm(total - advanceApplied)}` : 'El pago no puede superar el total') : undefined),
      renspa: (x) => (String(x).trim() && !/^[\d./ -]{8,25}$/.test(String(x).trim()) ? 'El RENSPA tiene números, puntos y barras (ej.: 06.882.0.00123/00)' : undefined),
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
    if (!v.pricePerKg && last.currency === v.currency) f.set('pricePerKg', last.pricePerKg * (last.unitKg || 1))
    f.set('unit', last.unit); f.set('currency', last.currency)
    f.set('dueDate', addDays(v.date, Math.max(0, diffDays(last.dueDate, last.date))))
    if (last.condition) f.set('condition', last.condition)
    if (last.terms) f.set('terms', last.terms)
    if (last.origin?.renspa) f.set('renspa', last.origin.renspa)
    setSuggested(`Completado según la última compra a este proveedor (${last.number}, ${date(last.date)}): producto, destino, precio, condiciones y plazo. Podés cambiar cualquier dato.`)
  }

  const save = async () => {
    // valida etapa por etapa y lleva al usuario a la primera con errores
    for (let i = 0; i < STEP_KEYS.length; i++) {
      if (!f.validate(pick(STEP_KEYS[i]))) { setStep(i); toast({ tone: 'error', title: 'Revisá los datos marcados', description: `Etapa ${i + 1}: ${STEPS[i]}` }); return }
    }
    const ok = f.validate(allRules())
    if (!ok) {
      toast({ tone: 'error', title: 'Revisá los datos de la compra' })
      return
    }
    // La misma compra ya cargada (el guardado pareció no andar, o se tocó dos veces).
    const twin = existing ? undefined : duplicatePurchase(db, { supplierId: v.supplierId, productId: v.productId, kg: kgV, date: v.date })
    if (twin) {
      const go = await confirm({
        title: `Ya hay una compra igual: ${twin.number}`,
        description: `${idx.byId.supplier.get(v.supplierId)?.name ?? 'Mismo proveedor'}, ${kg(twin.kg)} el ${date(twin.date)}. Si es otra entrega, registrala igual.`,
        confirmLabel: 'Registrar otra',
      })
      if (!go) return
    }
    // Cantidad desproporcionada: típico de cargar kilos con la unidad en bolsas o toneladas.
    if (!existing || existing.kg !== kgV) {
      const past = db.purchases.filter((x) => x.id !== existing?.id && x.productId === v.productId).sort((a, b) => b.date.localeCompare(a.date)).map((x) => x.kg)
      const odd = unusualKg(past, kgV)
      if (odd) {
        const go = await confirm({
          title: `¿Son ${kg(kgV)}?`,
          description: `Cargaste ${formatQty(kgV, v.unit, db.settings.units)}${v.unit === 'kg' ? '' : `, que son ${kg(kgV)}`}${odd.max ? `: más de 10 veces tu mayor compra reciente de este producto (${kg(odd.max)})` : ''}. Revisá la cantidad y la unidad.`,
          confirmLabel: 'Registrar igual',
        })
        if (!go) { setStep(1); return }
      }
    }
    // Precio muy lejos de lo normal: casi siempre es un error de unidad (por kg vs. por bin o bolsa).
    const priceChanged = !existing || existing.pricePerKg !== ppk || existing.unit !== v.unit
    const chk = priceChanged ? purchasePriceCheck(db, { productId: v.productId, date: v.date, pricePerKg: ppk, currency: v.currency, kg: kgV }, existing?.id) : undefined
    if (chk) {
      const times = chk.ratio >= 1 ? chk.ratio : 1 / chk.ratio
      const go = await confirm({
        title: `El costo es ${times >= 10 ? Math.round(times) : times.toFixed(1).replace('.', ',')} veces ${chk.ratio < 1 ? 'más bajo' : 'más alto'} de lo normal`,
        description: `Cargaste ${fm(num(v.pricePerKg))} por ${perUnitLabel(v.unit)} (${usd ? `US$\u00a0${ppk.toLocaleString('es-AR', { maximumFractionDigits: 3 })}` : money2(ppk)} por kg) y ${chk.source === 'mercado' ? `la referencia del mercado del ${date(chk.date!)}` : 'tus últimas compras de este producto'} ${chk.source === 'mercado' ? 'es' : 'rondan'} ${usd ? `US$\u00a0${chk.perKg.toLocaleString('es-AR', { maximumFractionDigits: 3 })}` : money2(chk.perKg)} por kg.${mixupHint(db, chk.ratio, v.unit) || ` Revisá la unidad (${perUnitLabel(v.unit)}) y el precio.`}`,
        confirmLabel: 'Registrar igual',
      })
      if (!go) { setStep(1); return }
    }
    if (!existing && num(v.paid) > 0) {
      const accCur = db.accounts.find((a) => a.id === v.accountId)?.currency ?? 'ARS'
      const out = convert(num(v.paid), v.currency, accCur, rate || suggestedRate(db.fxRates, v.date) || 0)
      if (!(await overdraft(v.accountId, out))) return
    }
    const data = {
      supplierId: v.supplierId, productId: v.productId, locationId: v.locationId, date: v.date, kg: kgV, pricePerKg: ppk,
      unit: v.unit, unitKg: w, currency: v.currency, fxRate: usd ? rate : suggestedRate(db.fxRates, v.date) ?? undefined,
      freight: num(v.freight), extraCosts: num(v.extraCosts), dueDate: v.dueDate, notes: v.notes.trim(),
      condition: v.condition || undefined, terms: v.terms.trim() || undefined,
      origin: v.renspa.trim() || v.place.trim() ? { renspa: v.renspa.trim() || undefined, place: v.place.trim() || undefined } : undefined,
    }
    const sup = idx.byId.supplier.get(v.supplierId)!
    if (existing) {
      if (purchaseTotal({ ...existing, ...data }) < paidSoFar) {
        toast({ tone: 'error', title: 'El total no puede ser menor a lo ya pagado', description: `Pagado: ${fm(paid)}` })
        return
      }
      transact((d) => {
        const p = d.purchases.find((x) => x.id === existing.id)!
        Object.assign(p, data)
        // si cambió el proveedor, los pagos de la compra pasan a ser de ese proveedor
        if (existing.supplierId !== data.supplierId) for (const m of d.movements) if (m.link?.kind === 'purchase' && m.link.id === existing.id && m.partyId) m.partyId = data.supplierId
      })
      toast({ tone: 'success', title: `Compra ${existing.number} actualizada` })
    } else {
      const number = nextNumber('purchases')
      const pid = uid('pu-')
      const product = idx.byId.product.get(v.productId)!
      transact((d) => {
        d.purchases.push({ ...data, id: pid, number, createdAt: new Date().toISOString() } as Purchase)
        // Primero se imputan los anticipos (los más viejos primero); si sobra, queda a cuenta.
        if (advanceApplied > 0) {
          for (const m of onAccountOf(d, v.supplierId).filter((x) => x.type === 'egreso')) {
            if (purchaseBalance(d.purchases.find((x) => x.id === pid)!, buildIndex(d)) <= 0.5) break
            applyOnAccount(d, m.id, pid)
          }
        }
        if (num(v.paid) > 0) {
          const acc = d.accounts.find((a) => a.id === v.accountId)!
          const dayRate = rate || suggestedRate(d.fxRates, v.date) || 0
          const amt = convert(num(v.paid), v.currency, acc.currency, dayRate)
          d.movements.push({
            currency: acc.currency, fxRate: dayRate || undefined,
            id: uid('m-'), number: nextNo(d.movements, 'M-', 5), type: 'egreso', date: v.date, amount: acc.currency === 'USD' ? Math.round(amt * 100) / 100 : Math.round(amt), categoryId: cat(d, 'c-mer'),
            activity: product.line === 'Cebolla' ? 'Reventa de cebolla' : 'Otros productos', accountId: v.accountId, method: v.method,
            description: `${num(v.paid) >= total ? 'Pago' : 'Pago a cuenta'} compra ${number} — ${sup.name}`, receipt: '', notes: '',
            link: { kind: 'purchase', id: pid }, partyId: v.supplierId, createdAt: new Date().toISOString(),
          } as Movement)
        }
      })
      toast({ tone: 'success', title: `Compra ${number} registrada`, description: `${v.unit === 'kg' ? kg(data.kg) : formatQty(data.kg, v.unit, db.settings.units)} de ${productLabel(product)} · stock actualizado` })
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
          <Field label="Proveedor" required error={f.errors.supplierId} className="sm:col-span-2">
            <Select value={v.supplierId} onChange={(e) => { if (e.target.value === '__new') { setNewSupplier(true); return } onSupplier(e.target.value) }} placeholder="Seleccioná un proveedor" invalid={!!f.errors.supplierId}>
              {db.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} — {s.type}</option>)}
              <option value="__new">+ Nuevo proveedor…</option>
            </Select>
            {newSupplier && <PartyForm kind="supplier" onClose={() => setNewSupplier(false)} onCreated={(sid) => onSupplier(sid)} />}
          </Field>
          {suggested && <div className="sm:col-span-2 flex items-start gap-2 rounded-xl bg-brand-50 text-brand-800 px-3 py-2 text-[12.5px]"><Sparkles className="size-4 shrink-0 mt-px" />{suggested}</div>}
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
          <Field label="Cómo se compra" hint="En el campo el flete y la carga corren por nuestra cuenta.">
            <Select value={v.condition} onChange={(e) => f.set('condition', e.target.value as PurchaseCondition | '')} placeholder="Sin especificar">
              {PURCHASE_CONDITIONS.map((c) => <option key={c}>{c}</option>)}
            </Select>
          </Field>
          <Field label="RENSPA del productor" error={f.errors.renspa} hint="Para la trazabilidad y el DTV.">
            <Input value={v.renspa} onChange={(e) => f.set('renspa', e.target.value)} placeholder="06.882.0.00123/00" invalid={!!f.errors.renspa} />
          </Field>
          <Field label="Establecimiento o lote de origen" className="sm:col-span-2">
            <Input value={v.place} onChange={(e) => f.set('place', e.target.value)} placeholder="La Esperanza — lote 4, Mayor Buratovich" />
          </Field>
          </div>
          <div className={step === 1 ? 'contents' : 'hidden'}>
          <SectionTitle>Cantidades y costos</SectionTitle>
          <QtyField qty={v.kg} unit={v.unit} cfg={db.settings.units} onQty={(x) => f.set('kg', x)} onUnit={(u) => { const nw = unitWeight(u, db.settings.units); if (v.kg !== '') f.set('kg', Math.round((num(v.kg) * w / nw) * 1000) / 1000); if (v.pricePerKg !== '') f.set('pricePerKg', Math.round((num(v.pricePerKg) / w) * nw * 100) / 100); f.set('unit', u) }} error={f.errors.kg} />
          <PriceField value={v.pricePerKg} onChange={(x) => f.set('pricePerKg', x)} unit={v.unit} currency={v.currency} error={f.errors.pricePerKg} hint={v.unit !== 'kg' && ppk > 0 ? `= ${usd ? `US$\u00a0${ppk.toLocaleString('es-AR', { maximumFractionDigits: 3 })}` : money2(ppk)} por kg` : undefined} />
          <CurrencyFields currency={v.currency} onCurrency={(c) => f.set('currency', c)} fxRate={v.fxRate} onFxRate={(x) => f.set('fxRate', x)} rates={db.fxRates} date={v.date} error={f.errors.fxRate} />
          <Field label="Flete">
            <NumberInput value={v.freight} onChange={(x) => f.set('freight', x)} prefix={usd ? 'US$' : '$'} />
          </Field>
          <Field label="Gastos adicionales" hint="Descarga, bolsas, comisiones.">
            <NumberInput value={v.extraCosts} onChange={(x) => f.set('extraCosts', x)} prefix={usd ? 'US$' : '$'} />
          </Field>
          </div>
          <div className={step === 2 ? 'contents' : 'hidden'}>
          <SectionTitle>Pago</SectionTitle>
          <Field label="Condiciones de pago" className="sm:col-span-2" hint="Lo pactado con el productor: anticipo, plazo, cheque o e-cheq.">
            <Input list="purchase-terms" value={v.terms} onChange={(e) => f.set('terms', e.target.value)} placeholder="50 % de anticipo y saldo a 30 días" />
            <datalist id="purchase-terms">{PAYMENT_TERMS.map((t) => <option key={t} value={t} />)}</datalist>
          </Field>
          {advances.length > 0 && (
            <label className="sm:col-span-2 flex items-start gap-2.5 rounded-xl border border-brand-200 bg-brand-50 px-3 py-2.5 text-[12.5px] text-brand-800 cursor-pointer">
              <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={v.useAdvances} onChange={(e) => f.set('useAdvances', e.target.checked)} />
              <span>Imputar a esta compra los anticipos dados a este proveedor: <b className="tabular">{fm(advanceValue)}</b> ({advances.length} {advances.length === 1 ? 'pago' : 'pagos'} a cuenta).{advanceValue > total && total > 0 ? ` Se usan ${fm(total)}; el resto sigue a cuenta.` : ''}</span>
            </label>
          )}
          {existing ? (
            <div className="sm:col-span-2 rounded-xl bg-subtle border border-line px-3 py-2.5 text-[12.5px] text-muted">
              Pagado hasta ahora: <b className="text-ink tabular">{money(paidSoFar)}</b>. Para nuevos pagos usá <b>Registrar pago</b> desde el detalle de la compra.
            </div>
          ) : (
            <>
              <Field label={`Importe pagado${usd ? " (en dólares)" : ""}`} error={f.errors.paid} hint={total > 0 ? <button type="button" className="text-brand-700 hover:underline cursor-pointer" onClick={() => f.set('paid', total)}>Pagar total ({fm(total)})</button> : undefined}>
                <NumberInput value={v.paid} onChange={(x) => f.set('paid', x)} prefix={usd ? "US$" : "$"} invalid={!!f.errors.paid} />
              </Field>
              <Field label="Medio de pago">
                <Select value={v.method} onChange={(e) => f.set('method', e.target.value as PaymentMethod)}>
                  {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
                </Select>
              </Field>
              <Field label="Cuenta de origen" className="sm:col-span-2">
                <Select value={v.accountId} onChange={(e) => f.set('accountId', e.target.value)}>
                  {db.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.currency === 'USD' ? ' (US$)' : ''}</option>)}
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
              { label: 'Mercadería', value: fm(subtotal) },
              { label: 'Flete', value: fm(num(v.freight)) },
              { label: 'Gastos adicionales', value: fm(num(v.extraCosts)) },
              { label: 'Total de la operación', value: fm(total), strong: true },
              ...(usd ? [{ label: 'Equivale a', value: rate ? money(total * rate) : 'falta el tipo de cambio' }] : []),
              ...(advanceApplied > 0 ? [{ label: 'Anticipos imputados', value: fm(advanceApplied), tone: 'positive' as const }] : []),
              { label: existing ? 'Pagado' : 'Importe pagado', value: fm(existing ? paid : num(v.paid)), tone: 'positive' },
              { label: 'Saldo pendiente', value: fm(balance), tone: balance > 0 ? 'warning' : 'muted' },
            ]}
          />
          <div className="rounded-xl border border-line px-4 py-3 text-[12.5px] text-muted">
            Costo final por kg
            <div className="text-[18px] font-semibold text-ink tabular mt-0.5">{usd ? `US$\u00a0${costPerKg.toLocaleString('es-AR', { maximumFractionDigits: 3 })}` : money2(costPerKg)}</div>
            <div className="mt-1">incluye flete y gastos</div>
          </div>
        </div>
      </div>
    </Modal>
  )
}
