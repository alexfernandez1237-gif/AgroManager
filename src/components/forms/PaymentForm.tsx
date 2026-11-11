import { HandCoins } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { PAYMENT_METHODS, type Movement, type PaymentMethod } from '@/data/types'
import { crewJobBalance, crewJobTotal, nextNo, productLabel, purchaseBalance, purchaseTotal, saleBalance, saleTotal } from '@/data/selectors'
import { Button, EmptyState, Field, Input, Modal, NumberInput, Select, useToast } from '@/components/ui'
import { useForm, num, positive, required } from '@/lib/useForm'
import { date, kg, money } from '@/lib/format'
import { cn, uid } from '@/lib/utils'

/** Registrar pago (a proveedor o cuadrilla) o cobro (de cliente), imputado a una operación. */
export function PaymentForm({ mode, partyId, linkId, crewJobId, onClose }: { mode: 'pago' | 'cobro'; partyId?: string; linkId?: string; crewJobId?: string; onClose: () => void }) {
  const { db, idx, today, transact } = useStore()
  const { open: openO } = useUI()
  const toast = useToast()
  const isCrew = !!crewJobId
  const f = useForm({
    partyId: partyId ?? (linkId ? (mode === 'pago' ? db.purchases.find((p) => p.id === linkId)?.supplierId : db.sales.find((s) => s.id === linkId)?.clientId) ?? '' : ''),
    linkId: linkId ?? crewJobId ?? '',
    amount: '' as number | '',
    date: today,
    accountId: mode === 'pago' ? 'a-gal' : 'a-nac',
    method: (isCrew ? 'Efectivo' : 'Transferencia') as PaymentMethod,
    receipt: '',
  })
  const v = f.values

  const open = useMemo(() => {
    if (isCrew) {
      const j = db.crewJobs.find((x) => x.id === crewJobId)
      return j ? [{ id: j.id, number: 'Jornales', label: `${idx.byId.crew.get(j.crewId)?.name} · ${j.task}`, date: j.date, total: crewJobTotal(j), balance: crewJobBalance(j, idx) }] : []
    }
    if (mode === 'pago') {
      return db.purchases
        .filter((p) => p.supplierId === v.partyId && purchaseBalance(p, idx) > 0)
        .map((p) => ({ id: p.id, number: p.number, label: `${kg(p.kg)} ${productLabel(idx.byId.product.get(p.productId))}`, date: p.date, total: purchaseTotal(p), balance: purchaseBalance(p, idx) }))
    }
    return db.sales
      .filter((s) => s.clientId === v.partyId && saleBalance(s, idx) > 0)
      .map((s) => ({ id: s.id, number: s.number, label: `${kg(s.kg)} ${productLabel(idx.byId.product.get(s.productId))}`, date: s.date, total: saleTotal(s), balance: saleBalance(s, idx) }))
  }, [db, idx, mode, v.partyId, isCrew, crewJobId])

  const selected = open.find((o) => o.id === v.linkId)
  const parties = mode === 'pago' ? db.suppliers : db.clients
  const partyBalance = (pid: string) =>
    mode === 'pago'
      ? db.purchases.filter((p) => p.supplierId === pid).reduce((s, p) => s + purchaseBalance(p, idx), 0)
      : db.sales.filter((s) => s.clientId === pid).reduce((t, s) => t + saleBalance(s, idx), 0)

  const pick = (id: string) => {
    f.set('linkId', id)
    const o = open.find((x) => x.id === id)
    if (o) f.set('amount', o.balance)
  }

  // preselección: propone el saldo completo de la operación indicada
  useEffect(() => {
    if (v.linkId && v.amount === '' && selected) f.set('amount', selected.balance)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const save = () => {
    const ok = f.validate({
      partyId: (x) => (isCrew ? undefined : required(mode === 'pago' ? 'El proveedor' : 'El cliente')(x)),
      linkId: required('La operación'),
      amount: (x) => positive()(x) || (selected && num(x) > selected.balance + 1 ? `No puede superar el saldo (${money(selected.balance)})` : undefined),
      date: required('La fecha'),
    })
    if (!ok || !selected) {
      toast({ tone: 'error', title: 'Revisá los datos', description: 'Elegí la operación y un importe válido.' })
      return
    }
    const amount = num(v.amount)
    const newId = uid('m-')
    transact((d) => {
      let m: Partial<Movement>
      if (isCrew) {
        const j = d.crewJobs.find((x) => x.id === v.linkId)!
        const crew = d.crews.find((c) => c.id === j.crewId)
        m = { type: 'egreso', categoryId: 'c-cua', activity: j.lotId ? 'Producción propia' : 'Cuadrillas', description: `Pago ${crew?.name} — ${j.task}`, link: { kind: 'crewJob', id: j.id }, lotId: j.lotId || undefined }
      } else if (mode === 'pago') {
        const p = d.purchases.find((x) => x.id === v.linkId)!
        const prod = d.products.find((x) => x.id === p.productId)
        m = { type: 'egreso', categoryId: 'c-mer', activity: prod?.line === 'Cebolla' ? 'Reventa de cebolla' : 'Otros productos', description: `${amount >= selected.balance ? 'Pago' : 'Pago a cuenta'} compra ${p.number} — ${idx.byId.supplier.get(p.supplierId)?.name}`, link: { kind: 'purchase', id: p.id }, partyId: p.supplierId }
      } else {
        const s = d.sales.find((x) => x.id === v.linkId)!
        const prod = d.products.find((x) => x.id === s.productId)
        m = { type: 'ingreso', categoryId: prod?.line === 'Cebolla' ? 'c-vcb' : 'c-vot', activity: s.activity, description: `${amount >= selected.balance ? 'Cobro' : 'Cobro parcial'} venta ${s.number} — ${idx.byId.client.get(s.clientId)?.name}`, link: { kind: 'sale', id: s.id }, partyId: s.clientId }
        if (amount >= selected.balance - 1 && s.status === 'Entregada') s.status = 'Cerrada'
      }
      d.movements.push({ ...m, id: newId, number: nextNo(d.movements, 'M-', 5), date: v.date, amount, accountId: v.accountId, method: v.method, receipt: v.receipt, notes: '', createdAt: new Date().toISOString() } as Movement)
    })
    toast({ tone: 'success', title: mode === 'pago' ? 'Pago registrado' : 'Cobro registrado', description: `${money(amount)} imputado a ${selected.number}. Saldo restante: ${money(selected.balance - amount)}`,
      action: mode === 'cobro' && !isCrew ? { label: 'Ver recibo', run: () => openO({ kind: 'doc', doc: 'recibo', id: newId }) } : undefined })
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      icon={<HandCoins className="size-4.5" />}
      title={isCrew ? 'Pagar jornales' : mode === 'pago' ? 'Registrar pago' : 'Registrar cobro'}
      description={mode === 'pago' ? 'El pago se imputa a una operación y descuenta el saldo pendiente.' : 'El cobro se imputa a una venta y descuenta el saldo del cliente.'}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={save}>{mode === 'pago' ? 'Registrar pago' : 'Registrar cobro'}</Button>
        </>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {!isCrew && (
          <Field label={mode === 'pago' ? 'Proveedor' : 'Cliente'} required error={f.errors.partyId} className="sm:col-span-2">
            <Select value={v.partyId} onChange={(e) => { f.set('partyId', e.target.value); f.set('linkId', ''); f.set('amount', '') }} placeholder="Seleccioná…" invalid={!!f.errors.partyId}>
              {parties.map((p) => {
                const b = partyBalance(p.id)
                return <option key={p.id} value={p.id}>{p.name}{b > 0 ? ` — saldo ${money(b)}` : ''}</option>
              })}
            </Select>
          </Field>
        )}
        {(v.partyId || isCrew) && (
          <div className="sm:col-span-2">
            <div className="text-[12.5px] font-medium text-ink-2 mb-1.5">Operación a imputar <span className="text-negative">*</span></div>
            {open.length === 0 ? (
              <div className="rounded-xl border border-dashed border-line py-6">
                <EmptyState title="No hay saldos pendientes" description={mode === 'pago' ? 'Este proveedor no tiene compras impagas.' : 'Este cliente no tiene ventas pendientes de cobro.'} />
              </div>
            ) : (
              <div className={cn('rounded-xl border divide-y divide-line overflow-hidden max-h-56 overflow-y-auto scrollbar-thin', f.errors.linkId ? 'border-negative/60' : 'border-line')}>
                {open.map((o) => (
                  <label key={o.id} className={cn('flex items-center gap-3 px-3.5 py-2.5 cursor-pointer text-[13px]', v.linkId === o.id ? 'bg-brand-50' : 'hover:bg-subtle')}>
                    <input type="radio" name="op" className="accent-brand-600" checked={v.linkId === o.id} onChange={() => pick(o.id)} />
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-ink">{o.number} <span className="text-muted font-normal">· {date(o.date)}</span></div>
                      <div className="text-[12px] text-muted truncate">{o.label} · total {money(o.total)}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-[11.5px] text-muted">Saldo</div>
                      <div className="font-semibold text-ink tabular">{money(o.balance)}</div>
                    </div>
                  </label>
                ))}
              </div>
            )}
            {f.errors.linkId && <p className="text-[12px] text-negative mt-1">{f.errors.linkId}</p>}
          </div>
        )}
        <Field label="Importe" required error={f.errors.amount}>
          <NumberInput value={v.amount} onChange={(x) => f.set('amount', x)} prefix="$" invalid={!!f.errors.amount} />
        </Field>
        <Field label="Fecha" required>
          <Input type="date" value={v.date} max={today} onChange={(e) => f.set('date', e.target.value)} />
        </Field>
        <Field label={mode === 'pago' ? 'Cuenta de origen' : 'Cuenta de destino'}>
          <Select value={v.accountId} onChange={(e) => f.set('accountId', e.target.value)}>
            {db.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
        </Field>
        <Field label="Medio">
          <Select value={v.method} onChange={(e) => f.set('method', e.target.value as PaymentMethod)}>
            {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
          </Select>
        </Field>
        <Field label="Comprobante" className="sm:col-span-2">
          <Input value={v.receipt} onChange={(e) => f.set('receipt', e.target.value)} placeholder="N° de recibo, transferencia o cheque" />
        </Field>
      </div>
    </Modal>
  )
}
