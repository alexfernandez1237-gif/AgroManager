import { useMemo, useState } from 'react'
import { ArrowRightLeft, Scale } from 'lucide-react'
import { useStore } from '@/data/store'
import { balanceInOpCurrency, productLabel, purchaseBalance, saleBalance, settledARS } from '@/data/selectors'
import type { Currency, Purchase, Sale } from '@/data/types'
import { useUI } from '@/components/layout/ui-state'
import { Button, Field, Input, Modal, NumberInput, useToast } from '@/components/ui'
import { useForm, num, positive, required } from '@/lib/useForm'
import { applyOnAccount, CommercialError, settleConsignment, type ConsignmentInput } from '@/lib/commercial'
import { convert, formatMoney } from '@/lib/currency'
import { headsLabel, herdBalance } from '@/lib/herd'
import { contractorBalance, INPUT_UNIT_SHORT, inputBalance } from '@/lib/fieldwork'
import { unitInfo } from '@/lib/units'
import { addDays, date, kg, number as fmtNum } from '@/lib/format'
import { cn } from '@/lib/utils'
import { PriceField } from './trade-inputs'
import { SummaryBox, FormError } from './shared'

/**
 * Liquidación del consignatario: cuánto vendió, a qué precio, y qué descontó (comisión y gastos).
 * Desde acá la venta vale el neto y queda lista para cobrar.
 */
export function ConsignmentForm({ saleId, onClose }: { saleId: string; onClose: () => void }) {
  const { db, idx, today, transact } = useStore()
  const { open } = useUI()
  const toast = useToast()
  const s = db.sales.find((x) => x.id === saleId)
  const c = s?.consignment
  const w = s?.unitKg || 1
  const f = useForm({
    date: c?.settledDate ?? today,
    number: c?.number ?? '',
    qty: (s ? (c?.kgSold ?? s.kg) / w : '') as number | '',
    price: (s ? Math.round(s.pricePerKg * w * 100) / 100 : '') as number | '',
    commissionPct: (c?.commissionPct ?? 10) as number | '',
    charges: (c?.charges || '') as number | '',
    dueDate: c?.settledDate ? s!.dueDate : addDays(today, 7),
  })
  const [err, setErr] = useState('')
  if (!s) return null
  const v = f.values
  const usd = s.currency === 'USD'
  const fm = (n: number) => formatMoney(n, s.currency)
  const unit = s.unit === 'kg' ? 'kg' : unitInfo(s.unit).plural
  const kgSold = num(v.qty) * w
  const gross = kgSold * (num(v.price) / w)
  const commission = (gross * num(v.commissionPct)) / 100
  const net = gross - commission - num(v.charges)
  const shrink = s.kg - kgSold
  const estimate = c?.settledDate ? undefined : s.kg * s.pricePerKg
  const client = idx.byId.client.get(s.clientId)

  const save = () => {
    setErr('')
    if (!f.validate({ date: required('La fecha'), qty: positive('Lo vendido'), price: positive('El precio') })) return
    const input: ConsignmentInput = {
      date: v.date, number: v.number, kgSold, pricePerKg: num(v.price) / w, commissionPct: num(v.commissionPct), charges: num(v.charges), dueDate: v.dueDate,
    }
    try { settleConsignment(structuredClone(db), s.id, input) } catch (e) { if (e instanceof CommercialError) return setErr(e.message); throw e }
    transact((d) => { settleConsignment(d, s.id, input) })
    toast({
      tone: 'success', title: `Liquidación de la venta ${s.number} cargada`, description: `Neto a cobrar ${fm(net)}${shrink > 0.5 ? ` · merma ${kg(shrink)}` : ''}`,
      action: { label: 'Registrar cobro', run: () => open({ kind: 'payment', mode: 'cobro', linkId: s.id }) },
    })
    onClose()
  }

  return (
    <Modal open onClose={onClose} size="lg" icon={<Scale className="size-4.5" />} title="Liquidación del consignatario"
      description={`Venta ${s.number} · ${client?.name ?? ''} · enviado el ${date(s.date)}. Cargá lo que dice la liquidación del puesto.`}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save}>{c?.settledDate ? 'Guardar cambios' : 'Cargar liquidación'}</Button></>}>
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_260px] gap-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 content-start">
          <Field label="Fecha de la liquidación" required error={f.errors.date}>
            <Input type="date" value={v.date} min={s.date} max={today} onChange={(e) => f.set('date', e.target.value)} />
          </Field>
          <Field label="N° de liquidación">
            <Input value={v.number} onChange={(e) => f.set('number', e.target.value)} placeholder="LP 0003-00012345" />
          </Field>
          <Field label={`Vendido (${unit})`} required error={f.errors.qty} hint={`Se enviaron ${s.unit === 'kg' ? kg(s.kg) : `${fmtNum(s.kg / w)} ${unit} (${kg(s.kg)})`}.`}>
            <NumberInput value={v.qty} onChange={(x) => f.set('qty', x)} invalid={!!f.errors.qty} />
          </Field>
          <PriceField label="Precio obtenido" value={v.price} onChange={(x) => f.set('price', x)} unit={s.unit} currency={s.currency} error={f.errors.price}
            hint={estimate ? `Estimado al enviar: ${fm(s.pricePerKg * w)}` : undefined} />
          <Field label="Comisión" hint="Lo que cobra el consignatario sobre lo vendido.">
            <NumberInput value={v.commissionPct} onChange={(x) => f.set('commissionPct', x)} suffix="%" />
          </Field>
          <Field label="Gastos descontados" hint="Flete, descarga, changarines, playa.">
            <NumberInput value={v.charges} onChange={(x) => f.set('charges', x)} prefix={usd ? 'US$' : '$'} />
          </Field>
          <Field label="Vencimiento del cobro" className="sm:col-span-2" hint="Cuándo te gira el consignatario.">
            <Input type="date" value={v.dueDate} min={v.date} onChange={(e) => f.set('dueDate', e.target.value)} />
          </Field>
          <FormError className="sm:col-span-2">{err}</FormError>
        </div>
        <div className="lg:sticky lg:top-0 self-start flex flex-col gap-3">
          <SummaryBox rows={[
            { label: 'Enviado', value: kg(s.kg) },
            { label: 'Vendido', value: kg(kgSold) },
            { label: 'Merma o descarte', value: shrink > 0.5 ? `${kg(shrink)} (${((shrink / s.kg) * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %)` : '—', tone: shrink > 0.5 ? 'warning' : 'muted' },
          ]} />
          <SummaryBox rows={[
            { label: 'Venta bruta', value: fm(gross) },
            { label: `Comisión (${num(v.commissionPct)} %)`, value: `− ${fm(commission)}` },
            { label: 'Gastos', value: `− ${fm(num(v.charges))}` },
            { label: 'Neto a cobrar', value: fm(net), strong: true, tone: net > 0 ? undefined : 'negative' },
            ...(estimate ? [{ label: 'Contra lo estimado', value: `${net - estimate >= 0 ? '+' : '−'} ${fm(Math.abs(net - estimate))}`, tone: (net >= estimate ? 'positive' : 'warning') as 'positive' | 'warning' }] : []),
            ...(usd && s.fxRate ? [{ label: 'En pesos', value: formatMoney(net * s.fxRate, 'ARS') }] : []),
          ]} />
        </div>
      </div>
    </Modal>
  )
}

