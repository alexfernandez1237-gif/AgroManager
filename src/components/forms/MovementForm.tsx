import { useEffect, useRef, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, Link2, Wallet } from 'lucide-react'
import { MediaGallery } from '@/components/media'
import { clearKind } from '@/lib/media'
import { useStore } from '@/data/store'
import { ACTIVITIES, PAYMENT_METHODS, type Activity, type Movement, type MovementType, type PaymentMethod } from '@/data/types'
import { Button, Field, Input, Modal, NumberInput, Select, Textarea, useToast } from '@/components/ui'
import { useDuplicateGuard, useOverdraftGuard } from './guards'
import { useForm, num, positive, required } from '@/lib/useForm'
import { money } from '@/lib/format'
import { formatMoney, suggestedRate, validateRate } from '@/lib/currency'
import { cn, uid } from '@/lib/utils'

export function MovementForm({ id, type: initialType, onClose }: { id?: string; type?: MovementType; onClose: () => void }) {
  const { db, today, insert, update, nextNumber, idx } = useStore()
  const toast = useToast()
  const overdraft = useOverdraftGuard()
  const dup = useDuplicateGuard()
  const existing = id ? db.movements.find((m) => m.id === id) : undefined
  const [mid] = useState(() => existing?.id ?? uid('m-'))
  // Al elegir la categoría se propone la actividad: la que más se usó con esa categoría o, si no hay, la que sugiere el nombre.
  const onCategory = (id: string) => {
    f.set('categoryId', id)
    if (v.activity) return
    const count = new Map<Activity, number>()
    for (const m of db.movements) if (m.categoryId === id && m.activity) count.set(m.activity, (count.get(m.activity) ?? 0) + 1)
    const used = [...count].sort((a, b) => b[1] - a[1])[0]?.[0]
    const name = (db.categories.find((c) => c.id === id)?.name ?? '').toLowerCase()
    const guess: Activity | undefined = /hacienda|ganad/.test(name) ? 'Ganadería' : /administr|impuesto|tasa|honorario|sueldo/.test(name) ? 'Administración' : /cuadrilla|mano de obra/.test(name) ? 'Cuadrillas' : /mercader/.test(name) ? 'Reventa de cebolla' : undefined
    const act = used ?? guess
    if (act) f.set('activity', act)
  }
  const saved = useRef(false)
  // Si se cancela un movimiento nuevo, se descartan los archivos que se hayan adjuntado
  useEffect(() => () => { if (!existing && !saved.current) clearKind('movement', mid) }, [existing, mid])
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
    fxRate: (existing?.fxRate ?? suggestedRate(db.fxRates, existing?.date ?? today) ?? '') as number | '',
  })
  const v = f.values
  const accCur = db.accounts.find((a) => a.id === v.accountId)?.currency ?? 'ARS'
  const usd = accCur === 'USD'
  const cats = db.categories.filter((c) => c.type === v.type)
  const linked = existing?.link
  const linkLabel = linked
    ? linked.kind === 'purchase' ? `Compra ${db.purchases.find((p) => p.id === linked.id)?.number ?? ''}`
      : linked.kind === 'sale' ? `Venta ${db.sales.find((s) => s.id === linked.id)?.number ?? ''}`
      : 'Trabajo de cuadrilla'
    : ''
  const parties = v.type === 'ingreso' ? db.clients : db.suppliers

  const save = async () => {
    const ok = f.validate({
      amount: positive(),
      date: required('La fecha'),
      categoryId: required('La categoría'),
      activity: required('La actividad'),
      accountId: required('La cuenta'),
      fxRate: (x) => (usd ? validateRate(x === '' ? '' : Number(x)) : undefined),
      description: (x) => (!String(x).trim() ? 'Ingresá una descripción breve' : undefined),
    })
    if (!ok) {
      toast({ tone: 'error', title: 'Revisá los datos del formulario', description: 'Hay campos obligatorios sin completar.' })
      return
    }
    // Un egreso que deja la cuenta en negativo: pide confirmación.
    if (v.type === 'egreso') {
      const back = existing && existing.accountId === v.accountId ? (existing.type === 'egreso' ? existing.amount : -existing.amount) : 0
      if (!(await overdraft(v.accountId, num(v.amount), back))) return
    }
    if (!existing && !(await dup({ type: v.type, accountId: v.accountId, amount: num(v.amount), date: v.date, partyId: v.partyId || undefined, linkId: linked?.id }))) return
    const data = {
      currency: accCur, fxRate: num(v.fxRate) || undefined,
      type: v.type, amount: usd ? Math.round(num(v.amount) * 100) / 100 : num(v.amount), date: v.date, categoryId: v.categoryId, activity: v.activity as Activity, accountId: v.accountId,
      method: v.method, description: v.description.trim(), receipt: v.receipt.trim(), notes: v.notes.trim(),
      lotId: v.lotId || undefined, partyId: v.partyId || undefined,
    }
    if (existing) {
      update('movements', existing.id, data)
      toast({ tone: 'success', title: 'Movimiento actualizado', description: `${existing.number} · ${formatMoney(data.amount, accCur)}` })
    } else {
      const number = nextNumber('movements')
      saved.current = true
      insert('movements', { ...data, id: mid, number, createdAt: new Date().toISOString() } as Movement)
      toast({ tone: 'success', title: v.type === 'ingreso' ? 'Ingreso registrado' : 'Egreso registrado', description: `${number} · ${formatMoney(data.amount, accCur)}` })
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
              <span className={cn('size-8 rounded-xl grid place-items-center', t === 'ingreso' ? 'bg-positive/10 text-positive' : 'bg-warning/10 text-warning')}>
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
          <div className="sm:col-span-2 flex items-center gap-2 rounded-xl bg-info-soft text-info px-3 py-2 text-[12.5px]">
            <Link2 className="size-4" /> Vinculado a {linkLabel}. El tipo de movimiento no se puede cambiar.
          </div>
        )}
        <Field label="Importe" required error={f.errors.amount}>
          <NumberInput value={v.amount} onChange={(x) => f.set('amount', x)} prefix={usd ? 'US$' : '$'} invalid={!!f.errors.amount} />
        </Field>
        {usd && (
          <Field label="Tipo de cambio" required error={f.errors.fxRate} hint={num(v.fxRate) > 0 && num(v.amount) > 0 ? `= ${money(num(v.amount) * num(v.fxRate))}` : 'Pesos por dólar del día'}>
            <NumberInput value={v.fxRate} onChange={(x) => f.set('fxRate', x)} prefix="$" invalid={!!f.errors.fxRate} />
          </Field>
        )}
        <Field label="Fecha" required error={f.errors.date}>
          <Input type="date" value={v.date} max={today} onChange={(e) => { f.set('date', e.target.value); if (!existing) { const sr = suggestedRate(db.fxRates, e.target.value); if (sr) f.set('fxRate', sr) } }} invalid={!!f.errors.date} />
        </Field>
        <Field label="Categoría" required error={f.errors.categoryId}>
          <Select value={v.categoryId} onChange={(e) => onCategory(e.target.value)} placeholder="Seleccioná una categoría" invalid={!!f.errors.categoryId}>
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
            {db.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.currency === 'USD' ? ' (US$)' : ''}</option>)}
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
        <Field label="Comprobante" className="sm:col-span-2">
          <Input value={v.receipt} onChange={(e) => f.set('receipt', e.target.value)} placeholder="N° de factura, recibo o remito" />
        </Field>
        <div className="sm:col-span-2 rounded-xl border border-line bg-subtle/60 p-3">
          <MediaGallery kind="movement" refId={mid} title="Foto o PDF del comprobante" hint="Se guarda en este navegador (demo). En el celular podés sacar la foto directamente." accept="image/*,application/pdf" cols={6} emptyText="Sin archivos adjuntos." />
        </div>
        <Field label="Observaciones" className="sm:col-span-2">
          <Textarea value={v.notes} onChange={(e) => f.set('notes', e.target.value)} placeholder="Información adicional (opcional)" rows={2} />
        </Field>
      </div>
    </Modal>
  )
}
