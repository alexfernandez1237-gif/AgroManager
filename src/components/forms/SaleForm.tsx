import { AlertTriangle, Receipt, Sparkles } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { PartyForm } from './PartyForm'
import { cat, pickAccount, pickProduct } from '@/data/defaults'
import { ACTIVITIES, PAYMENT_METHODS, SALE_STATUSES, SALE_TYPES, type Activity, type PackMarket, type SaleType, type Currency, type Movement, type PaymentMethod, type Sale, type SaleStatus, type UnitKey } from '@/data/types'
import { convert, formatMoney, suggestedRate, validateRate } from '@/lib/currency'
import { formatQty } from '@/lib/units'
import { RefPriceLine } from './prices'
import { CurrencyFields, PriceField, QtyField, unitWeight } from './trade-inputs'
import { buildIndex, nextNo, productLabel, saleBalance, saleTotal, settledARS, stockAt, stockLevels } from '@/data/selectors'
import { applyOnAccount, onAccountOf } from '@/lib/commercial'
import { Button, Field, Input, Modal, NumberInput, Select, Textarea, useConfirm, useToast } from '@/components/ui'
import { mixupHint, perUnitLabel, referenceFor } from '@/lib/prices'
import { duplicateSales } from '@/lib/duplicates'
import { useForm, num, positive, required } from '@/lib/useForm'
import { addDays, date, diffDays, kg, money, money2 } from '@/lib/format'
import { SectionTitle, Steps, SummaryBox } from './shared'
import { defaultSaleType } from '@/lib/commercial'
import { allocate, lineLabel, openLines, suggestLines } from '@/lib/packing'
import { cn, uid } from '@/lib/utils'

