import { HandCoins } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { extraLabel, partyExtraDues } from '@/lib/dues'
import { applyOnAccount } from '@/lib/commercial'
import { useStore } from '@/data/store'
import { cat, pickAccount } from '@/data/defaults'
import { useUI } from '@/components/layout/ui-state'
import { PAYMENT_METHODS, type Cheque, type Currency, type Movement, type PaymentMethod } from '@/data/types'
import { balanceInOpCurrency, crewJobBalance, crewJobTotal, nextNo, productLabel, purchaseBalance, purchaseTotal, saleBalance, saleTotal, settlementBalance, workerName } from '@/data/selectors'
import { Button, EmptyState, Field, Input, Modal, NumberInput, Select, useToast } from '@/components/ui'
import { useForm, num, positive, required } from '@/lib/useForm'
import { addDays, date, kg, money } from '@/lib/format'
import { convert, formatMoney, suggestedRate, validateRate } from '@/lib/currency'
import { useDuplicateGuard, useOverdraftGuard } from './guards'
import { NeedsFirst } from './shared'
import { cn, uid } from '@/lib/utils'

interface OpenItem { id: string; number: string; label: string; date: string; currency: Currency; fxRate: number; total: number; balance: number }

/**
 * Registrar pago (a proveedor o cuadrilla) o cobro (de cliente), imputado a una operación.
 * El importe va en la moneda de la cuenta; si la operación está en otra moneda se convierte
 * con el tipo de cambio del día del pago (una deuda en dólares baja en dólares).
 * Con cheque o e-cheq se registra en la cartera; para pagar se puede endosar uno de la cartera.
 */
/** Valor de `linkId` para un pago o cobro a cuenta (sin imputar a una operación). */
const ON_ACCOUNT = '__a-cuenta'

type PaymentProps = { mode: 'pago' | 'cobro'; partyId?: string; linkId?: string; crewJobId?: string; settlementId?: string; onAccount?: boolean; onClose: () => void }

/** Pantalla donde se paga o cobra cada saldo que no es una compra o venta común. */
const EXTRA_SCREEN: Record<string, string> = { 'h-': 'Ganadería', 'f-': 'Logística', 'i-': 'Insumos', 't-': 'Labores' }

export function PaymentForm(props: PaymentProps) {
  const { db } = useStore()
  const icon = <HandCoins className="size-4.5" />
  // Sin nadie a quien cobrarle o pagarle, el formulario quedaría vacío: se explica qué cargar primero.
  if (props.mode === 'cobro' && !db.clients.length)
    return <NeedsFirst title="Registrar cobro" icon={icon} onClose={props.onClose} to="/ventas" action="Ir a Ventas"
      text="Un cobro se imputa a una venta (o queda a cuenta de un cliente). Primero registrá la venta: desde ahí podés crear el cliente y, si ya te pagó, marcarla como cobrada en el mismo paso." />
  if (props.mode === 'pago' && !db.suppliers.length && !db.crewJobs.length && !db.settlements.length)
    return <NeedsFirst title="Registrar pago" icon={icon} onClose={props.onClose} to="/compras" action="Ir a Compras"
      text="Un pago se imputa a una compra, un trabajo de cuadrilla o una liquidación. Primero registrá la compra (desde ahí podés crear el proveedor). Para un gasto suelto, como luz o combustible, usá Registrar → Egreso." />
  return <PaymentFormInner {...props} />
}

