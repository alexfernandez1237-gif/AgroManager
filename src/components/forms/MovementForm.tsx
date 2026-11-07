import { ArrowDownLeft, ArrowUpRight, FileText, Link2, Paperclip, Wallet, X } from 'lucide-react'
import { useStore } from '@/data/store'
import { ACTIVITIES, PAYMENT_METHODS, type Activity, type Movement, type MovementType, type PaymentMethod } from '@/data/types'
import { Button, Field, Input, Modal, NumberInput, Select, Textarea, useToast } from '@/components/ui'
import { useForm, num, positive, required } from '@/lib/useForm'
import { money } from '@/lib/format'
import { cn, uid } from '@/lib/utils'

export function MovementForm({ id, type: initialType, onClose }: { id?: string; type?: MovementType; onClose: () => void }) {
  const { db, today, insert, update, nextNumber, idx } = useStore()
  const toast = useToast()
  const existing = id ? db.movements.find((m) => m.id === id) : undefined
  const f = useForm({
    type: (existing?.type ?? initialType ?? 'egreso') as MovementType,
    amount: (existing?.amount ?? '') as number | '',
    date: existing?.date ?? today,
    categoryId: existing?.categoryId ?? '',
    activity: (existing?.activity ?? '') as Activity | '',
    accountId: existing?.accountId ?? db.accounts[1]?.id ?? '',
    method: (existing?.method ?? 'Transferencia') as PaymentMethod,
    description: existing?.description ?? '',
    receipt: existing?.receipt ?? '',
    notes: existing?.notes ?? '',
    lotId: existing?.lotId ?? '',
    partyId: existing?.partyId ?? '',
  })
  const v = f.values
  const cats = db.categories.filter((c) => c.type === v.type)
  const linked = existing?.link
  const linkLabel = linked
    ? linked.kind === 'purchase' ? `Compra ${db.purchases.find((p) => p.id === linked.id)?.number ?? ''}`
      : linked.kind === 'sale' ? `Venta ${db.sales.find((s) => s.id === linked.id)?.number ?? ''}`
      : 'Trabajo de cuadrilla'
    : ''
  const parties = v.type === 'ingreso' ? db.clients : db.suppliers

  const save = () => {
    const ok = f.validate({
      amount: positive(),
      date: required('La fecha'),
      categoryId: required('La categoría'),
      activity: required('La actividad'),
      accountId: required('La cuenta'),
      description: (x) => (!String(x).trim() ? 'Ingresá una descripción breve' : undefined),
    })
    if (!ok) {
      toast({ tone: 'error', title: 'Revisá los datos del formulario', description: 'Hay campos obligatorios sin completar.' })
      return
    }
    const data = {
      type: v.type, amount: num(v.amount), date: v.date, categoryId: v.categoryId, activity: v.activity as Activity, accountId: v.accountId,
      method: v.method, description: v.description.trim(), receipt: v.receipt.trim(), notes: v.notes.trim(),
      lotId: v.lotId || undefined, partyId: v.partyId || undefined,
    }
    if (existing) {
      update('movements', existing.id, data)
      toast({ tone: 'success', title: 'Movimiento actualizado', description: `${existing.number} · ${money(data.amount)}` })
    } else {
      const number = nextNumber('movements')
      insert('movements', { ...data, id: uid('m-'), number, createdAt: new Date().toISOString() } as Movement)
      toast({ tone: 'success', title: v.type === 'ingreso' ? 'Ingreso registrado' : 'Egreso registrado', description: `${number} · ${money(data.amount)}` })
    }
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      icon={<Wallet className="size-4.5" />}
      title={existing ? `Editar movimiento ${existing.number}` : 'Nuevo movimiento'}
      description="Registrá un ingreso o egreso de dinero."
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={save}>{existing ? 'Guardar cambios' : 'Registrar movimiento'}</Button>
        </>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2 grid grid-cols-2 gap-2">
          {(['ingreso', 'egreso'] as const).map((t) => (
            <button
              key={t}
              type="button"
              disabled={!!linked}
              onClick={() => { f.set('type', t); f.set('categoryId', ''); f.set('partyId', '') }}
              className={cn(
                'flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition-all cursor-pointer disabled:cursor-not-allowed',
                v.type === t ? (t === 'ingreso' ? 'border-positive/50 bg-positive-soft ring-1 ring-positive/30' : 'border-warning/40 bg-warning-soft ring-1 ring-warning/30') : 'border-line hover:border-line-strong bg-surface',
              )}
            >
              <span className={cn('size-8 rounded-lg grid place-items-center', t === 'ingreso' ? 'bg-positive/10 text-positive' : 'bg-warning/10 text-warning')}>
                {t === 'ingreso' ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}
              </span>
              <span>
                <span className="block text-[13.5px] font-medium text-ink">{t === 'ingreso' ? 'Ingreso' : 'Egreso'}</span>
                <span className="block text-[12px] text-muted">{t === 'ingreso' ? 'Entra dinero' : 'Sale dinero'}</span>
              </span>
            </button>
          ))}
        </div>
        {linked && (
          <div className="sm:col-span-2 flex items-center gap-2 rounded-lg bg-info-soft text-info px-3 py-2 text-[12.5px]">
            <Link2 className="size-4" /> Vinculado a {linkLabel}. El tipo de movimiento no se puede cambiar.
          </div>
        )}
        <Field label="Importe" required error={f.errors.amount}>
          <NumberInput value={v.amount} onChange={(x) => f.set('amount', x)} prefix="$" invalid={!!f.errors.amount} />
        </Field>
        <Field label="Fecha" required error={f.errors.date}>
          <Input type="date" value={v.date} max={today} onChange={(e) => f.set('date', e.target.value)} invalid={!!f.errors.date} />
        </Field>
        <Field label="Categoría" required error={f.errors.categoryId}>
          <Select value={v.categoryId} onChange={(e) => f.set('categoryId', e.target.value)} placeholder="Seleccioná una categoría" invalid={!!f.errors.categoryId}>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Actividad" required error={f.errors.activity}>
          <Select value={v.activity} onChange={(e) => f.set('activity', e.target.value as Activity)} placeholder="Seleccioná una actividad" invalid={!!f.errors.activity}>
            {ACTIVITIES.map((a) => <option key={a} value={a}>{a}</option>)}
          </Select>
        </Field>
        <Field label="Cuenta" required error={f.errors.accountId}>
          <Select value={v.accountId} onChange={(e) => f.set('accountId', e.target.value)} invalid={!!f.errors.accountId}>
            {db.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
        </Field>
        <Field label="Medio de pago">
          <Select value={v.method} onChange={(e) => f.set('method', e.target.value as PaymentMethod)}>
            {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
          </Select>
        </Field>
        <Field label="Descripción" required error={f.errors.description} className="sm:col-span-2">
          <Input value={v.description} onChange={(e) => f.set('description', e.target.value)} placeholder={v.type === 'ingreso' ? 'Ej.: Cobro venta de cebolla' : 'Ej.: Compra de gasoil para tractor'} invalid={!!f.errors.description} />
        </Field>
        <Field label={v.type === 'ingreso' ? 'Cliente (opcional)' : 'Proveedor (opcional)'}>
          <Select value={v.partyId} onChange={(e) => f.set('partyId', e.target.value)} placeholder="Sin asociar">
            {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
        <Field label="Lote (opcional)" hint="Asociá el gasto a un lote para calcular costos de producción.">
          <Select value={v.lotId} onChange={(e) => f.set('lotId', e.target.value)} placeholder="Sin lote">
            {db.lots.map((l) => (
              <option key={l.id} value={l.id}>
                {idx.byId.field.get(l.fieldId)?.name} · {l.name} ({idx.byId.campaign.get(l.campaignId)?.name.replace('Campaña ', '')})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Comprobante" className="sm:col-span-2" hint="Demostración: el archivo no se sube a ningún servidor.">
          <div className="flex gap-2">
            <div className="flex-1">
              <Input value={v.receipt} onChange={(e) => f.set('receipt', e.target.value)} placeholder="N° de factura, recibo o remito" />
            </div>
            {v.receipt.endsWith('.pdf') ? (
              <Button onClick={() => f.set('receipt', '')} icon={<X className="size-4" />}>Quitar</Button>
            ) : (
              <Button icon={<Paperclip className="size-4" />} onClick={() => f.set('receipt', `comprobante-demo-${Date.now().toString().slice(-5)}.pdf`)}>
                Adjuntar demo
              </Button>
            )}
          </div>
          {v.receipt.endsWith('.pdf') && (
            <div className="mt-2 inline-flex items-center gap-2 rounded-lg border border-line bg-subtle px-2.5 py-1.5 text-[12.5px] text-ink-2">
              <FileText className="size-4 text-negative" /> {v.receipt} <span className="text-faint">· 84 KB</span>
            </div>
          )}
        </Field>
        <Field label="Observaciones" className="sm:col-span-2">
          <Textarea value={v.notes} onChange={(e) => f.set('notes', e.target.value)} placeholder="Información adicional (opcional)" rows={2} />
        </Field>
      </div>
    </Modal>
  )
}
