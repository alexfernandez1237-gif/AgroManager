import { useMemo, useState } from 'react'
import { Beef, Trash2 } from 'lucide-react'
import { useStore } from '@/data/store'
import { nextNo } from '@/data/selectors'
import { CATTLE_CATEGORIES, DEATH_CAUSES, HERD_CHANNELS, HERD_KINDS, PAYMENT_METHODS, type Currency, type HerdMoveKind, type PaymentMethod } from '@/data/types'
import { Button, Field, Input, Modal, NumberInput, Select, Textarea, useConfirm, useToast } from '@/components/ui'
import { MediaGallery } from '@/components/media'
import { useForm, num } from '@/lib/useForm'
import { applyCredits, onAccountOf } from '@/lib/commercial'
import { headsAt, headsLabel, HerdError, herdSettled, herdStock, herdTotal, removeHerdMove, saveHerdMove, type HerdInput } from '@/lib/herd'
import { convert, formatMoney, suggestedRate } from '@/lib/currency'
import { addDays, date } from '@/lib/format'
import { cn, uid } from '@/lib/utils'
import { ensureCategory } from './QuickPayment'
import { CurrencyFields } from './trade-inputs'
import { SummaryBox, FormError, NeedsFirst } from './shared'
import { useOverdraftGuard } from './guards'
import { useUndoableTransact } from '@/lib/useUndo'

/** Movimiento de hacienda: nacimiento, compra, venta, muerte, traslado, cambio de categoría o existencia inicial. */
export function HerdMoveForm(props: { id?: string; kind?: HerdMoveKind; onClose: () => void }) {
  const { db } = useStore()
  if (!props.id && !db.fields.length) return <NeedsFirst title="Movimiento de hacienda" icon={<Beef className="size-4.5" />} onClose={props.onClose} to="/produccion/campos" action="Cargar un campo"
    text="La hacienda se lleva por campo: primero cargá el campo donde están los animales. Después registrá la existencia inicial (botón Inicial) y los movimientos." />
  return <HerdMoveFormInner {...props} />
}

