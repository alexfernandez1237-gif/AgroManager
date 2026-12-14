import { ArrowDown, ArrowLeftRight } from 'lucide-react'
import { useStore } from '@/data/store'
import { pickAccount } from '@/data/defaults'
import { accountBalance, nextNo } from '@/data/selectors'
import type { Movement } from '@/data/types'
import { Button, Field, Input, Modal, NumberInput, Select, Textarea, useToast } from '@/components/ui'
import { useForm, num, positive, required } from '@/lib/useForm'
import { convert, formatMoney, suggestedRate, validateRate } from '@/lib/currency'
import { uid } from '@/lib/utils'

/**
 * Transferencia entre cuentas propias: genera dos movimientos (egreso en origen,
 * ingreso en destino) vinculados por transferId. No cuentan como ingreso ni egreso
 * del negocio; sólo mueven saldo entre cuentas.
 */
export function TransferForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const { db, today, transact } = useStore()
  const toast = useToast()
  const leg = id ? db.movements.find((m) => m.id === id) : undefined
  const pair = leg?.transferId ? db.movements.filter((m) => m.transferId === leg.transferId) : []
  const out = pair.find((m) => m.type === 'egreso')
  const inn = pair.find((m) => m.type === 'ingreso')
  const f = useForm({
    from: out?.accountId ?? pickAccount(db, 'a-nac', 'Banco'),
    to: inn?.accountId ?? pickAccount(db, 'a-caja', 'Caja', pickAccount(db, 'a-nac', 'Banco')),
    amount: (out?.amount ?? '') as number | '',
    date: out?.date ?? today,
    description: out?.description.replace(/^Transferencia: /, '') ?? '',
    notes: out?.notes ?? '',
    fxRate: (out?.fxRate ?? inn?.fxRate ?? suggestedRate(db.fxRates, out?.date ?? today) ?? '') as number | '',
  })
  const v = f.values
  const curFrom = db.accounts.find((a) => a.id === v.from)?.currency ?? 'ARS'
  const curTo = db.accounts.find((a) => a.id === v.to)?.currency ?? 'ARS'
  const cross = curFrom !== curTo
  const rate = num(v.fxRate)
  // Entre monedas distintas (compra o venta de dólares) el destino recibe el importe convertido.
  const received = cross && rate > 0 ? convert(num(v.amount), curFrom, curTo, rate) : num(v.amount)
  const fromBal = accountBalance(db, v.from) + (out && out.accountId === v.from ? out.amount : 0)
  const name = (aid: string) => db.accounts.find((a) => a.id === aid)?.name ?? ''

  const save = () => {
    const ok = f.validate({
      amount: (x) => positive()(x) || (num(x) > fromBal ? `Supera el saldo disponible en origen (${formatMoney(fromBal, curFrom)})` : undefined),
      fxRate: (x) => (cross || curFrom === 'USD' ? validateRate(x === '' ? '' : Number(x)) : undefined),
      to: (x) => required('La cuenta de destino')(x) || (x === v.from ? 'Elegí una cuenta distinta a la de origen' : undefined),
      date: required('La fecha'),
    })
    if (!ok) { toast({ tone: 'error', title: 'Revisá la transferencia' }); return }
    const desc = v.description.trim() || `${name(v.from)} → ${name(v.to)}`
    const now = new Date().toISOString()
    transact((d) => {
      const r2 = (n: number, c: string) => (c === 'USD' ? Math.round(n * 100) / 100 : Math.round(n))
      const base = { date: v.date, categoryId: '', activity: 'Administración' as const, method: 'Transferencia' as const, receipt: '', notes: v.notes.trim(), fxRate: rate || undefined }
      const outData = { ...base, amount: r2(num(v.amount), curFrom), currency: curFrom, accountId: v.from, description: `Transferencia: ${desc}` }
      const inData = { ...base, amount: r2(received, curTo), currency: curTo, accountId: v.to, description: `Transferencia: ${desc}` }
      if (out && inn) {
        Object.assign(d.movements.find((m) => m.id === out.id)!, outData)
        Object.assign(d.movements.find((m) => m.id === inn.id)!, inData)
      } else {
        const tid = uid('tr-')
        const n1 = nextNo(d.movements, 'M-', 5)
        d.movements.push({ ...outData, id: uid('m-'), number: n1, type: 'egreso', transferId: tid, createdAt: now } as Movement)
        d.movements.push({ ...inData, id: uid('m-'), number: nextNo(d.movements, 'M-', 5), type: 'ingreso', transferId: tid, createdAt: now } as Movement)
      }
    })
    toast({ tone: 'success', title: out ? 'Transferencia actualizada' : 'Transferencia registrada', description: `${formatMoney(num(v.amount), curFrom)}${cross ? ` → ${formatMoney(received, curTo)}` : ''} · ${name(v.from)} → ${name(v.to)}` })
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      icon={<ArrowLeftRight className="size-4.5" />}
      title={out ? 'Editar transferencia' : 'Transferencia entre cuentas'}
      description="Mueve dinero entre tus cuentas. No se registra como ingreso ni como egreso."
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save}>{out ? 'Guardar cambios' : 'Transferir'}</Button></>}
    >
      <div className="flex flex-col gap-4">
        <div className="rounded-2xl border border-line bg-subtle p-4 flex flex-col gap-2">
          <Field label="Desde" hint={`Saldo disponible: ${formatMoney(fromBal, curFrom)}`}>
            <Select value={v.from} onChange={(e) => f.set('from', e.target.value)}>{db.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.currency === 'USD' ? ' (US$)' : ''}</option>)}</Select>
          </Field>
          <div className="flex justify-center"><span className="size-7 rounded-full bg-transfer-soft text-transfer grid place-items-center"><ArrowDown className="size-4" /></span></div>
          <Field label="Hacia" error={f.errors.to}>
            <Select value={v.to} onChange={(e) => f.set('to', e.target.value)} invalid={!!f.errors.to}>{db.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.currency === 'USD' ? ' (US$)' : ''}</option>)}</Select>
          </Field>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Importe" required error={f.errors.amount} hint={cross && rate > 0 && num(v.amount) > 0 ? `Llega ${formatMoney(received, curTo)}` : undefined}><NumberInput value={v.amount} onChange={(x) => f.set('amount', x)} prefix={curFrom === 'USD' ? 'US$' : '$'} invalid={!!f.errors.amount} /></Field>
          {(cross || curFrom === 'USD') && <Field label="Tipo de cambio" required error={f.errors.fxRate} hint={cross ? (curFrom === 'ARS' ? 'Compra de dólares: pesos por dólar.' : 'Venta de dólares: pesos por dólar.') : 'Pesos por dólar del día.'}><NumberInput value={v.fxRate} onChange={(x) => f.set('fxRate', x)} prefix="$" invalid={!!f.errors.fxRate} /></Field>}
          <Field label="Fecha" required><Input type="date" value={v.date} max={today} onChange={(e) => f.set('date', e.target.value)} /></Field>
          <Field label="Concepto" className="sm:col-span-2"><Input value={v.description} onChange={(e) => f.set('description', e.target.value)} placeholder="Ej.: Extracción para caja chica" /></Field>
          <Field label="Observaciones" className="sm:col-span-2"><Textarea rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} /></Field>
        </div>
      </div>
    </Modal>
  )
}