function PaymentFormInner({ mode, partyId, linkId, crewJobId, settlementId, onAccount, onClose }: PaymentProps) {
  const { db, idx, today, transact } = useStore()
  const { open: openO } = useUI()
  const toast = useToast()
  const overdraft = useOverdraftGuard()
  const dup = useDuplicateGuard()
  const isCrew = !!crewJobId || !!settlementId
  const cartera = db.accounts.find((a) => a.kind === 'Valores')
  const f = useForm({
    partyId: partyId ?? (linkId ? (mode === 'pago' ? db.purchases.find((p) => p.id === linkId)?.supplierId : db.sales.find((s) => s.id === linkId)?.clientId) ?? '' : ''),
    linkId: linkId ?? crewJobId ?? settlementId ?? (onAccount ? ON_ACCOUNT : ''),
    amount: '' as number | '',
    date: today,
    accountId: pickAccount(db, mode === 'pago' ? 'a-gal' : 'a-nac', 'Banco'),
    method: (isCrew ? 'Efectivo' : 'Transferencia') as PaymentMethod,
    receipt: '',
    fxRate: (suggestedRate(db.fxRates, today) ?? '') as number | '',
    // Cheque / e-cheq
    chequeNumber: '',
    chequeBank: '',
    chequeDue: addDays(today, 30),
    endorseId: '', // pagar endosando un cheque de la cartera
  })
  const v = f.values

  const open = useMemo<OpenItem[]>(() => {
    if (settlementId) {
      const st = db.settlements.find((x) => x.id === settlementId)
      return st ? [{ id: st.id, number: st.number, label: `Liquidación · ${workerName(st, idx)}`, date: st.date, currency: 'ARS', fxRate: 1, total: idx.settlementNet.get(st.id) ?? 0, balance: settlementBalance(st, idx) }] : []
    }
    if (isCrew) {
      const j = db.crewJobs.find((x) => x.id === crewJobId)
      return j ? [{ id: j.id, number: 'Jornales', label: `${workerName(j, idx)} · ${j.task}`, date: j.date, currency: 'ARS', fxRate: 1, total: crewJobTotal(j), balance: crewJobBalance(j, idx) }] : []
    }
    if (mode === 'pago') {
      return db.purchases
        .filter((p) => p.supplierId === v.partyId && purchaseBalance(p, idx) > 0)
        .map((p) => ({ id: p.id, number: p.number, label: `${kg(p.kg)} ${productLabel(idx.byId.product.get(p.productId))}`, date: p.date, currency: p.currency, fxRate: p.fxRate || 1, total: balanceInOpCurrency(purchaseTotal(p), p), balance: balanceInOpCurrency(purchaseBalance(p, idx), p) }))
    }
    return db.sales
      .filter((s) => s.clientId === v.partyId && saleBalance(s, idx) > 0)
      .map((s) => ({ id: s.id, number: s.number, label: `${kg(s.kg)} ${productLabel(idx.byId.product.get(s.productId))}`, date: s.date, currency: s.currency, fxRate: s.fxRate || 1, total: balanceInOpCurrency(saleTotal(s), s), balance: balanceInOpCurrency(saleBalance(s, idx), s) }))
  }, [db, idx, mode, v.partyId, isCrew, crewJobId, settlementId])

  const selected = open.find((o) => o.id === v.linkId)
  const aCuenta = !isCrew && v.linkId === ON_ACCOUNT
  const account = db.accounts.find((a) => a.id === v.accountId)
  const accCur: Currency = account?.currency ?? 'ARS'
  const opCur: Currency = selected?.currency ?? 'ARS'
  const needsRate = accCur !== opCur || accCur === 'USD' || opCur === 'USD'
  const rate = num(v.fxRate)
  const isCheque = v.method === 'Cheque' || v.method === 'Echeq'
  const endorsable = db.cheques.filter((c) => c.direction === 'recibido' && c.status === 'En cartera')
  const endorse = endorsable.find((c) => c.id === v.endorseId)
  /** Cuánto cancela el pago, en la moneda de la operación. */
  const cancels = needsRate && rate > 0 ? convert(num(v.amount), accCur, opCur, rate) : num(v.amount)
  /** Un cobro o pago que supera el saldo de la venta o compra: se imputa lo que la salda y el resto queda a cuenta (no con cheques). */
  const over = !!selected && !isCrew && cancels > selected.balance * 1.005 + 1
  const split = over && !isCheque
  const restOp = over ? cancels - selected!.balance : 0
  const parties = mode === 'pago' ? db.suppliers : db.clients
  // La hacienda se cobra y se paga desde Ganadería: acá solo se muestra y se lleva ahí.
  const navigate = useNavigate()
  // Hacienda, fletes, insumos y labores: se pagan (o cobran) desde su pantalla; acá se muestran y se lleva ahí.
  const extrasAll = useMemo(() => (isCrew ? [] : partyExtraDues(db, idx, today, mode === 'cobro')), [db, idx, today, mode, isCrew])
  const extrasOf = (pid: string) => extrasAll.filter((d) => d.partyId === pid)
  const extrasHere = v.partyId ? extrasOf(v.partyId) : []
  const partyBalance = (pid: string) =>
    mode === 'pago'
      ? db.purchases.filter((p) => p.supplierId === pid).reduce((s, p) => s + purchaseBalance(p, idx), 0)
      : db.sales.filter((s) => s.clientId === pid).reduce((t, s) => t + saleBalance(s, idx), 0)

  /** Propone el importe que cancela el saldo, en la moneda de la cuenta. */
  const proposeFor = (o: OpenItem | undefined, accountId = v.accountId) => {
    if (!o) return
    const ac = db.accounts.find((a) => a.id === accountId)?.currency ?? 'ARS'
    const r = rate || suggestedRate(db.fxRates, v.date) || o.fxRate
    const amt = ac === o.currency ? o.balance : convert(o.balance, o.currency, ac, r)
    f.set('amount', ac === 'USD' ? Math.round(amt * 100) / 100 : Math.round(amt))
  }
  const pick = (id: string) => { f.set('linkId', id); proposeFor(open.find((x) => x.id === id)) }

  // preselección: propone el saldo completo de la operación indicada
  useEffect(() => {
    if (v.linkId && v.amount === '' && selected) proposeFor(selected)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Al elegir proveedor o cliente, se propone la operación más vieja con saldo (la que se suele cancelar primero).
  useEffect(() => {
    if (isCrew || v.linkId || !open.length) return
    const oldest = open.reduce((a, b) => (b.date < a.date ? b : a))
    pick(oldest.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.partyId, open.length])

  const onMethod = (m: PaymentMethod) => {
    f.set('method', m)
    f.set('endorseId', '')
    // Los cheques que se cobran van a la cartera hasta depositarlos.
    if ((m === 'Cheque' || m === 'Echeq') && mode === 'cobro' && cartera) f.set('accountId', cartera.id)
  }
  const onEndorse = (id: string) => {
    f.set('endorseId', id)
    const c = endorsable.find((x) => x.id === id)
    if (c && cartera) { f.set('accountId', cartera.id); f.set('amount', c.amount) }
  }

  const save = async () => {
    const ok = f.validate({
      partyId: (x) => (isCrew ? undefined : required(mode === 'pago' ? 'El proveedor' : 'El cliente')(x)),
      linkId: required('La operación'),
      amount: (x) => positive()(x) || (selected && isCrew && cancels > selected.balance + 1 ? `Supera lo que se debe (${formatMoney(selected.balance, opCur)}). Si es un adelanto, cargá la diferencia como anticipo al personal, en Mano de obra.` : undefined) || (selected && over && !split ? `Supera el saldo (${formatMoney(selected.balance, opCur)}). Un cheque se imputa entero: cargá el importe del saldo o registralo a cuenta.` : undefined),
      date: required('La fecha'),
      fxRate: (x) => (needsRate ? validateRate(x === '' ? '' : Number(x)) : undefined),
      chequeNumber: (x) => (isCheque && !endorse && !String(x).trim() ? 'Ingresá el número del cheque' : undefined),
      chequeDue: (x) => (isCheque && !endorse && !x ? 'Ingresá la fecha de pago' : undefined),
    })
    if (!ok || (!selected && !aCuenta)) {
      toast({ tone: 'error', title: 'Revisá los datos', description: 'Elegí la operación y un importe válido.' })
      return
    }
    // Un pago que deja la cuenta en negativo: pide confirmación (no aplica al endosar un cheque de la cartera).
    if (mode === 'pago' && !endorse && !(await overdraft(v.accountId, num(v.amount)))) return
    const amount = accCur === 'USD' ? Math.round(num(v.amount) * 100) / 100 : Math.round(num(v.amount))
    if (!(await dup({ type: mode === 'pago' ? 'egreso' : 'ingreso', accountId: v.accountId, amount, date: v.date, partyId: v.partyId || undefined, linkId: aCuenta ? v.partyId : v.linkId }))) return
    const newId = uid('m-')
    const partyName = mode === 'pago' ? idx.byId.supplier.get(v.partyId)?.name : idx.byId.client.get(v.partyId)?.name
    // En un pago imputado, `sel` es la operación elegida (validado arriba).
    const sel = selected ?? { balance: 0, label: '', number: '' }
    transact((d) => {
      let m: Partial<Movement>
      if (aCuenta) {
        m = mode === 'pago'
          ? { type: 'egreso', categoryId: cat(d, 'c-mer'), activity: 'Reventa de cebolla', description: `Anticipo a ${partyName}`, link: { kind: 'onAccount', id: v.partyId }, partyId: v.partyId }
          : { type: 'ingreso', categoryId: cat(d, 'c-vcb'), activity: 'Reventa de cebolla', description: `Cobro a cuenta de ${partyName}`, link: { kind: 'onAccount', id: v.partyId }, partyId: v.partyId }
      } else if (settlementId) {
        const st = d.settlements.find((x) => x.id === v.linkId)!
        m = { type: 'egreso', categoryId: cat(d, st.employeeId ? 'c-sue' : 'c-cua'), activity: st.crewId ? 'Cuadrillas' : st.lotId || st.campaignId ? 'Producción propia' : 'Administración', description: `${cancels >= sel.balance - 0.01 ? 'Pago' : 'Pago a cuenta'} liquidación ${st.number} — ${sel.label.replace('Liquidación · ', '')}`, link: { kind: 'settlement', id: st.id } }
      } else if (isCrew) {
        const j = d.crewJobs.find((x) => x.id === v.linkId)!
        m = { type: 'egreso', categoryId: cat(d, j.employeeId ? 'c-sue' : 'c-cua'), activity: j.lotId ? 'Producción propia' : 'Cuadrillas', description: `Pago ${sel.label.split(' · ')[0]} — ${j.task}`, link: { kind: 'crewJob', id: j.id }, lotId: j.lotId || undefined }
      } else if (mode === 'pago') {
        const p = d.purchases.find((x) => x.id === v.linkId)!
        const prod = d.products.find((x) => x.id === p.productId)
        m = { type: 'egreso', categoryId: cat(d, 'c-mer'), activity: prod?.line === 'Cebolla' ? 'Reventa de cebolla' : 'Otros productos', description: `${cancels >= sel.balance - 0.01 ? 'Pago' : 'Pago a cuenta'} compra ${p.number} — ${partyName}`, link: { kind: 'purchase', id: p.id }, partyId: p.supplierId }
      } else {
        const s = d.sales.find((x) => x.id === v.linkId)!
        const prod = d.products.find((x) => x.id === s.productId)
        m = { type: 'ingreso', categoryId: cat(d, prod?.line === 'Cebolla' ? 'c-vcb' : 'c-vot'), activity: s.activity, description: `${cancels >= sel.balance - 0.01 ? 'Cobro' : 'Cobro parcial'} venta ${s.number} — ${partyName}`, link: { kind: 'sale', id: s.id }, partyId: s.clientId }
        if (cancels >= sel.balance - 0.01 && s.status === 'Entregada') s.status = 'Cerrada'
      }
      d.movements.push({ ...m, id: newId, number: nextNo(d.movements, 'M-', 5), date: v.date, amount, currency: accCur, fxRate: rate || undefined, accountId: v.accountId, method: v.method, receipt: v.receipt || (isCheque && !endorse ? `${v.method === 'Echeq' ? 'E-cheq' : 'Cheque'} N° ${v.chequeNumber}` : ''), notes: '', createdAt: new Date().toISOString() } as Movement)
      if (split) {
        // Se registra a cuenta y se imputa a la operación: lo que sobra queda a cuenta (se divide en dos movimientos).
        const mv = d.movements.find((x) => x.id === newId)!
        mv.link = { kind: 'onAccount', id: v.partyId }
        mv.partyId = v.partyId
        mv.description = mode === 'pago' ? `Pago a ${partyName}` : `Cobro de ${partyName}`
        const r = applyOnAccount(d, newId, v.linkId)
        if (r.rest > 0) mv.description = `${mv.description} — resto a cuenta`
      }
      if (endorse) {
        const c = d.cheques.find((x) => x.id === endorse.id)!
        c.status = 'Endosado'
        c.history.push({ date: v.date, status: 'Endosado', note: `Endosado a ${partyName}`, movementId: newId })
      } else if (isCheque) {
        const ch: Cheque = {
          id: uid('ch-'), direction: mode === 'cobro' ? 'recibido' : 'emitido', kind: v.method as Cheque['kind'], number: v.chequeNumber.trim(), bank: v.chequeBank.trim(),
          drawer: mode === 'cobro' ? partyName ?? '' : d.settings.companyName, partyId: v.partyId || undefined, amount, currency: accCur,
          issueDate: v.date, dueDate: v.chequeDue, status: mode === 'cobro' ? 'En cartera' : 'Emitido', movementId: newId,
          history: [{ date: v.date, status: mode === 'cobro' ? 'En cartera' : 'Emitido', note: m.description ?? '', movementId: newId }], notes: '',
        }
        d.cheques.push(ch)
      }
    })
    toast({ tone: 'success', title: aCuenta ? (mode === 'pago' ? 'Anticipo registrado' : 'Cobro a cuenta registrado') : mode === 'pago' ? 'Pago registrado' : 'Cobro registrado',
      description: aCuenta || !selected ? `${formatMoney(amount, accCur)} a cuenta de ${partyName} — se imputa a una ${mode === 'pago' ? 'compra' : 'venta'} desde la cuenta corriente` : split ? `${selected.number} quedó saldada; ${formatMoney(restOp, opCur)} quedan a cuenta de ${partyName}${partyName?.endsWith('.') ? '' : '.'}` : `${formatMoney(amount, accCur)} imputado a ${selected.number}. Saldo restante: ${formatMoney(Math.max(0, selected.balance - cancels), opCur)}`,
      action: mode === 'cobro' && !isCrew ? { label: 'Ver recibo', run: () => openO({ kind: 'doc', doc: 'recibo', id: newId }) } : undefined })
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      icon={<HandCoins className="size-4.5" />}
      title={settlementId ? 'Pagar liquidación' : isCrew ? 'Pagar jornales' : mode === 'pago' ? 'Registrar pago' : 'Registrar cobro'}
      description={mode === 'pago' ? 'El pago se imputa a una operación y descuenta el saldo pendiente.' : 'El cobro se imputa a una venta y descuenta el saldo del cliente.'}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save}>{mode === 'pago' ? 'Registrar pago' : 'Registrar cobro'}</Button></>}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {!isCrew && (
          <Field label={mode === 'pago' ? 'Proveedor' : 'Cliente'} required error={f.errors.partyId} className="sm:col-span-2">
            <Select value={v.partyId} onChange={(e) => { f.set('partyId', e.target.value); f.set('linkId', ''); f.set('amount', '') }} placeholder="Seleccioná…" invalid={!!f.errors.partyId}>
              {parties.map((p) => {
                const b = partyBalance(p.id)
                const ds = extrasOf(p.id)
                const hb = ds.reduce((t, d) => t + d.balance, 0)
                return <option key={p.id} value={p.id}>{p.name}{b > 0 ? ` — saldo ${money(b)}` : ''}{hb > 0 ? ` — ${extraLabel(ds).replace(/^de /, '')} ${money(hb)}` : ''}</option>
              })}
            </Select>
          </Field>
        )}
        {(v.partyId || isCrew) && (
          <div className="sm:col-span-2">
            <div className="text-[12.5px] font-medium text-ink-2 mb-1.5">Operación a imputar <span className="text-negative">*</span></div>
            {open.length === 0 && isCrew ? (
              <div className="rounded-xl border border-dashed border-line py-6">
                <EmptyState title="No hay saldos pendientes" description="No queda nada por pagar." />
              </div>
            ) : (
              <div className={cn('rounded-xl border divide-y divide-line overflow-hidden max-h-56 overflow-y-auto scrollbar-thin', f.errors.linkId ? 'border-negative/60' : 'border-line')}>
                {open.length === 0 && !extrasHere.length && <div className="px-3.5 py-2.5 text-[12.5px] text-muted">{mode === 'pago' ? 'Este proveedor no tiene compras impagas.' : 'Este cliente no tiene ventas pendientes de cobro.'}</div>}
                {extrasHere.map((d) => (
                  <button key={d.id} type="button" onClick={() => { onClose(); navigate(d.to ?? '/agenda') }} className="w-full flex items-center gap-3 px-3.5 py-2.5 text-left text-[13px] hover:bg-subtle cursor-pointer">
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-ink">{d.what} {d.number} <span className="text-muted font-normal">· vence {date(d.dueDate)}</span></div>
                      <div className="text-[12px] text-brand-700">{mode === 'pago' ? 'Se paga' : 'Se cobra'} desde {EXTRA_SCREEN[d.id.slice(0, 2)] ?? 'su pantalla'}: tocá para ir</div>
                    </div>
                    <div className="text-right">
                      <div className="text-[11.5px] text-muted">Saldo</div>
                      <div className="font-semibold text-ink tabular">{money(d.balance)}</div>
                    </div>
                  </button>
                ))}
                {open.map((o) => (
                  <label key={o.id} className={cn('flex items-center gap-3 px-3.5 py-2.5 cursor-pointer text-[13px]', v.linkId === o.id ? 'bg-brand-50' : 'hover:bg-subtle')}>
                    <input type="radio" name="op" className="accent-brand-600" checked={v.linkId === o.id} onChange={() => pick(o.id)} />
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-ink">{o.number} <span className="text-muted font-normal">· {date(o.date)}</span></div>
                      <div className="text-[12px] text-muted truncate">{o.label} · total {formatMoney(o.total, o.currency)}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-[11.5px] text-muted">Saldo</div>
                      <div className="font-semibold text-ink tabular">{formatMoney(o.balance, o.currency)}</div>
                    </div>
                  </label>
                ))}
                {!isCrew && (
                  <label className={cn('flex items-center gap-3 px-3.5 py-2.5 cursor-pointer text-[13px]', aCuenta ? 'bg-brand-50' : 'hover:bg-subtle')}>
                    <input type="radio" name="op" className="accent-brand-600" checked={aCuenta} onChange={() => f.set('linkId', ON_ACCOUNT)} />
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-ink">A cuenta</div>
                      <div className="text-[12px] text-muted">{mode === 'pago' ? 'Anticipo a un productor antes de la compra: se imputa después.' : 'Adelanto del cliente: se imputa después a una venta.'}</div>
                    </div>
                  </label>
                )}
              </div>
            )}
            {f.errors.linkId && <p className="text-[12px] text-negative mt-1">{f.errors.linkId}</p>}
          </div>
        )}
        <Field label="Medio">
          <Select value={v.method} onChange={(e) => onMethod(e.target.value as PaymentMethod)}>
            {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
          </Select>
        </Field>
        <Field label="Fecha" required>
          <Input type="date" value={v.date} max={today} onChange={(e) => { f.set('date', e.target.value); const sr = suggestedRate(db.fxRates, e.target.value); if (sr) f.set('fxRate', sr) }} />
        </Field>
        {isCheque && mode === 'pago' && !isCrew && endorsable.length > 0 && (
          <Field label="¿Endosar un cheque de la cartera?" className="sm:col-span-2" hint="Si elegís uno, sale de la cartera y queda como endosado a este proveedor.">
            <Select value={v.endorseId} onChange={(e) => onEndorse(e.target.value)}>
              <option value="">No, es un cheque propio</option>
              {endorsable.map((c) => <option key={c.id} value={c.id}>{c.kind} {c.number} · {c.bank} · {formatMoney(c.amount, c.currency)} · vence {date(c.dueDate)}</option>)}
            </Select>
          </Field>
        )}
        {isCheque && !endorse && (
          <>
            <Field label={`N° de ${v.method === 'Echeq' ? 'e-cheq' : 'cheque'}`} required error={f.errors.chequeNumber}><Input value={v.chequeNumber} onChange={(e) => f.set('chequeNumber', e.target.value)} inputMode="numeric" invalid={!!f.errors.chequeNumber} /></Field>
            <Field label="Banco"><Input value={v.chequeBank} onChange={(e) => f.set('chequeBank', e.target.value)} placeholder="Banco Nación, Provincia…" /></Field>
            <Field label="Fecha de pago" required error={f.errors.chequeDue} hint="Cuándo se puede depositar o se debita."><Input type="date" value={v.chequeDue} onChange={(e) => f.set('chequeDue', e.target.value)} /></Field>
          </>
        )}
        <Field label={mode === 'pago' ? 'Cuenta de origen' : 'Cuenta de destino'}>
          <Select value={v.accountId} disabled={!!endorse} onChange={(e) => { f.set('accountId', e.target.value); proposeFor(selected, e.target.value) }}>
            {db.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.currency === 'USD' ? ' (US$)' : ''}</option>)}
          </Select>
        </Field>
        <Field label={`Importe${accCur === 'USD' ? ' (en dólares)' : ''}`} required error={f.errors.amount}
          hint={split ? `Salda ${selected!.number} (${formatMoney(selected!.balance, opCur)}) y ${formatMoney(restOp, opCur)} quedan a cuenta de ${(mode === 'pago' ? idx.byId.supplier.get(v.partyId) : idx.byId.client.get(v.partyId))?.name ?? (mode === 'pago' ? 'el proveedor' : 'el cliente')}`.replace(/\.?$/, '.') : selected && needsRate && rate > 0 && accCur !== opCur ? `Cancela ${formatMoney(cancels, opCur)} de la operación` : undefined}>
          <NumberInput value={v.amount} onChange={(x) => f.set('amount', x)} prefix={accCur === 'USD' ? 'US$' : '$'} invalid={!!f.errors.amount} disabled={!!endorse} />
        </Field>
        {needsRate && (
          <Field label="Tipo de cambio del día" required error={f.errors.fxRate} hint="Pesos por dólar con que se convierte este pago.">
            <NumberInput value={v.fxRate} onChange={(x) => f.set('fxRate', x)} prefix="$" invalid={!!f.errors.fxRate} />
          </Field>
        )}
        <Field label="Comprobante" className="sm:col-span-2">
          <Input value={v.receipt} onChange={(e) => f.set('receipt', e.target.value)} placeholder="N° de recibo o de transferencia" />
        </Field>
      </div>
    </Modal>
  )
}
