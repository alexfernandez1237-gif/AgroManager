import { HandCoins } from 'lucide-react'
import { useStore } from '@/data/store'
import { nextNo } from '@/data/selectors'
import { PAYMENT_METHODS, type Activity, type Currency, type DB, type LinkKind, type PaymentMethod } from '@/data/types'
import { Button, Field, Input, Modal, NumberInput, Select, useToast } from '@/components/ui'
import { useForm, num, positive } from '@/lib/useForm'
import { convert, formatMoney, suggestedRate, validateRate } from '@/lib/currency'
import { uid } from '@/lib/utils'
import { applyOnAccount } from '@/lib/commercial'
import { useDuplicateGuard, useOverdraftGuard } from './guards'

/** Busca una categoría por nombre o la crea (para pagos de arrendamientos, canon, etc.). */
export function ensureCategory(d: DB, match: RegExp, name: string, type: 'ingreso' | 'egreso') {
  let c = d.categories.find((x) => x.type === type && match.test(x.name))
  if (!c) { c = { id: uid('c-'), name, type }; d.categories.push(c) }
  return c.id
}

/**
 * Pago o cobro vinculado a un registro (arrendamiento, cuota de canon…). El importe va en la moneda
 * de la cuenta; si el compromiso está en otra moneda se muestra cuánto cancela.
 */
export function QuickPayment({ title, type, currency, suggested, link, description, category, activity = 'Producción propia', partyId, onClose }: {
  title: string; type: 'ingreso' | 'egreso'; currency: Currency; suggested: number; link: { kind: LinkKind; id: string }; description: string
  category: { match: RegExp; name: string }; activity?: Activity; partyId?: string; onClose: () => void
}) {
  const { db, today, transact } = useStore()
  const toast = useToast()
  const guard = useOverdraftGuard()
  const dup = useDuplicateGuard()
  const first = db.accounts.find((a) => a.kind === 'Banco' && a.currency === currency) ?? db.accounts.find((a) => a.kind === 'Banco') ?? db.accounts[0]
  const f = useForm({ accountId: first?.id ?? '', amount: (Math.round(suggested * 100) / 100 || '') as number | '', date: today, method: 'Transferencia' as PaymentMethod, receipt: '', fxRate: (suggestedRate(db.fxRates, today) ?? '') as number | '' })
  const v = f.values
  const acc = db.accounts.find((a) => a.id === v.accountId)
  const accCur: Currency = acc?.currency ?? 'ARS'
  const needsRate = accCur !== currency || accCur === 'USD'
  const cancels = needsRate && num(v.fxRate) > 0 ? convert(num(v.amount), accCur, currency, num(v.fxRate)) : num(v.amount)
  // Hacienda, labores, insumos y fletes tienen un saldo: no se paga de más. Si sobra y hay con quién,
  // se salda la operación y el resto queda a cuenta de esa persona (igual que en un cobro o pago común).
  const capped = link.kind === 'herd' || link.kind === 'task' || link.kind === 'input' || link.kind === 'load'
  const splittable = capped && link.kind !== 'load' && !!partyId
  const over = capped && suggested > 0 && cancels > suggested + (currency === 'USD' ? 0.01 : Math.max(1, suggested * 0.005))
  const party = partyId ? (type === 'egreso' ? db.suppliers : db.clients).find((x) => x.id === partyId) : undefined
  const restOp = over ? cancels - suggested : 0
  const onAccount = (id: string) => {
    f.set('accountId', id)
    const c = db.accounts.find((a) => a.id === id)?.currency ?? 'ARS'
    const r = num(v.fxRate)
    if (suggested > 0) f.set('amount', c === currency ? suggested : r ? Math.round(convert(suggested, currency, c, r) * 100) / 100 : '')
  }
  const save = async () => {
    if (!f.validate({ amount: (x) => positive('El importe')(x) || (over && !(splittable && party) ? `Supera el saldo (${formatMoney(suggested, currency)}).` : undefined), fxRate: (x) => (needsRate ? validateRate(x === '' ? '' : Number(x)) : undefined) })) return
    if (type === 'egreso' && !(await guard(v.accountId, num(v.amount)))) return
    if (!(await dup({ type, accountId: v.accountId, amount: accCur === 'USD' ? Math.round(num(v.amount) * 100) / 100 : Math.round(num(v.amount)), date: v.date, partyId, linkId: link?.id }))) return
    const split = over && splittable && !!party
    transact((d) => {
      const id = uid('m-')
      d.movements.push({
        id, number: nextNo(d.movements, 'M-', 5), type, date: v.date, amount: accCur === 'USD' ? Math.round(num(v.amount) * 100) / 100 : Math.round(num(v.amount)),
        currency: accCur, fxRate: num(v.fxRate) || undefined, categoryId: ensureCategory(d, category.match, category.name, type), activity, accountId: v.accountId,
        method: v.method, description, receipt: v.receipt.trim(), notes: '', link: split ? { kind: 'onAccount', id: partyId! } : link, partyId, createdAt: new Date().toISOString(),
      })
      if (split) {
        applyOnAccount(d, id, link.id)
        const rest = d.movements.find((m) => m.id === id)
        if (rest?.link?.kind === 'onAccount') rest.description = `${description} — resto a cuenta`
      }
    })
    toast({ tone: 'success', title: type === 'egreso' ? 'Pago registrado' : 'Cobro registrado', description: split ? `Quedó saldado; ${formatMoney(restOp, currency)} quedan a cuenta de ${party!.name}.` : `${formatMoney(num(v.amount), accCur)}${accCur !== currency ? ` · cancela ${formatMoney(cancels, currency)}` : ''}` })
    onClose()
  }
  return (
    <Modal open onClose={onClose} size="sm" icon={<HandCoins className="size-4.5" />} title={title} description={description}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save}>{type === 'egreso' ? 'Registrar pago' : 'Registrar cobro'}</Button></>}>
      <div className="grid gap-4">
        <Field label={type === 'egreso' ? 'Cuenta de origen' : 'Cuenta de destino'}>
          <Select value={v.accountId} onChange={(e) => onAccount(e.target.value)}>{db.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.currency === 'USD' ? ' (US$)' : ''}</option>)}</Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Importe" required error={f.errors.amount} hint={over && splittable && party ? `Salda ${formatMoney(suggested, currency)} y ${formatMoney(restOp, currency)} quedan a cuenta de ${party.name}.` : accCur !== currency && cancels > 0 ? `Cancela ${formatMoney(cancels, currency)}` : undefined}><NumberInput value={v.amount} onChange={(x) => f.set('amount', x)} prefix={accCur === 'USD' ? 'US$' : '$'} invalid={!!f.errors.amount} /></Field>
          <Field label="Fecha"><Input type="date" value={v.date} max={today} onChange={(e) => { f.set('date', e.target.value); const r = suggestedRate(db.fxRates, e.target.value); if (r) f.set('fxRate', r) }} /></Field>
        </div>
        {needsRate && <Field label="Tipo de cambio del día" required error={f.errors.fxRate}><NumberInput value={v.fxRate} onChange={(x) => f.set('fxRate', x)} prefix="$" invalid={!!f.errors.fxRate} /></Field>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Medio"><Select value={v.method} onChange={(e) => f.set('method', e.target.value as PaymentMethod)}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</Select></Field>
          <Field label="Comprobante"><Input value={v.receipt} onChange={(e) => f.set('receipt', e.target.value)} placeholder="Recibo, transferencia…" /></Field>
        </div>
      </div>
    </Modal>
  )
}