/** Imputar un anticipo (o un cobro a cuenta) a una compra (o venta) del mismo proveedor (o cliente). */
export function ApplyOnAccountForm({ movementId, onClose }: { movementId: string; onClose: () => void }) {
  const { db, idx, transact } = useStore()
  const toast = useToast()
  const m = db.movements.find((x) => x.id === movementId)
  const isSale = m?.type === 'ingreso'
  const ops = useMemo(() => {
    if (!m?.link) return []
    const pid = m.link.id
    const trade = (op: Sale | Purchase, balance: number) => ({ id: op.id, date: op.date, label: `${kg(op.kg)} ${productLabel(idx.byId.product.get(op.productId))}`, bal: balanceInOpCurrency(balance, op), cur: op.currency, over: settledARS(m, op) > balance + 0.5 })
    const list = isSale
      ? db.sales.filter((s) => s.clientId === pid && s.status !== 'Anulada' && saleBalance(s, idx) > 0.5).map((s) => ({ ...trade(s, saleBalance(s, idx)), number: `Venta ${s.number}` }))
      : db.purchases.filter((p) => p.supplierId === pid && purchaseBalance(p, idx) > 0.5).map((p) => ({ ...trade(p, purchaseBalance(p, idx)), number: `Compra ${p.number}` }))
    const other = (id: string, number: string, day: string, label: string, bal: number, cur: Currency, fxRate?: number) => {
      if (bal <= 0.005) return
      const rate = m.fxRate || fxRate || 0
      const val = m.currency === cur ? m.amount : rate ? convert(m.amount, m.currency, cur, rate) : 0
      list.push({ id, number, date: day, label, bal, cur, over: val > bal + 0.5 })
    }
    // ventas y compras de hacienda del mismo cliente o proveedor
    for (const h of db.herdMoves) {
      if (h.partyId !== pid || h.kind !== (isSale ? 'Venta' : 'Compra')) continue
      other(h.id, `${h.kind} de hacienda ${h.number}`, h.date, headsLabel(h.heads, h.category), herdBalance(db, h), h.currency ?? 'ARS', h.fxRate)
    }
    // labores que nos hizo como contratista y compras de insumos
    if (!isSale) {
      for (const t of db.fieldTasks) {
        if (t.contractorId !== pid || t.mode !== 'contratista') continue
        other(t.id, `Labor: ${t.kind}`, t.date, `${t.hectares.toLocaleString('es-AR')} ha`, contractorBalance(db, t).balance, t.currency, t.fxRate)
      }
      for (const x of db.inputMoves) {
        if (x.supplierId !== pid || !(x.qty > 0) || !x.unitCost) continue
        const i = db.inputs.find((y) => y.id === x.inputId)
        other(x.id, `Compra de ${i?.name ?? 'insumos'}`, x.date, `${x.qty.toLocaleString('es-AR')} ${INPUT_UNIT_SHORT[i?.unit ?? 'kg']}`, inputBalance(db, x).balance, x.currency, x.fxRate)
      }
    }
    return list.sort((x, y) => x.date.localeCompare(y.date))
  }, [db, idx, m, isSale])
  const [pick, setPick] = useState(ops[0]?.id ?? '')
  if (!m) return null
  const sel = ops.find((o) => o.id === pick)
  const save = () => {
    if (!sel) return
    try { applyOnAccount(structuredClone(db), m.id, sel.id) } catch (e) { if (e instanceof CommercialError) return toast({ tone: 'error', title: 'No se pudo imputar', description: e.message }); throw e }
    let r = { applied: 0, rest: 0 }
    transact((d) => { r = applyOnAccount(d, m.id, sel.id) })
    toast({ tone: 'success', title: `Imputado a ${sel.number.replace(/^Labor: /, 'la labor de ').replace(/^\w/, (c) => c.toLowerCase())}`, description: r.rest > 0 ? `Quedan ${formatMoney(r.rest, m.currency)} a cuenta.` : `${formatMoney(r.applied, m.currency)} aplicados.` })
    onClose()
  }
  return (
    <Modal open onClose={onClose} icon={<ArrowRightLeft className="size-4.5" />} title={isSale ? 'Imputar cobro a cuenta' : 'Imputar anticipo'}
      description={`${formatMoney(m.amount, m.currency)} del ${date(m.date)}. Elegí la operación que cancela.`}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save} disabled={!sel}>Imputar</Button></>}>
      {ops.length === 0 ? (
        <p className="text-[13px] text-muted">No hay {isSale ? 'ventas pendientes de cobro' : 'compras pendientes de pago'}. Queda a cuenta hasta que cargues una.</p>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="rounded-xl border border-line divide-y divide-line overflow-hidden max-h-64 overflow-y-auto scrollbar-thin">
            {ops.map((o) => (
              <label key={o.id} className={cn('flex items-center gap-3 px-3.5 py-2.5 cursor-pointer text-[13px]', pick === o.id ? 'bg-brand-50' : 'hover:bg-subtle')}>
                <input type="radio" name="apply-op" className="accent-brand-600" checked={pick === o.id} onChange={() => setPick(o.id)} />
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-ink">{o.number} <span className="text-muted font-normal">· {date(o.date)}</span></div>
                  <div className="text-[12px] text-muted truncate">{o.label}</div>
                </div>
                <div className="text-right">
                  <div className="text-[11.5px] text-muted">Saldo</div>
                  <div className="font-semibold text-ink tabular">{formatMoney(o.bal, o.cur)}</div>
                </div>
              </label>
            ))}
          </div>
          {sel?.over && <p className="text-[12.5px] text-muted">El importe supera el saldo: se imputa lo que cancela la {isSale ? 'venta' : 'compra'} y el resto sigue a cuenta.</p>}
        </div>
      )}
    </Modal>
  )
}