export function SaleForm({ id, clientId, onClose }: { id?: string; clientId?: string; onClose: () => void }) {
  const { db, idx, today, transact, nextNumber } = useStore()
  const { open } = useUI()
  const [newClient, setNewClient] = useState(false)
  const toast = useToast()
  const confirm = useConfirm()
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
    productId: existing?.productId ?? pickProduct(db, 'p-val'),
    locationId: existing?.locationId ?? bestLocation(pickProduct(db, 'p-val')),
    date: existing?.date ?? today,
    // Cantidad y precio en la unidad y moneda de la operación (se guardan en kg y precio por kg).
    kg: (existing ? existing.kg / (existing.unitKg || 1) : '') as number | '',
    pricePerKg: (existing ? existing.pricePerKg * (existing.unitKg || 1) : '') as number | '',
    unit: (existing?.unit ?? 'kg') as UnitKey,
    currency: (existing?.currency ?? 'ARS') as Currency,
    fxRate: (existing?.fxRate ?? suggestedRate(db.fxRates, existing?.date ?? today) ?? '') as number | '',
    expenses: (existing?.expenses ?? '') as number | '',
    collected: '' as number | '',
    useCredits: true,
    status: (existing?.status ?? 'Entregada') as SaleStatus,
    activity: (existing?.activity ?? defaultActivity(pickProduct(db, 'p-val'), bestLocation(pickProduct(db, 'p-val')))) as Activity,
    method: 'Transferencia' as PaymentMethod,
    accountId: pickAccount(db, 'a-nac', 'Banco'),
    dueDate: existing?.dueDate ?? addDays(today, 30),
    notes: existing?.notes ?? '',
    saleType: (existing?.saleType ?? 'Cuenta corriente') as SaleType,
    commissionPct: (existing?.consignment?.commissionPct ?? 10) as number | '',
    destination: existing?.destination ?? '',
  })
  const v = f.values
  const w = existing && existing.unit === v.unit ? existing.unitKg || 1 : unitWeight(v.unit, db.settings.units)
  const kgV = num(v.kg) * w
  const ppk = w ? num(v.pricePerKg) / w : 0
  const usd = v.currency === 'USD'
  const rate = num(v.fxRate)
  const fm = (n: number) => formatMoney(n, v.currency)
  const available = stockAt(levels, v.productId, v.locationId)
  const total = usd ? Math.round(kgV * ppk * 100) / 100 : Math.round(kgV * ppk)
  // Cobros a cuenta de este cliente (adelantos): se imputan a la venta nueva, los más viejos primero.
  const credits = existing || !v.clientId || v.saleType === 'Consignación' ? [] : onAccountOf(db, v.clientId).filter((m) => m.type === 'ingreso')
  const creditValue = credits.reduce((t, m) => t + settledARS(m, { currency: v.currency, fxRate: rate }), 0) / (usd ? rate || 1 : 1)
  const creditApplied = v.useCredits ? Math.min(usd ? Math.round(creditValue * 100) / 100 : Math.round(creditValue), total) : 0
  const collected = existing ? collectedSoFar / (usd ? existing.fxRate || rate || 1 : 1) : num(v.collected) + creditApplied
  const balance = v.status === 'Anulada' ? 0 : Math.max(0, total - collected)
  const net = total - num(v.expenses)
  const overStock = kgV > available + 0.001 && v.status !== 'Anulada'
  // Sin nada de ese producto en ningún depósito: casi siempre es un usuario nuevo que todavía no cargó lo que tiene.
  const noStockAnywhere = overStock && !db.locations.some((l) => stockAt(levels, v.productId, l.id) > 0.5)
  const consig = v.saleType === 'Consignación'
  const cash = v.saleType === 'Contado'
  const settledConsig = consig && !!existing?.consignment?.settledDate
  const estCommission = consig && !settledConsig ? (total * num(v.commissionPct)) / 100 : 0

  // Trazabilidad: partidas empacadas en este depósito que salen en la carga. Sin tocar nada se propone
  // lo más viejo del mismo destino (interno o exportación); al editar se respetan las elegidas.
  const packIds = useMemo(() => new Set(existing?.packLines?.map((a) => a.lineId) ?? []), [existing])
  const packAvail = useMemo(() => openLines(db, { productId: v.productId, locationId: v.locationId, excludeSaleId: existing?.id, includeIds: packIds }), [db, v.productId, v.locationId, existing?.id, packIds])
  const [picked, setPicked] = useState<string[] | null>(existing ? [...packIds] : null)
  const market: PackMarket = v.saleType === 'Exportación' ? 'Exportación' : 'Mercado interno'
  const chosen = picked === null ? suggestLines(packAvail, kgV, market) : packAvail.filter((l) => picked.includes(l.line.id))
  const packLines = allocate(chosen, kgV)
  const tracedKg = packLines.reduce((t, a) => t + a.kg, 0)
  const togglePack = (lid: string) => setPicked((p) => { const cur = p ?? chosen.map((l) => l.line.id); return cur.includes(lid) ? cur.filter((x) => x !== lid) : [...cur, lid] })

  // último precio de venta para sugerir
  const lastPrice = useMemo(() => {
    const s = [...db.sales].filter((x) => x.productId === v.productId && x.status !== 'Anulada' && x.currency === v.currency).sort((a, b) => b.date.localeCompare(a.date))[0]
    return s ? s.pricePerKg * w : undefined
  }, [db.sales, v.productId, v.currency, w])

  // Autocompletado: al elegir un cliente en una venta nueva se proponen los datos de su última venta
  const [suggested, setSuggested] = useState<string | null>(null)
  const onClient = (cid: string, justCreated?: { type: string }) => {
    f.set('clientId', cid)
    if (existing || !cid) return
    const last = [...db.sales].filter((x) => x.clientId === cid && x.status !== 'Anulada').sort((a, b) => b.date.localeCompare(a.date))[0]
    onType(last?.saleType ?? defaultSaleType((justCreated ?? idx.byId.client.get(cid))?.type))
    if (last?.consignment) f.set('commissionPct', last.consignment.commissionPct)
    if (last?.destination) f.set('destination', last.destination)
    if (!last) { setSuggested(null); return }
    const loc = stockAt(levels, last.productId, last.locationId) > 0 ? last.locationId : bestLocation(last.productId)
    f.set('productId', last.productId)
    f.set('locationId', loc)
    f.set('activity', defaultActivity(last.productId, loc))
    if (!v.pricePerKg && last.currency === v.currency) f.set('pricePerKg', last.pricePerKg * (last.unitKg || 1))
    f.set('unit', last.unit); f.set('currency', last.currency)
    if (last.currency === 'USD' && v.fxRate === '') f.set('fxRate', suggestedRate(db.fxRates, v.date) ?? '')
    f.set('dueDate', addDays(v.date, Math.max(0, diffDays(last.dueDate, last.date))))
    setSuggested(`Completado según la última venta a este cliente (${last.number}, ${date(last.date)}): tipo de venta, producto, depósito, precio y plazo de cobro. Podés cambiar cualquier dato.`)
  }
  const onType = (t: SaleType) => {
    f.set('saleType', t)
    if (t === 'Exportación' && v.currency !== 'USD') { f.set('currency', 'USD'); if (v.fxRate === '') f.set('fxRate', suggestedRate(db.fxRates, v.date) ?? '') }
    if (t === 'Consignación') f.set('collected', '')
  }
  const onProduct = (pid: string) => {
    const loc = bestLocation(pid)
    f.set('productId', pid)
    f.set('locationId', loc)
    f.set('activity', defaultActivity(pid, loc))
  }

  const STEPS = ['Operación', 'Cantidades', 'Cobro']
  const [step, setStep] = useState(0)
  const STEP_KEYS: string[][] = [["clientId", "productId", "locationId", "date"], ["kg", "pricePerKg", "fxRate", "commissionPct"], ["collected"]]
  const allRules = () => ({
      clientId: required('El cliente'),
      productId: required('El producto'),
      locationId: required('El depósito'),
      date: required('La fecha'),
      kg: (x) => positive('La cantidad')(x) || (overStock ? `Stock insuficiente: hay ${kg(available)} disponibles` : settledConsig && kgV < (existing!.consignment!.kgSold ?? 0) - 0.001 ? `El consignatario liquidó ${kg(existing!.consignment!.kgSold!)}: no podés enviar menos` : undefined),
      commissionPct: (x) => (consig && (num(x) < 0 || num(x) > 30) ? 'La comisión va de 0 a 30 %' : undefined),
      pricePerKg: positive('El precio'),
      fxRate: (x) => (usd ? validateRate(x === '' ? '' : Number(x)) : undefined),
      collected: (x) => (existing ? undefined : num(x) > total - creditApplied + 0.001 ? (creditApplied > 0 ? `Con lo cobrado a cuenta, el saldo es ${fm(total - creditApplied)}` : 'El cobro no puede superar el total') : cash && num(x) + creditApplied < total - 0.5 ? 'En una venta de contado se cobra el total en el momento' : undefined),
  }) as Parameters<typeof f.validate>[0]
  const pick = (keys: string[]) => Object.fromEntries(Object.entries(allRules()).filter(([k]) => keys.includes(k))) as Parameters<typeof f.validate>[0]
  const next = () => {
    if (f.validate(pick(STEP_KEYS[step]))) {
      // De contado se cobra todo: se propone el total al llegar al cobro.
      if (step === 1 && cash && !existing && v.collected === '') f.set('collected', Math.max(0, total - creditApplied))
      setStep(step + 1)
    }
    else toast({ tone: 'error', title: 'Completá los datos marcados para continuar' })
  }
  const save = async () => {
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
      clientId: v.clientId, productId: v.productId, locationId: v.locationId, date: v.date, kg: kgV, pricePerKg: ppk,
      unit: v.unit, unitKg: w, currency: v.currency, fxRate: usd ? rate : suggestedRate(db.fxRates, v.date) ?? undefined,
      expenses: num(v.expenses), status: v.status, activity: v.activity, dueDate: cash ? v.date : v.dueDate, notes: v.notes.trim(),
      saleType: v.saleType,
      consignment: consig ? { charges: 0, ...existing?.consignment, commissionPct: settledConsig ? existing!.consignment!.commissionPct : num(v.commissionPct) } : undefined,
      destination: v.saleType === 'Exportación' ? v.destination.trim() || undefined : undefined,
      packLines: v.status !== 'Anulada' && packLines.length ? packLines : undefined,
    }
    // La misma venta ya cargada (el guardado pareció no andar, o se tocó dos veces).
    const twins = existing ? [] : duplicateSales(db, data)
    if (twins.length) {
      const go = await confirm({
        title: twins.length === 1 ? `Ya hay una venta igual: ${twins[0].number}` : `Ya hay ${twins.length} ventas iguales ese día`,
        description: `${idx.byId.client.get(v.clientId)?.name ?? 'Mismo cliente'}, ${kg(kgV)} a ${fm(num(v.pricePerKg))} por ${perUnitLabel(v.unit)} el ${date(v.date)}${twins.length > 1 ? ` (${twins.map((t) => t.number).join(', ')})` : ''}. Si es otro camión, registrala igual.`,
        confirmLabel: 'Registrar otra',
      })
      if (!go) return
    }
    // Precio muy lejos de la referencia del mercado: casi siempre es un error de unidad (por kg vs. por bolsa).
    const priceChanged = !existing || existing.pricePerKg !== data.pricePerKg || existing.unit !== data.unit
    const ref = priceChanged && v.status !== 'Anulada' ? referenceFor(db, { ...data, id: existing?.id ?? '', number: '', createdAt: '', status: 'Entregada' } as Sale) : undefined
    if (ref && Math.abs(ref.diff) >= 0.5) {
      const pct = Math.round(Math.abs(ref.diff) * 100)
      const go = await confirm({
        title: `El precio está ${pct} % ${ref.diff < 0 ? 'abajo' : 'arriba'} de la referencia`,
        description: `Cargaste ${fm(num(v.pricePerKg))} por ${perUnitLabel(v.unit)} y la referencia del ${date(ref.date)} es ${fm(ref.perKg * w)}.${mixupHint(db, 1 + ref.diff, v.unit) || ` Revisá que el precio sea por ${perUnitLabel(v.unit)} y no por otra unidad.`}`,
        confirmLabel: 'Registrar igual',
      })
      if (!go) { setStep(1); return }
    }
    const cli = idx.byId.client.get(v.clientId)!
    const product = idx.byId.product.get(v.productId)!
    const now = new Date().toISOString()
    if (existing) {
      if (saleTotal({ ...existing, ...data }) < collectedSoFar) {
        toast({ tone: 'error', title: 'El total no puede ser menor a lo ya cobrado', description: `Cobrado: ${fm(collected)}` })
        return
      }
      transact((d) => {
        Object.assign(d.sales.find((x) => x.id === existing.id)!, data)
        // si cambió el cliente, los cobros de la venta pasan a ser de ese cliente
        if (existing.clientId !== data.clientId) {
          for (const m of d.movements) if (m.link?.kind === 'sale' && m.link.id === existing.id && m.partyId) m.partyId = data.clientId
          for (const c of d.cheques) if (c.direction === 'recibido' && c.partyId === existing.clientId && d.movements.some((m) => m.id === c.movementId && m.link?.kind === 'sale' && m.link.id === existing.id)) c.partyId = data.clientId
        }
        // gastos asociados: sincroniza el egreso vinculado (no el contraasiento de un cheque rechazado)
        const expMov = d.movements.find((m) => m.link?.kind === 'sale' && m.link.id === existing.id && m.type === 'egreso' && !m.reversal)
        if (expMov && data.expenses > 0) expMov.amount = data.expenses
        else if (expMov && data.expenses === 0) d.movements = d.movements.filter((m) => m !== expMov)
        else if (!expMov && data.expenses > 0) {
          d.movements.push({
            id: uid('m-'), number: nextNo(d.movements, 'M-', 5), type: 'egreso', date: data.date, amount: data.expenses, categoryId: cat(d, 'c-fle'), activity: data.activity,
            accountId: pickAccount(d, 'a-gal', 'Banco'), method: 'Transferencia', description: `Gastos venta ${existing.number} — ${cli.name}`, receipt: '', notes: '', link: { kind: 'sale', id: existing.id }, createdAt: now,
          } as Movement)
        }
      })
      toast({ tone: 'success', title: `Venta ${existing.number} actualizada` })
    } else {
      const number = nextNumber('sales')
      const sid = uid('sa-')
      transact((d) => {
        d.sales.push({ ...data, id: sid, number, createdAt: now } as Sale)
        if (creditApplied > 0) {
          for (const m of onAccountOf(d, v.clientId).filter((x) => x.type === 'ingreso')) {
            if (saleBalance(d.sales.find((x) => x.id === sid)!, buildIndex(d)) <= 0.5) break
            applyOnAccount(d, m.id, sid)
          }
        }
        if (num(v.collected) > 0 && !consig) {
          const acc = d.accounts.find((a) => a.id === v.accountId)!
          const dayRate = rate || suggestedRate(d.fxRates, v.date) || 0
          const amt = convert(num(v.collected), v.currency, acc.currency, dayRate)
          d.movements.push({
            currency: acc.currency, fxRate: dayRate || undefined,
            id: uid('m-'), number: nextNo(d.movements, 'M-', 5), type: 'ingreso', date: v.date, amount: acc.currency === 'USD' ? Math.round(amt * 100) / 100 : Math.round(amt), categoryId: cat(d, product.line === 'Cebolla' ? 'c-vcb' : 'c-vot'),
            activity: data.activity, accountId: v.accountId, method: v.method, description: `${num(v.collected) >= total ? 'Cobro' : 'Cobro parcial'} venta ${number} — ${cli.name}`,
            receipt: '', notes: '', link: { kind: 'sale', id: sid }, partyId: v.clientId, createdAt: now,
          } as Movement)
        }
        if (data.expenses > 0) {
          d.movements.push({
            id: uid('m-'), number: nextNo(d.movements, 'M-', 5), type: 'egreso', date: v.date, amount: data.expenses, categoryId: cat(d, 'c-fle'), activity: data.activity,
            accountId: pickAccount(d, 'a-gal', 'Banco'), method: 'Transferencia', description: `Gastos venta ${number} — ${cli.name}`, receipt: '', notes: '', link: { kind: 'sale', id: sid }, createdAt: now,
          } as Movement)
        }
      })
      toast({ tone: 'success', title: `Venta ${number} registrada`, description: `${formatQty(data.kg, v.unit === 'kg' ? 'kg' : v.unit, db.settings.units)} de ${productLabel(product)} · quedan ${kg(available - data.kg)}` })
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
          <Field label="Cliente" required error={f.errors.clientId} className="sm:col-span-2">
            <Select value={v.clientId} onChange={(e) => { if (e.target.value === '__new') { setNewClient(true); return } onClient(e.target.value) }} placeholder="Seleccioná un cliente" invalid={!!f.errors.clientId}>
              {db.clients.map((c) => <option key={c.id} value={c.id}>{c.name}{c.city ? ` — ${c.city}` : ''}</option>)}
              <option value="__new">+ Nuevo cliente…</option>
            </Select>
            {newClient && <PartyForm kind="client" onClose={() => setNewClient(false)} onCreated={(cid, c) => onClient(cid, c)} />}
          </Field>
          {suggested && <div className="sm:col-span-2 flex items-start gap-2 rounded-xl bg-brand-50 text-brand-800 px-3 py-2 text-[12.5px]"><Sparkles className="size-4 shrink-0 mt-px" />{suggested}</div>}
          <Field label="Tipo de venta" className="sm:col-span-2" hint={SALE_TYPES.find((t) => t.value === v.saleType)?.hint}>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5" role="radiogroup" aria-label="Tipo de venta">
              {SALE_TYPES.map((t) => (
                <button key={t.value} type="button" role="radio" aria-checked={v.saleType === t.value} disabled={settledConsig && t.value !== 'Consignación'} onClick={() => onType(t.value)}
                  className={cn('h-10 px-2 rounded-full border text-[12.5px] font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed', v.saleType === t.value ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-line bg-surface text-muted hover:text-ink')}>
                  {t.value}
                </button>
              ))}
            </div>
          </Field>
          {v.saleType === 'Exportación' && (
            <Field label="Destino" className="sm:col-span-2" hint="País y ciudad o mercado de destino del camión.">
              <Input value={v.destination} onChange={(e) => f.set('destination', e.target.value)} placeholder="Brasil — São Paulo (CEAGESP)" />
            </Field>
          )}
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
          <QtyField qty={v.kg} unit={v.unit} cfg={db.settings.units} onQty={(x) => f.set('kg', x)} onUnit={(u) => { const nw = unitWeight(u, db.settings.units); if (v.kg !== '') f.set('kg', Math.round((num(v.kg) * w / nw) * 1000) / 1000); if (v.pricePerKg !== '') f.set('pricePerKg', Math.round((num(v.pricePerKg) / w) * nw * 100) / 100); f.set('unit', u) }} error={f.errors.kg} invalid={overStock} />
          <PriceField label={consig && !settledConsig ? 'Precio estimado' : settledConsig ? 'Precio obtenido' : 'Precio'} value={v.pricePerKg} onChange={(x) => f.set('pricePerKg', x)} unit={v.unit} currency={v.currency} error={f.errors.pricePerKg}
            hint={lastPrice && !v.pricePerKg ? <button type="button" className="text-brand-700 hover:underline cursor-pointer text-left" onClick={() => f.set('pricePerKg', Math.round(lastPrice * 100) / 100)}>Usar último precio ({fm(lastPrice)})</button> : v.unit !== 'kg' && ppk > 0 ? `= ${usd ? `US$\u00a0${ppk.toLocaleString('es-AR', { maximumFractionDigits: 3 })}` : money2(ppk)} por kg` : undefined} />
          <CurrencyFields currency={v.currency} onCurrency={(c) => f.set('currency', c)} fxRate={v.fxRate} onFxRate={(x) => f.set('fxRate', x)} rates={db.fxRates} date={v.date} error={f.errors.fxRate} />
          <RefPriceLine sale={{ date: v.date, productId: v.productId, pricePerKg: ppk, currency: v.currency, fxRate: rate || undefined, saleType: v.saleType, kg: kgV, packLines, unit: v.unit, unitKg: w }} />
          {consig && !settledConsig && (
            <Field label="Comisión del consignatario" error={f.errors.commissionPct} hint="La que cobra el puesto del mercado. Se confirma en la liquidación.">
              <NumberInput value={v.commissionPct} onChange={(x) => f.set('commissionPct', x)} suffix="%" invalid={!!f.errors.commissionPct} />
            </Field>
          )}
          {v.saleType === 'Exportación' && !usd && (
            <div className="sm:col-span-2 flex items-center gap-2 rounded-xl bg-warning-soft text-warning px-3 py-2 text-[12.5px]">
              <AlertTriangle className="size-4 shrink-0" /> Las exportaciones se pactan en dólares: revisá la moneda.
            </div>
          )}
          {overStock && (
            <div className="sm:col-span-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl bg-negative-soft text-negative px-3 py-2 text-[12.5px]">
              <AlertTriangle className="size-4 shrink-0" />
              {noStockAnywhere
                ? <span className="flex-1 min-w-[12rem]">No hay {productLabel(idx.byId.product.get(v.productId))} cargada en ningún depósito. Si ya la tenés, cargá la existencia; si no, registrá primero la cosecha o la compra.</span>
                : <span className="flex-1 min-w-[12rem]">La cantidad supera el stock disponible en este depósito ({kg(available)}).</span>}
              {noStockAnywhere && <Button size="sm" onClick={() => open({ kind: 'stockAdjust', productId: v.productId, locationId: v.locationId, kg: kgV || undefined, direction: 'in', reason: 'Existencia inicial' })}>Cargar existencia</Button>}
            </div>
          )}
          {packAvail.length > 0 && (
            <div className="sm:col-span-2 rounded-xl border border-line overflow-hidden">
              <div className="px-3.5 pt-3 pb-1.5 flex items-center justify-between gap-2">
                <div className="text-[13px] font-medium text-ink">Partidas empacadas <span className="text-muted font-normal">· trazabilidad</span></div>
                {picked !== null && !existing && <button type="button" className="text-[12px] text-brand-700 hover:underline cursor-pointer" onClick={() => setPicked(null)}>Proponer</button>}
              </div>
              <ul className="max-h-56 overflow-y-auto">
                {packAvail.map((l) => {
                  const a = packLines.find((x) => x.lineId === l.line.id)
                  const on = chosen.some((c) => c.line.id === l.line.id)
                  return (
                    <li key={l.line.id}>
                      <label className="flex items-center gap-3 px-3.5 py-2 cursor-pointer hover:bg-subtle">
                        <input type="checkbox" checked={on} onChange={() => togglePack(l.line.id)} className="size-4 shrink-0 accent-[var(--color-brand-600)]" />
                        <span className="flex-1 min-w-0 text-[12.5px]"><span className="text-ink font-medium">{l.run.number} · {lineLabel(l.line)}</span> <span className="text-muted">· {l.line.market}</span><span className="block text-[11.5px] text-muted">{date(l.run.date)} · quedan {kg(l.remaining)}</span></span>
                        <span className="text-[12.5px] tabular text-ink">{a ? kg(a.kg) : ''}</span>
                      </label>
                    </li>
                  )
                })}
              </ul>
              <div className={cn('px-3.5 py-2 border-t border-line text-[12px]', kgV > 0 && tracedKg < kgV - 0.5 ? 'text-warning' : 'text-muted')}>
                {kgV <= 0 ? 'Cargá la cantidad para repartirla entre las partidas.' : tracedKg >= kgV - 0.5 ? 'Toda la carga queda con su partida de origen.' : `${kg(kgV - tracedKg)} quedan sin partida${tracedKg ? ` (con partida: ${kg(tracedKg)})` : ''}.`}
              </div>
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
          {consig && !existing ? (
            <div className="sm:col-span-2 rounded-xl bg-subtle border border-line px-3 py-2.5 text-[12.5px] text-muted">
              En consignación no se cobra al enviar. Cuando el consignatario venda, cargá su <b className="text-ink">liquidación</b> (kilos vendidos, precio, comisión y gastos) desde el detalle de la venta; ahí queda el importe a cobrar.
            </div>
          ) : existing ? (
            <div className="sm:col-span-2 rounded-xl bg-subtle border border-line px-3 py-2.5 text-[12.5px] text-muted">
              Cobrado hasta ahora: <b className="text-ink tabular">{fm(collected)}</b>. Para nuevos cobros usá <b>Registrar cobro</b>.
            </div>
          ) : (
            <>
              {credits.length > 0 && (
                <label className="sm:col-span-2 flex items-start gap-2.5 rounded-xl border border-brand-200 bg-brand-50 px-3 py-2.5 text-[12.5px] text-brand-800 cursor-pointer">
                  <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={v.useCredits} onChange={(e) => f.set('useCredits', e.target.checked)} />
                  <span>Imputar a esta venta lo que el cliente dejó a cuenta: <b className="tabular">{fm(creditValue)}</b> ({credits.length} {credits.length === 1 ? 'cobro' : 'cobros'} a cuenta).{creditValue > total && total > 0 ? ` Se usan ${fm(total)}; el resto sigue a cuenta.` : ''}</span>
                </label>
              )}
              <Field label={`Importe cobrado${usd ? ' (en dólares)' : ''}`} error={f.errors.collected} hint={total > 0 ? <button type="button" className="text-brand-700 hover:underline cursor-pointer" onClick={() => f.set('collected', Math.max(0, total - creditApplied))}>Cobrar {creditApplied > 0 ? 'el resto' : 'total'} ({fm(Math.max(0, total - creditApplied))})</button> : undefined}>
                <NumberInput value={v.collected} onChange={(x) => f.set('collected', x)} prefix={usd ? 'US$' : '$'} invalid={!!f.errors.collected} />
              </Field>
              <Field label="Medio de cobro">
                <Select value={v.method} onChange={(e) => f.set('method', e.target.value as PaymentMethod)}>
                  {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
                </Select>
              </Field>
              <Field label="Cuenta de destino">
                <Select value={v.accountId} onChange={(e) => f.set('accountId', e.target.value)}>
                  {db.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.currency === 'USD' ? ' (US$)' : ''}</option>)}
                </Select>
              </Field>
            </>
          )}
          {!cash && (
            <Field label={consig && !settledConsig ? 'Liquidación esperada' : 'Vencimiento de cobro'}>
              <Input type="date" value={v.dueDate} onChange={(e) => f.set('dueDate', e.target.value)} />
            </Field>
          )}
          <Field label="Estado de la operación" hint={existing && existing.status !== 'Anulada' ? 'Para anularla usá «Anular venta» en el detalle: lo cobrado queda a cuenta del cliente.' : undefined}>
            <Select value={v.status} onChange={(e) => f.set('status', e.target.value as SaleStatus)}>
              {SALE_STATUSES.filter((s) => s !== 'Anulada' || existing?.status === 'Anulada').map((s) => <option key={s}>{s}</option>)}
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
              { label: 'Cantidad', value: v.unit === 'kg' ? kg(kgV) : `${formatQty(kgV, v.unit, { ...db.settings.units, ...(v.unit === 'bolsa20' ? { bolsa20Kg: w } : v.unit === 'bolsa25' ? { bolsa25Kg: w } : v.unit === 'bigbag' ? { bigBagKg: w } : {}) })} · ${kg(kgV)}` },
              { label: 'Precio por kg', value: usd ? `US$\u00a0${ppk.toLocaleString('es-AR', { maximumFractionDigits: 3 })}` : money2(ppk) },
              { label: consig && !settledConsig ? 'Total estimado' : 'Total de la venta', value: fm(total), strong: true },
              ...(consig && !settledConsig ? [{ label: `Comisión estimada (${num(v.commissionPct)} %)`, value: `− ${fm(estCommission)}` }, { label: 'Neto estimado', value: fm(total - estCommission) }] : []),
              ...(usd ? [{ label: 'Equivale a', value: rate ? money(total * rate) : 'falta el tipo de cambio' }] : []),
              ...(consig && !existing ? [] : [
                ...(creditApplied > 0 ? [{ label: 'Cobrado a cuenta, imputado', value: fm(creditApplied), tone: 'positive' as const }] : []),
                { label: existing ? 'Cobrado' : 'Importe cobrado', value: fm(existing ? collected : num(v.collected)), tone: 'positive' as const },
                { label: 'Saldo pendiente', value: fm(balance), tone: balance > 0 ? 'warning' as const : 'muted' as const },
              ]),
            ]}
          />
          <SummaryBox
            rows={[
              { label: 'Gastos asociados (en pesos)', value: `− ${money(num(v.expenses))}` },
              { label: 'Ingreso neto', value: money(usd ? total * rate - num(v.expenses) : net), strong: true, tone: (usd ? total * rate - num(v.expenses) : net) >= 0 ? undefined : 'negative' },
              { label: 'Stock luego de la venta', value: kg(Math.max(0, available - kgV)), tone: overStock ? 'negative' : 'muted' },
            ]}
          />
        </div>
      </div>
    </Modal>
  )
}