function HerdMoveFormInner({ id, kind: presetKind, onClose }: { id?: string; kind?: HerdMoveKind; onClose: () => void }) {
  const { db, today, transact } = useStore()
  const toast = useToast()
  const undoTransact = useUndoableTransact()
  const confirm = useConfirm()
  const guard = useOverdraftGuard()
  const ex = id ? db.herdMoves.find((m) => m.id === id) : undefined
  // Campo con más hacienda como propuesta.
  const firstField = useMemo(() => {
    const st = herdStock(db)
    const by = new Map<string, number>()
    for (const [k, n] of st) { const f = k.split('|')[0]; by.set(f, (by.get(f) ?? 0) + n) }
    return [...by.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? db.fields[0]?.id ?? ''
  }, [db])
  const f = useForm({
    kind: (ex?.kind ?? presetKind ?? 'Nacimiento') as HerdMoveKind,
    date: ex?.date ?? today,
    fieldId: ex?.fieldId ?? firstField,
    category: ex?.category ?? (presetKind === 'Venta' ? 'Novillos' : 'Terneros'),
    heads: (ex?.heads ?? '') as number | '',
    toFieldId: ex?.toFieldId ?? '',
    toCategory: ex?.toCategory ?? '',
    partyId: ex?.partyId ?? '',
    avgKg: (ex?.kg && ex.heads ? Math.round((ex.kg / ex.heads) * 10) / 10 : '') as number | '',
    pricePerKg: (ex?.pricePerKg ?? '') as number | '',
    currency: (ex?.currency ?? 'ARS') as Currency,
    fxRate: (ex?.fxRate ?? suggestedRate(db.fxRates, today) ?? '') as number | '',
    commissionPct: (ex?.commissionPct ?? '') as number | '',
    channel: ex?.channel ?? '',
    dueDate: ex?.dueDate ?? addDays(today, 30),
    dte: ex?.dte ?? '',
    cause: ex?.cause ?? 'Desconocida',
    notes: ex?.notes ?? '',
    settleNow: '' as number | '',
    accountId: db.accounts.find((a) => a.kind === 'Banco' && a.currency === 'ARS')?.id ?? db.accounts[0]?.id ?? '',
    method: 'Transferencia' as PaymentMethod,
    useCredits: true,
  })
  const v = f.values
  const [err, setErr] = useState('')
  const trade = v.kind === 'Venta' || v.kind === 'Compra'
  const out = v.kind === 'Venta' || v.kind === 'Muerte' || v.kind === 'Traslado' || v.kind === 'Cambio de categoría'
  const stock = useMemo(() => herdStock(db, v.date, ex?.id), [db, v.date, ex?.id])
  const have = headsAt(stock, v.fieldId, v.category)
  const heads = num(v.heads)
  const kgT = trade ? Math.round(num(v.avgKg) * heads) : 0
  const gross = kgT * num(v.pricePerKg)
  const comm = (gross * num(v.commissionPct)) / 100
  const total = herdTotal({ kind: v.kind, kg: kgT, pricePerKg: num(v.pricePerKg), commissionPct: num(v.commissionPct), currency: v.currency })
  // Lo que el cliente (o proveedor) dejó a cuenta se puede imputar a esta operación nueva.
  const credits = !ex && trade && v.partyId ? onAccountOf(db, v.partyId).filter((m) => m.type === (v.kind === 'Venta' ? 'ingreso' : 'egreso')) : []
  const rateNow = num(v.fxRate) || suggestedRate(db.fxRates, v.date) || 0
  const creditValue = credits.reduce((t, m) => t + (m.currency === v.currency ? m.amount : convert(m.amount, m.currency, v.currency, m.fxRate || rateNow)), 0)
  const creditApplied = v.useCredits ? Math.min(creditValue, Math.max(0, total - num(v.settleNow))) : 0
  const settled = ex ? herdSettled(db, ex) : num(v.settleNow) + creditApplied
  const fm = (n: number) => formatMoney(n, v.currency)
  const fieldName = (fid: string) => db.fields.find((x) => x.id === fid)?.name ?? ''
  const fieldHeads = (fid: string) => [...stock.entries()].filter(([k]) => k.startsWith(`${fid}|`)).reduce((t, [, n]) => t + Math.max(0, n), 0)
  const parties = v.kind === 'Venta' ? db.clients : db.suppliers
  const sortedParties = [...parties].sort((a, b) => Number(/hacienda|frigor/i.test(b.type)) - Number(/hacienda|frigor/i.test(a.type)) || a.name.localeCompare(b.name))

  const setKind = (k: HerdMoveKind) => {
    f.set('kind', k)
    if (k === 'Nacimiento' && !['Terneros', 'Terneras'].includes(v.category)) f.set('category', 'Terneros')
    if (k === 'Venta' && v.commissionPct === '') f.set('commissionPct', 0)
    setErr('')
  }
  const input = (): HerdInput => ({
    id: ex?.id, date: v.date, kind: v.kind, fieldId: v.fieldId, category: v.category, heads,
    toFieldId: v.toFieldId || undefined, toCategory: v.toCategory || undefined,
    partyId: v.partyId || undefined, kg: trade ? kgT : undefined, pricePerKg: trade ? num(v.pricePerKg) : undefined, currency: v.currency,
    fxRate: v.currency === 'USD' ? num(v.fxRate) || undefined : undefined, commissionPct: num(v.commissionPct) || undefined, channel: v.channel || undefined,
    dueDate: trade ? v.dueDate : undefined, dte: v.dte, cause: v.cause, notes: v.notes,
  })
  const fail = (msg: string) => setErr(msg)
  const save = async () => {
    setErr('')
    const x = input()
    if (trade && num(v.avgKg) > 1500) { fail(`${num(v.avgKg).toLocaleString('es-AR')} kg por cabeza es demasiado: el peso promedio es por animal (un novillo pesa entre 300 y 600 kg).`); return }
    if (trade && num(v.settleNow) > total + 1) { fail(`Lo ${v.kind === 'Venta' ? 'cobrado' : 'pagado'} no puede superar el total (${fm(total)}).`); return }
    // Al editar: el total no puede quedar por debajo de lo ya cobrado o pagado.
    if (ex && trade) { const done = herdSettled(db, ex); if (total < done - 1) { fail(`El total no puede ser menor a lo ya ${v.kind === 'Venta' ? 'cobrado' : 'pagado'} (${fm(done)}).`); return } }
    try { saveHerdMove(structuredClone(db), x) } catch (e) { if (e instanceof HerdError) { fail(e.message); return } throw e }
    if (!ex && trade && v.kind === 'Compra' && num(v.settleNow) > 0) {
      const acc = db.accounts.find((a) => a.id === v.accountId)
      const rate = num(v.fxRate) || suggestedRate(db.fxRates, v.date) || 0
      if (acc && !(await guard(acc.id, convert(num(v.settleNow), v.currency, acc.currency, rate)))) return
    }
    let nro = ''
    transact((d) => {
      const m = saveHerdMove(d, x)
      nro = m.number
      const amt = num(v.settleNow)
      if (!ex && trade && amt > 0) {
        const acc = d.accounts.find((a) => a.id === v.accountId)!
        const rate = num(v.fxRate) || suggestedRate(d.fxRates, v.date) || 0
        const inAcc = convert(amt, v.currency, acc.currency, rate)
        const party = (v.kind === 'Venta' ? d.clients : d.suppliers).find((p) => p.id === v.partyId)
        const type = v.kind === 'Venta' ? 'ingreso' : 'egreso'
        d.movements.push({
          id: uid('m-'), number: nextNo(d.movements, 'M-', 5), type, date: v.date, amount: acc.currency === 'USD' ? Math.round(inAcc * 100) / 100 : Math.round(inAcc), currency: acc.currency, fxRate: rate || undefined,
          categoryId: ensureCategory(d, /hacienda/i, v.kind === 'Venta' ? 'Venta de hacienda' : 'Compra de hacienda', type), activity: 'Ganadería', accountId: acc.id, method: v.method,
          description: `${v.kind === 'Venta' ? 'Cobro venta' : 'Pago compra'} de hacienda ${m.number}${party ? ` — ${party.name}` : ''}`, receipt: '', notes: '', link: { kind: 'herd', id: m.id }, partyId: v.partyId || undefined, createdAt: new Date().toISOString(),
        })
      }
      if (!ex && trade && v.useCredits && v.partyId) {
        applyCredits(d, m.id)
      }
    })
    const what = v.kind === 'Cambio de categoría' ? `${headsLabel(heads, v.category)} pasaron a ${v.toCategory.toLowerCase()}` : v.kind === 'Traslado' ? `${headsLabel(heads, v.category)} a ${fieldName(v.toFieldId)}` : `${headsLabel(heads, v.category)} · ${fieldName(v.fieldId)}`
    const masc = v.kind === 'Nacimiento' || v.kind === 'Traslado' || v.kind === 'Cambio de categoría'
    toast({ tone: 'success', title: `${v.kind} ${nro} ${ex ? 'actualizad' : 'registrad'}${masc ? 'o' : 'a'}`, description: what })
    onClose()
  }
  const del = async () => {
    if (!ex) return
    const partyName = (ex.kind === 'Venta' ? db.clients : db.suppliers).find((p) => p.id === ex.partyId)?.name
    try { removeHerdMove(structuredClone(db), ex.id) } catch (e) { if (e instanceof HerdError) { setErr(e.message); return } throw e }
    if (!(await confirm({ title: `Eliminar ${ex.number}`, danger: true, confirmLabel: 'Eliminar', description: <>Se recalculan las existencias del rodeo.{trade && settled > 0 && <> Los {v.kind === 'Venta' ? 'cobros' : 'pagos'} registrados quedan {partyName ? <>a cuenta de {partyName}, para imputarlos a otra operación</> : 'como movimientos sueltos'}.</>}</> }))) return
    undoTransact((d) => removeHerdMove(d, ex.id), `${ex.number} eliminado`)
    onClose()
  }

  const after = out ? have - heads : v.kind === 'Cambio de categoría' ? have : have + heads
  return (
    <Modal open onClose={onClose} size="lg" icon={<Beef className="size-4.5" />} title={ex ? `${ex.kind} ${ex.number}` : 'Movimiento de hacienda'}
      description="Las existencias del rodeo se calculan con estos movimientos, por campo y categoría."
      footer={<>
        {ex && <Button variant="ghost" className="mr-auto" icon={<Trash2 className="size-4 text-negative" />} onClick={del}>Eliminar</Button>}
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" onClick={save}>{ex ? 'Guardar cambios' : 'Registrar'}</Button>
      </>}>
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_230px] gap-6">
        <div className="min-w-0 flex flex-col gap-4">
          {!ex && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5" role="radiogroup" aria-label="Tipo de movimiento">
              {HERD_KINDS.map((k) => (
                <button key={k.value} type="button" role="radio" aria-checked={v.kind === k.value} onClick={() => setKind(k.value)} title={k.hint}
                  className={cn('h-10 px-2 rounded-full border text-[12.5px] whitespace-nowrap font-medium transition-colors cursor-pointer px-1 truncate', v.kind === k.value ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-line bg-surface text-muted hover:text-ink')}>{k.value === 'Cambio de categoría' ? 'Recategorizar' : k.value === 'Existencia inicial' ? 'Inicial' : k.label}</button>
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Fecha" required><Input type="date" value={v.date} max={today} onChange={(e) => f.set('date', e.target.value)} /></Field>
            <Field label={v.kind === 'Traslado' ? 'Sale de' : 'Campo'}>
              <Select value={v.fieldId} onChange={(e) => f.set('fieldId', e.target.value)}>
                {db.fields.map((x) => <option key={x.id} value={x.id}>{x.name} — {fieldHeads(x.id)} cab.</option>)}
              </Select>
            </Field>
            <Field label="Categoría" hint={<span>Hay <b className="text-ink">{Math.max(0, have).toLocaleString('es-AR')}</b> al {date(v.date)}</span>}>
              <Select value={v.category} onChange={(e) => f.set('category', e.target.value)}>
                {CATTLE_CATEGORIES.filter((c) => v.kind !== 'Nacimiento' || c.value === 'Terneros' || c.value === 'Terneras').map((c) => <option key={c.value} value={c.value}>{c.value}</option>)}
              </Select>
            </Field>
            <Field label="Cabezas" required><NumberInput value={v.heads} onChange={(x) => f.set('heads', x)} suffix="cab." /></Field>
            {v.kind === 'Traslado' && (
              <Field label="Va a" required>
                <Select value={v.toFieldId} onChange={(e) => f.set('toFieldId', e.target.value)} placeholder="Elegí el campo">
                  {db.fields.filter((x) => x.id !== v.fieldId).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </Select>
              </Field>
            )}
            {v.kind === 'Cambio de categoría' && (
              <Field label="Pasan a" required>
                <Select value={v.toCategory} onChange={(e) => f.set('toCategory', e.target.value)} placeholder="Elegí la categoría">
                  {CATTLE_CATEGORIES.filter((c) => c.value !== v.category).map((c) => <option key={c.value} value={c.value}>{c.value} · {c.hint.toLowerCase()}</option>)}
                </Select>
              </Field>
            )}
            {v.kind === 'Muerte' && (
              <Field label="Causa"><Select value={v.cause} onChange={(e) => f.set('cause', e.target.value)}>{DEATH_CAUSES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
            )}
            {trade && (
              <>
                <Field label={v.kind === 'Venta' ? 'Comprador' : 'Vendedor'}>
                  <Select value={v.partyId} onChange={(e) => f.set('partyId', e.target.value)}>
                    <option value="">Sin {v.kind === 'Venta' ? 'cliente' : 'proveedor'} cargado</option>
                    {sortedParties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </Select>
                </Field>
                {v.kind === 'Venta' ? (
                  <Field label="Canal"><Select value={v.channel} onChange={(e) => f.set('channel', e.target.value)}><option value="">—</option>{HERD_CHANNELS.map((c) => <option key={c}>{c}</option>)}</Select></Field>
                ) : <span className="hidden sm:block" />}
                <Field label="Peso promedio" hint={kgT ? `Total ${kgT.toLocaleString('es-AR')} kg` : 'Peso vivo por cabeza'}><NumberInput value={v.avgKg} onChange={(x) => f.set('avgKg', x)} suffix="kg/cab." /></Field>
                <Field label="Precio por kg"><NumberInput value={v.pricePerKg} onChange={(x) => f.set('pricePerKg', x)} prefix={v.currency === 'USD' ? 'US$' : '$'} /></Field>
                <CurrencyFields currency={v.currency} onCurrency={(c) => f.set('currency', c)} fxRate={v.fxRate} onFxRate={(x) => f.set('fxRate', x)} rates={db.fxRates} date={v.date} />
                <Field label="Comisión" hint={v.kind === 'Venta' ? 'Del consignatario o rematador.' : 'Si se compró en remate.'}><NumberInput value={v.commissionPct} onChange={(x) => f.set('commissionPct', x)} suffix="%" /></Field>
                <Field label={v.kind === 'Venta' ? 'Se cobra el' : 'Se paga el'}><Input type="date" value={v.dueDate} onChange={(e) => f.set('dueDate', e.target.value)} /></Field>
                {!ex && (
                  <>
                    <Field label={v.kind === 'Venta' ? 'Cobrado ahora' : 'Pagado ahora'} hint={total > 0 && total - (v.useCredits ? Math.min(creditValue, total) : 0) > 0.5 ? <button type="button" className="text-brand-700 hover:underline cursor-pointer" onClick={() => f.set('settleNow', Math.max(0, total - (v.useCredits ? Math.min(creditValue, total) : 0)))}>{creditValue > 0 && v.useCredits ? 'El resto' : 'Todo'} ({fm(Math.max(0, total - (v.useCredits ? Math.min(creditValue, total) : 0)))})</button> : undefined}>
                      <NumberInput value={v.settleNow} onChange={(x) => f.set('settleNow', x)} prefix={v.currency === 'USD' ? 'US$' : '$'} />
                    </Field>
                    {credits.length > 0 && (
                      <label className="sm:col-span-2 flex items-start gap-2.5 rounded-xl border border-brand-200 bg-brand-50 px-3 py-2.5 text-[12.5px] text-brand-800 cursor-pointer">
                        <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={v.useCredits} onChange={(e) => f.set('useCredits', e.target.checked)} />
                        <span>Imputar lo que {v.kind === 'Venta' ? 'el cliente' : 'el proveedor'} dejó a cuenta: <b className="tabular">{fm(creditValue)}</b>.{creditValue > creditApplied + 0.5 && total > 0 ? ` Se usan ${fm(creditApplied)}; el resto sigue a cuenta.` : ''}</span>
                      </label>
                    )}
                    {num(v.settleNow) > 0 && (
                      <Field label="Cuenta y medio">
                        <div className="grid grid-cols-2 gap-1.5">
                          <Select value={v.accountId} onChange={(e) => f.set('accountId', e.target.value)} aria-label="Cuenta">{db.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>
                          <Select value={v.method} onChange={(e) => f.set('method', e.target.value as PaymentMethod)} aria-label="Medio">{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</Select>
                        </div>
                      </Field>
                    )}
                  </>
                )}
              </>
            )}
            {(trade || v.kind === 'Traslado') && <Field label="DT-e" hint="Documento de tránsito (SENASA), cargado a mano."><Input value={v.dte} onChange={(e) => f.set('dte', e.target.value)} placeholder="N° de DT-e" /></Field>}
            <Field label="Observaciones" className="sm:col-span-2"><Textarea rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} placeholder={v.kind === 'Muerte' ? 'Qué pasó, dónde se encontró…' : 'Caravanas, estado, tropa…'} /></Field>
          </div>
          <FormError>{err}</FormError>
          {ex && <MediaGallery kind="herd" refId={ex.id} title="Archivos" hint="DT-e, boleta del remate o liquidación, fotos." accept="image/*,application/pdf" emptyText="Sin archivos." />}
        </div>
        <div className="lg:sticky lg:top-0 self-start flex flex-col gap-3">
          <SummaryBox rows={[
            { label: `${v.category} en ${fieldName(v.fieldId)}`, value: Math.max(0, have).toLocaleString('es-AR') },
            { label: 'Después', value: heads ? after.toLocaleString('es-AR') : '—', strong: true, tone: heads && after < 0 ? 'negative' as const : undefined },
            ...(v.kind === 'Traslado' && v.toFieldId ? [{ label: `Llegan a ${fieldName(v.toFieldId)}`, value: `+${heads || 0}` }] : []),
            ...(v.kind === 'Cambio de categoría' && v.toCategory ? [{ label: `Pasan a ${v.toCategory.toLowerCase()}`, value: `${heads || 0}` }] : []),
          ]} />
          {trade && (
            <SummaryBox rows={[
              { label: 'Kilos', value: kgT ? `${kgT.toLocaleString('es-AR')} kg` : '—' },
              { label: 'Bruto', value: gross ? fm(gross) : '—' },
              ...(comm ? [{ label: `Comisión ${num(v.commissionPct)} %`, value: `${v.kind === 'Venta' ? '−' : '+'} ${fm(comm)}`, tone: 'muted' as const }] : []),
              { label: v.kind === 'Venta' ? 'Neto a cobrar' : 'Total a pagar', value: total ? fm(total) : '—', strong: true },
              ...(settled ? [{ label: v.kind === 'Venta' ? 'Cobrado' : 'Pagado', value: fm(settled), tone: 'positive' as const }, { label: 'Saldo', value: fm(Math.max(0, total - settled)), tone: total - settled > 0.5 ? 'warning' as const : undefined }] : []),
            ]} />
          )}
        </div>
      </div>
    </Modal>
  )
}
