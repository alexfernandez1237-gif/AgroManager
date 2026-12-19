import { useMemo, useState } from 'react'
import { ExportButtons } from '@/components/ExportButtons'
import { loadTraceDoc } from '@/lib/exports'
import { AlertTriangle, ArrowRight, Check, FileText, Paperclip, Pencil, RotateCcw, Store, Trash2, Truck, Wallet, Warehouse } from 'lucide-react'
import { useStore } from '@/data/store'
import { productLabel } from '@/data/selectors'
import { FREIGHT_PAYERS, LOAD_DOCS, type Currency, type FreightPayer, type Load, type LoadDocKey, type Sale, type UnitKey } from '@/data/types'
import { useUI } from '@/components/layout/ui-state'
import { Badge, Button, Card, Checkbox, Drawer, Field, IconBox, Input, Modal, NumberInput, Select, Textarea, useConfirm, useToast } from '@/components/ui'
import { Lightbox, MediaGallery, UploadButton } from '@/components/media'
import { Header, Sheet, Sign } from '@/components/docs/BusinessDocs'
import { useMedia, deleteMedia } from '@/lib/media'
import { useForm, num } from '@/lib/useForm'
import { cancelLoad, deliverLoad, dispatchLoad, docLabel, freightDue, freightPaid, isExportLoad, LoadError, missingDocs, payerLabel, removeLoad, requiredDocs, salesForLoad, saveLoad, suggestRemito, undoLoadStatus, type LoadInput } from '@/lib/logistics'
import { lineLabel, traceSale } from '@/lib/packing'
import { formatMoney, suggestedRate } from '@/lib/currency'
import { date, kg, number as fmtNum } from '@/lib/format'
import { cn } from '@/lib/utils'
import { CurrencyFields, QtyField, unitWeight } from './trade-inputs'
import { QuickPayment } from './QuickPayment'
import { FormError, SectionTitle, Steps, SummaryBox } from './shared'
import { useUndoableTransact } from '@/lib/useUndo'

export const LOAD_TONE: Record<Load['status'], 'neutral' | 'info' | 'positive' | 'negative'> = { Programada: 'neutral', Despachada: 'info', Entregada: 'positive', Anulada: 'negative' }
const bags = (s: Sale) => (s.unit !== 'kg' ? s.kg / (s.unitKg || 1) : 0)

/** Carga o viaje: ruta y mercadería, camión y flete, papeles. */
/** Por encima de esto (carga neta) probablemente sean dos camiones o un error de carga. */
const MAX_TRUCK_KG = 32_000

export function LoadForm({ id, saleIds: preset, onClose, onSaved }: { id?: string; saleIds?: string[]; onClose: () => void; onSaved?: (id: string) => void }) {
  const { db, today, transact } = useStore()
  const toast = useToast()
  const confirm = useConfirm()
  const cfg = db.settings.units
  const ex = id ? db.loads.find((l) => l.id === id) : undefined
  const first = preset?.length ? db.sales.find((s) => s.id === preset[0]) : undefined
  const firstClient = first ? db.clients.find((c) => c.id === first.clientId) : undefined
  const carriers = db.suppliers.filter((s) => s.type === 'Fletes')
  const startLoc = ex ? ex.originLocationId ?? '' : first?.locationId ?? db.locations.find((l) => l.kind === 'Galpón')?.id ?? ''
  const f = useForm({
    date: ex?.date ?? today,
    originLocationId: startLoc,
    origin: ex?.origin ?? db.locations.find((l) => l.id === startLoc)?.name ?? '',
    destination: ex?.destination ?? first?.destination ?? firstClient?.city ?? '',
    qty: (ex && !ex.saleIds.length ? (ex.unit && ex.units ? ex.units : ex.kg) : '') as number | '',
    unit: (ex?.unit ?? 'kg') as UnitKey,
    carrierId: ex ? ex.carrierId ?? '' : carriers[0]?.id ?? '',
    carrier: ex?.carrier ?? '',
    driver: ex?.driver ?? '',
    driverDni: ex?.driverDni ?? '',
    truck: ex?.truck ?? '',
    trailer: ex?.trailer ?? '',
    freight: (ex?.freight.amount ?? '') as number | '',
    currency: (ex?.freight.currency ?? 'ARS') as Currency,
    fxRate: (ex?.freight.fxRate ?? suggestedRate(db.fxRates, today) ?? '') as number | '',
    payer: (ex?.freight.payer ?? 'Nosotros') as FreightPayer,
    inSale: ex?.freight.inSale ?? null as boolean | null,
    export: ex?.export ?? false,
    notes: ex?.notes ?? '',
  })
  const v = f.values
  const [saleIds, setSaleIds] = useState<string[]>(ex?.saleIds ?? preset ?? [])
  const [docs, setDocs] = useState<Record<LoadDocKey, { number: string; date: string }>>(() => {
    const o = {} as Record<LoadDocKey, { number: string; date: string }>
    for (const d of LOAD_DOCS) o[d.key] = { number: ex?.docs[d.key]?.number ?? '', date: ex?.docs[d.key]?.date ?? '' }
    return o
  })
  const [step, setStep] = useState(0)
  const [err, setErr] = useState('')

  const avail = useMemo(() => salesForLoad(db, today, { locationId: v.originLocationId || undefined, excludeLoadId: ex?.id, includeIds: saleIds }), [db, today, v.originLocationId, ex?.id, saleIds])
  const chosen = saleIds.map((sid) => db.sales.find((s) => s.id === sid)).filter((s): s is Sale => !!s)
  const kgV = chosen.length ? chosen.reduce((t, s) => t + s.kg, 0) : num(v.qty) * unitWeight(v.unit, cfg)
  const units = chosen.length ? Math.round(chosen.reduce((t, s) => t + bags(s), 0)) : v.unit !== 'kg' ? num(v.qty) : 0
  const unitOut: UnitKey | undefined = chosen.length ? chosen.find((s) => s.unit !== 'kg')?.unit : v.unit !== 'kg' ? v.unit : undefined
  const expenses = chosen.reduce((t, s) => t + s.expenses, 0)
  const inSale = v.payer === 'Nosotros' && (v.inSale ?? expenses > 0)
  const exportSales = chosen.some((s) => s.saleType === 'Exportación')
  const probe = { saleIds, export: v.export, docs: Object.fromEntries(Object.entries(docs).map(([k, x]) => [k, { number: x.number }])) }
  const req = requiredDocs(db, probe)
  const miss = missingDocs(db, probe)
  const client = (s: Sale) => db.clients.find((c) => c.id === s.clientId)?.name ?? ''

  const toggleSale = (s: Sale) => {
    const on = saleIds.includes(s.id)
    const next = on ? saleIds.filter((x) => x !== s.id) : [...saleIds, s.id]
    setSaleIds(next)
    // Destino propuesto por la primera venta (si no se escribió otro).
    if (!on && (!v.destination.trim() || next.length === 1)) f.set('destination', s.destination ?? db.clients.find((c) => c.id === s.clientId)?.city ?? v.destination)
    if (!on && s.saleType === 'Exportación' && v.currency === 'ARS' && v.freight === '') f.set('currency', 'USD')
  }
  // Propone el último chofer y camión que vino de ese transportista (si todavía no se cargó ninguno).
  const proposeCrew = (cid: string) => {
    const last = [...db.loads].filter((l) => (cid ? l.carrierId === cid : false) && l.driver).sort((a, b) => b.date.localeCompare(a.date))[0]
    if (last && !v.driver && !v.truck) { f.set('driver', last.driver); f.set('driverDni', last.driverDni ?? ''); f.set('truck', last.truck); f.set('trailer', last.trailer ?? '') }
  }
  const pickCarrier = (cid: string) => { f.set('carrierId', cid); proposeCrew(cid) }
  const pickLoc = (lid: string) => {
    f.set('originLocationId', lid)
    if (lid) f.set('origin', db.locations.find((l) => l.id === lid)?.name ?? '')
    setSaleIds((ids) => ids.filter((sid) => !lid || db.sales.find((s) => s.id === sid)?.locationId === lid))
  }
  const goto = (i: number) => {
    if (i === 1 && !ex) proposeCrew(v.carrierId)
    if (i === 2 && !docs.remito.number && saleIds.length) setDocs((d) => ({ ...d, remito: { ...d.remito, number: suggestRemito(db, saleIds) } }))
    setStep(i)
  }
  const input = (): LoadInput => ({
    id: ex?.id, date: v.date, carrierId: v.carrierId || undefined, carrier: v.carrierId ? undefined : v.carrier, driver: v.driver, driverDni: v.driverDni, truck: v.truck, trailer: v.trailer,
    originLocationId: v.originLocationId || undefined, origin: v.origin, destination: v.destination, saleIds, kg: kgV, units: units || undefined, unit: unitOut,
    freight: { amount: num(v.freight), currency: v.currency, fxRate: v.currency === 'USD' ? num(v.fxRate) || undefined : undefined, payer: v.payer, inSale },
    docs: Object.fromEntries(Object.entries(docs).map(([k, x]) => [k, { number: x.number, date: x.date || undefined }])), export: !exportSales && v.export, notes: v.notes,
  })
  const save = async () => {
    setErr('')
    const x = input()
    try { saveLoad(structuredClone(db), x) } catch (e) {
      if (!(e instanceof LoadError)) throw e
      // Lleva al paso donde está el dato a corregir.
      setStep(/patente|DNI|chofer|transportista/i.test(e.message) ? 1 : /flete/i.test(e.message) ? step : 0)
      setErr(e.message)
      return
    }
    if (kgV > MAX_TRUCK_KG && !(await confirm({
      title: `${kg(kgV)} es mucho para un camión`,
      description: `Un semirremolque o camión con acoplado lleva hasta unos ${kg(30_000)}. Si es así, conviene dividir las ventas en dos cargas. ¿Guardar igual?`,
      confirmLabel: 'Guardar igual',
    }))) return
    let saved = ''
    let nro = ''
    transact((d) => { const l = saveLoad(d, x); saved = l.id; nro = l.number })
    toast({ tone: miss.length ? 'warning' : 'success', title: ex ? `Carga ${nro} actualizada` : `Carga ${nro} programada`, description: miss.length ? `Antes de despachar falta: ${miss.map(docLabel).join(', ')}.` : `${kg(kgV)} a ${v.destination} · papeles completos` })
    onSaved?.(saved)
    onClose()
  }

  return (
    <Modal open onClose={onClose} size="lg" icon={<Truck className="size-4.5" />} title={ex ? `Editar carga ${ex.number}` : 'Nueva carga'}
      description="Camión, chofer, ruta, mercadería, flete y papeles. Antes de despachar se avisa lo que falta."
      footer={<>
        {step > 0 ? <Button onClick={() => setStep(step - 1)}>Atrás</Button> : <Button onClick={onClose}>Cancelar</Button>}
        {step < 2 ? <Button variant="primary" onClick={() => goto(step + 1)}>Siguiente</Button> : <Button variant="primary" onClick={save}>{ex ? 'Guardar cambios' : 'Guardar carga'}</Button>}
      </>}>
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_230px] gap-6">
        <div className="min-w-0">
          <Steps steps={['Viaje', 'Camión', 'Papeles']} current={step} onJump={goto} />
          {err && <FormError className="mb-4">{err}</FormError>}
          {step === 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 animate-fade-in">
              <Field label="Fecha de carga" required><Input type="date" value={v.date} onChange={(e) => f.set('date', e.target.value)} /></Field>
              <Field label="Sale de">
                <Select value={v.originLocationId} onChange={(e) => pickLoc(e.target.value)}>
                  {db.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                  <option value="">Otro lugar (escribir)</option>
                </Select>
              </Field>
              {!v.originLocationId && <Field label="Origen" required className="sm:col-span-2"><Input value={v.origin} onChange={(e) => f.set('origin', e.target.value)} placeholder="Chacra, galpón o localidad" /></Field>}
              <Field label="Destino" required className="sm:col-span-2"><Input value={v.destination} onChange={(e) => f.set('destination', e.target.value)} placeholder="Mercado, ciudad o país" /></Field>
              <div className="sm:col-span-2 rounded-xl border border-line overflow-hidden">
                <div className="px-3.5 pt-3 pb-1.5 text-[13px] font-medium text-ink">Ventas que viajan <span className="text-muted font-normal">· {avail.length ? 'pendientes de entrega primero' : 'no hay ventas para cargar desde acá'}</span></div>
                {avail.length > 0 && (
                  <ul className="max-h-56 overflow-y-auto">
                    {avail.map((s) => (
                      <li key={s.id}>
                        <label className="flex items-center gap-3 px-3.5 py-2 cursor-pointer hover:bg-subtle">
                          <input type="checkbox" checked={saleIds.includes(s.id)} onChange={() => toggleSale(s)} className="size-4 shrink-0 accent-[var(--color-brand-600)]" />
                          <span className="flex-1 min-w-0 text-[12.5px]"><span className="text-ink font-medium">{s.number} · {client(s)}</span>{s.saleType === 'Exportación' && <Badge tone="info" className="ml-1.5">Exportación</Badge>}<span className="block text-[11.5px] text-muted">{date(s.date)} · {productLabel(db.products.find((p) => p.id === s.productId))} · {s.status === 'Pendiente de entrega' ? 'pendiente de entrega' : s.status.toLowerCase()}</span></span>
                          <span className="text-[12.5px] tabular text-ink">{kg(s.kg)}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {!chosen.length && <QtyField label="Carga sin venta (traslado o compra)" qty={v.qty} unit={v.unit} cfg={cfg} onQty={(x) => f.set('qty', x)} onUnit={(u) => f.set('unit', u)} />}
            </div>
          )}
          {step === 1 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 animate-fade-in">
              <SectionTitle>Camión</SectionTitle>
              <Field label="Transportista">
                <Select value={v.carrierId} onChange={(e) => pickCarrier(e.target.value)}>
                  {carriers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  <option value="">Otro (escribir)</option>
                </Select>
              </Field>
              {!v.carrierId ? <Field label="Nombre del transportista"><Input value={v.carrier} onChange={(e) => f.set('carrier', e.target.value)} placeholder="Ej.: Retira el cliente" /></Field> : <span className="hidden sm:block" />}
              <Field label="Chofer" hint="Obligatorio para despachar."><Input value={v.driver} onChange={(e) => f.set('driver', e.target.value)} placeholder="Nombre y apellido" /></Field>
              <Field label="DNI del chofer"><Input value={v.driverDni} onChange={(e) => f.set('driverDni', e.target.value)} inputMode="numeric" placeholder="23.456.789" /></Field>
              <Field label="Patente del camión" hint="AB 123 CD o ABC 123"><Input value={v.truck} onChange={(e) => f.set('truck', e.target.value.toUpperCase())} placeholder="AB 123 CD" /></Field>
              <Field label="Patente del acoplado o semi"><Input value={v.trailer} onChange={(e) => f.set('trailer', e.target.value.toUpperCase())} placeholder="Opcional" /></Field>
              <SectionTitle>Flete</SectionTitle>
              <Field label="Quién lo paga" className="sm:col-span-2">
                <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Quién paga el flete">
                  {FREIGHT_PAYERS.map((p) => (
                    <button key={p.value} type="button" role="radio" aria-checked={v.payer === p.value} onClick={() => f.set('payer', p.value)}
                      className={cn('h-10 px-2 rounded-full border text-[12.5px] whitespace-nowrap sm:text-[13px] font-medium transition-colors cursor-pointer px-1', v.payer === p.value ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-line bg-surface text-muted hover:text-ink')}>{p.value}</button>
                  ))}
                </div>
              </Field>
              <Field label="Importe del flete"><NumberInput value={v.freight} onChange={(x) => f.set('freight', x)} prefix={v.currency === 'USD' ? 'US$' : '$'} /></Field>
              <CurrencyFields currency={v.currency} onCurrency={(c) => f.set('currency', c)} fxRate={v.fxRate} onFxRate={(x) => f.set('fxRate', x)} rates={db.fxRates} date={v.date} />
              {v.payer === 'Nosotros' && expenses > 0 && (
                <div className="sm:col-span-2"><Checkbox checked={inSale} onChange={(x) => f.set('inSale', x)} label="Ya está cargado en los gastos de la venta" description={`Las ventas tienen ${formatMoney(expenses, 'ARS')} de gastos asociados: así no se cuenta dos veces.`} /></div>
              )}
            </div>
          )}
          {step === 2 && (
            <div className="flex flex-col gap-4 animate-fade-in">
              <SectionTitle>Papeles de la carga</SectionTitle>
              {!exportSales && <Checkbox checked={v.export} onChange={(x) => f.set('export', x)} label="Es de exportación" description="Pide certificado de origen y fitosanitario." />}
              {LOAD_DOCS.filter((d) => req.includes(d.key)).map((d) => (
                <div key={d.key} className="grid grid-cols-[1fr_140px] gap-3 items-end">
                  <Field label={d.label} hint={docs[d.key].number.trim() ? <span className="text-positive">Cargado · {d.hint}</span> : <span className="text-warning">Falta · {d.hint}</span>}>
                    <Input value={docs[d.key].number} onChange={(e) => setDocs((x) => ({ ...x, [d.key]: { ...x[d.key], number: e.target.value } }))} placeholder="Número" aria-label={`Número de ${d.label}`} />
                  </Field>
                  <Field label="Fecha"><Input type="date" value={docs[d.key].date} onChange={(e) => setDocs((x) => ({ ...x, [d.key]: { ...x[d.key], date: e.target.value } }))} aria-label={`Fecha de ${d.label}`} /></Field>
                </div>
              ))}
              <p className="text-[12px] text-muted">Los archivos (PDF o foto de cada papel) se adjuntan en el detalle de la carga. No hay conexión con SENASA: el número se carga a mano.</p>
              <Field label="Observaciones"><Textarea rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} placeholder="Precinto, horario de descarga, cruce de frontera…" /></Field>
            </div>
          )}
        </div>
        <div className="lg:sticky lg:top-0 self-start flex flex-col gap-3">
          <SummaryBox rows={[
            { label: 'Mercadería', value: kgV ? kg(kgV) : '—' },
            ...(units ? [{ label: 'Bultos', value: fmtNum(units) }] : []),
            { label: 'Ventas', value: chosen.length ? String(chosen.length) : 'Sin venta' },
            { label: 'Flete', value: num(v.freight) ? formatMoney(num(v.freight), v.currency) : '—', tone: 'muted' as const },
            { label: 'Papeles', value: miss.length ? `Faltan ${miss.length}` : 'Completos', strong: true, tone: miss.length ? 'warning' as const : undefined },
          ]} />
        </div>
      </div>
    </Modal>
  )
}

/** Un papel de la carga: número, fecha y adjuntos. */
function DocRow({ load, k, required }: { load: Load; k: LoadDocKey; required: boolean }) {
  const files = useMedia('load', `${load.id}:${k}`)
  const [open, setOpen] = useState<number | null>(null)
  const d = load.docs[k]
  const meta = LOAD_DOCS.find((x) => x.key === k)!
  return (
    <li className="px-5 py-3 flex items-center gap-3">
      <span className={cn('size-7 rounded-full grid place-items-center shrink-0', d?.number ? 'bg-positive-soft text-positive' : required ? 'bg-warning-soft text-warning' : 'bg-ink/[0.05] text-faint')}>{d?.number ? <Check className="size-4" /> : <AlertTriangle className="size-3.5" />}</span>
      <div className="flex-1 min-w-0">
        <div className="text-[13px] font-medium text-ink">{meta.label}</div>
        <div className="text-[12px] text-muted truncate">{d?.number ? `N° ${d.number}${d.date ? ` · ${date(d.date)}` : ''}` : required ? 'Falta cargar el número' : meta.hint}</div>
      </div>
      {files.length > 0 && <button type="button" className="text-[12px] text-brand-700 hover:underline cursor-pointer inline-flex items-center gap-1" onClick={() => setOpen(0)}><Paperclip className="size-3.5" />{files.length}</button>}
      <UploadButton kind="load" refId={`${load.id}:${k}`} accept="image/*,application/pdf" label={files.length ? 'Otro' : 'Adjuntar'} multiple />
      {open !== null && <Lightbox items={files} index={open} onClose={() => setOpen(null)} onDelete={async (m) => { await deleteMedia(m.id); setOpen(null) }} />}
    </li>
  )
}

/** Detalle de una carga: estado, camión, ruta, ventas, papeles y flete. */
export function LoadDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { db, idx, today, transact } = useStore()
  const { open } = useUI()
  const confirm = useConfirm()
  const toast = useToast()
  const undoTransact = useUndoableTransact()
  const [edit, setEdit] = useState(false)
  const [pay, setPay] = useState(false)
  const l = db.loads.find((x) => x.id === id)
  if (!l) return null
  const sales = l.saleIds.map((sid) => db.sales.find((s) => s.id === sid)).filter((s): s is Sale => !!s)
  const req = requiredDocs(db, l)
  const miss = missingDocs(db, l)
  const carrier = l.carrierId ? idx.byId.supplier.get(l.carrierId)?.name : l.carrier
  const paid = freightPaid(db, l)
  const due = freightDue(db, l)
  const fm = (n: number) => formatMoney(n, l.freight.currency)
  const steps = [
    { label: 'Programada', sub: date(l.date), done: true },
    { label: 'Despachada', sub: l.dispatchedAt ? date(l.dispatchedAt) : l.status === 'Anulada' ? '—' : 'Pendiente', done: !!l.dispatchedAt && l.status !== 'Anulada' },
    { label: 'Entregada', sub: l.deliveredAt ? date(l.deliveredAt) : '—', done: !!l.deliveredAt && l.status !== 'Anulada' },
  ]
  const dispatch = async () => {
    const when = today < l.date ? l.date : today
    try { dispatchLoad(structuredClone(db), l.id, when) } catch (e) {
      if (!(e instanceof LoadError)) throw e
      if (!e.missing) { toast({ tone: 'error', title: e.message }); return }
      const ok = await confirm({ title: `Faltan papeles en la carga ${l.number}`, danger: true, confirmLabel: 'Despachar igual',
        description: <>Falta{e.missing.length > 1 ? 'n' : ''} <b>{e.missing.map(docLabel).join(', ')}</b>. Sin estos papeles la carga puede quedar retenida en un control. ¿La despachás igual?</> })
      if (!ok) return
      transact((d) => { dispatchLoad(d, l.id, when, true) })
      toast({ tone: 'warning', title: `Carga ${l.number} despachada con papeles faltantes`, description: 'Queda el aviso hasta que los cargues.' })
      return
    }
    transact((d) => { dispatchLoad(d, l.id, when) })
    toast({ tone: 'success', title: `Carga ${l.number} despachada` })
  }
  const deliver = () => {
    const when = today < (l.dispatchedAt ?? l.date) ? l.dispatchedAt ?? l.date : today
    try { deliverLoad(structuredClone(db), l.id, when) } catch (e) { if (e instanceof LoadError) { toast({ tone: 'error', title: e.message }); return } throw e }
    transact((d) => { deliverLoad(d, l.id, when) })
    toast({ tone: 'success', title: `Carga ${l.number} entregada`, description: sales.some((s) => s.status === 'Pendiente de entrega') ? 'Las ventas pasaron a entregadas.' : undefined })
  }
  const del = async () => {
    const ok = await confirm({ title: `Eliminar la carga ${l.number}`, danger: true, confirmLabel: 'Eliminar', description: `Las ventas no se modifican. Los pagos del flete quedan ${l.carrierId ? 'como anticipo al transportista, para imputarlos a otro flete o compra' : 'como egresos sueltos'}.` })
    if (!ok) return
    undoTransact((d) => removeLoad(d, l.id), `Carga ${l.number} eliminada`)
    onClose()
  }
  return (
    <Drawer open onClose={onClose} title={<span className="flex items-center gap-2 flex-wrap">Carga {l.number} <Badge tone={LOAD_TONE[l.status]}>{l.status}</Badge>{isExportLoad(db, l) && <Badge tone="info">Exportación</Badge>}</span>}
      subtitle={`${date(l.date)} · ${l.origin} → ${l.destination}`}
      actions={<>
        <Button size="sm" icon={<FileText className="size-3.5" />} onClick={() => open({ kind: 'doc', doc: 'carga', id: l.id })}>Hoja de ruta</Button>
        <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => setEdit(true)}>Editar</Button>
        <Button size="icon-sm" variant="ghost" aria-label="Eliminar" onClick={del}><Trash2 className="size-4 text-negative" /></Button>
      </>}>
      {miss.length > 0 && l.status !== 'Anulada' && (
        <div className={cn('mb-4 rounded-xl px-4 py-3 text-[12.5px] flex items-start gap-2.5', l.status === 'Programada' ? 'bg-warning-soft text-warning' : 'bg-negative-soft text-negative')} role="alert">
          <AlertTriangle className="size-4 shrink-0 mt-0.5" />
          <span>{l.status === 'Programada' ? 'Antes de despachar falta' : 'La carga salió sin'} <b>{miss.map(docLabel).join(', ')}</b>. Cargá el número y adjuntá el archivo.</span>
        </div>
      )}
      <Card padded className="mb-4">
        <ol className="flex items-start">
          {steps.map((st, i) => (
            <li key={st.label} className="flex-1 flex flex-col items-center text-center relative">
              {i > 0 && <span className={cn('absolute top-3 right-1/2 w-full h-0.5 -z-0', st.done ? 'bg-brand-500' : 'bg-line')} />}
              <span className={cn('relative z-[1] size-6 rounded-full grid place-items-center text-[11px] font-semibold ring-4 ring-surface', st.done ? 'bg-brand-600 text-on-brand' : 'bg-ink/[0.06] text-faint')}>{st.done ? <Check className="size-3.5" /> : i + 1}</span>
              <span className={cn('text-[11.5px] min-[400px]:text-[12px] mt-1.5 px-0.5 leading-tight', st.done ? 'text-ink font-medium' : 'text-muted')}>{st.label}</span>
              <span className="text-[11px] text-faint">{st.sub}</span>
            </li>
          ))}
        </ol>
        <div className="mt-4 flex flex-wrap gap-2">
          {l.status === 'Programada' && <Button variant="primary" className="flex-1 justify-center" icon={<Truck className="size-4" />} onClick={dispatch}>Despachar</Button>}
          {l.status === 'Despachada' && <Button variant="primary" className="flex-1 justify-center" icon={<Check className="size-4" />} onClick={deliver}>Marcar entregada</Button>}
          {l.status !== 'Programada' && <Button icon={<RotateCcw className="size-3.5" />} onClick={() => { transact((d) => undoLoadStatus(d, l.id)); toast({ tone: 'success', title: 'Estado anterior restaurado' }) }}>{l.status === 'Anulada' ? 'Reactivar' : 'Volver atrás'}</Button>}
          {l.status === 'Programada' && <Button variant="ghost" onClick={async () => { if (await confirm({ title: `Anular la carga ${l.number}`, confirmLabel: 'Anular', danger: true, description: 'Queda registrada como anulada y las ventas se pueden cargar en otro camión.' })) { transact((d) => cancelLoad(d, l.id)); toast({ tone: 'success', title: `Carga ${l.number} anulada` }) } }}>Anular</Button>}
        </div>
      </Card>

      <Card padded className="mb-4">
        <div className="flex items-center gap-3">
          <div className="flex-1 min-w-0 text-center">
            <IconBox tone="brand" size="lg" className="mx-auto"><Warehouse /></IconBox>
            <div className="text-[12.5px] font-medium text-ink mt-2 leading-snug line-clamp-2 hyphens-auto">{l.origin}</div>
            <div className="text-[11.5px] text-muted">Origen</div>
          </div>
          <div className="flex-1 min-w-0 flex flex-col items-center">
            <div className="text-[15px] min-[400px]:text-[18px] leading-tight text-center text-balance font-semibold tabular text-ink">{kg(l.kg)}</div>
            <div className="w-full flex items-center gap-1 my-1"><span className="h-px flex-1 bg-line-strong" /><ArrowRight className="size-4 text-faint" /></div>
            <div className="text-[11.5px] text-muted truncate max-w-full">{l.units ? `${fmtNum(l.units)} bultos` : 'A granel'}</div>
          </div>
          <div className="flex-1 min-w-0 text-center">
            <IconBox tone="positive" size="lg" className="mx-auto"><Store /></IconBox>
            <div className="text-[12.5px] font-medium text-ink mt-2 leading-snug line-clamp-2 hyphens-auto">{l.destination}</div>
            <div className="text-[11.5px] text-muted">Destino</div>
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-[12.5px] border-t border-line pt-3">
          <div><dt className="text-muted">Transportista</dt><dd className="text-ink font-medium truncate">{carrier || '—'}</dd></div>
          <div><dt className="text-muted">Chofer</dt><dd className="text-ink font-medium truncate">{l.driver || <span className="text-warning">Falta</span>}{l.driverDni && <span className="text-muted font-normal"> · DNI {fmtNum(Number(l.driverDni))}</span>}</dd></div>
          <div><dt className="text-muted">Camión</dt><dd className="text-ink font-medium tabular">{l.truck || <span className="text-warning">Falta</span>}</dd></div>
          <div><dt className="text-muted">Acoplado</dt><dd className="text-ink font-medium tabular">{l.trailer || '—'}</dd></div>
        </dl>
      </Card>

      <Card className="mb-4 overflow-hidden">
        <div className="px-5 pt-4 pb-2"><h4 className="text-[13.5px] font-semibold text-ink">Papeles</h4><p className="text-[12px] text-muted">{miss.length ? `Faltan ${miss.length} de ${req.length}` : 'Completos'} · número y archivo de cada uno</p></div>
        <ul className="divide-y divide-line/70">
          {LOAD_DOCS.filter((d) => req.includes(d.key) || l.docs[d.key]).map((d) => <DocRow key={d.key} load={l} k={d.key} required={req.includes(d.key)} />)}
        </ul>
      </Card>

      <Card className="mb-4 overflow-hidden">
        <div className="px-5 pt-4 pb-2 flex flex-wrap items-center gap-2"><h4 className="flex-1 text-[13.5px] font-semibold text-ink">Mercadería</h4>{sales.length > 0 && <ExportButtons build={() => loadTraceDoc(db, l.id, today)} excel="Excel" pdf="Trazabilidad" />}</div>
        {sales.length === 0 ? <p className="px-5 pb-4 text-[12.5px] text-muted">Carga sin venta vinculada (traslado, compra o venta a confirmar).</p> : (
          <ul className="divide-y divide-line/70">
            {sales.map((s) => (
              <li key={s.id}>
                <button type="button" className="w-full text-left px-5 py-2.5 flex items-center gap-3 text-[13px] hover:bg-subtle cursor-pointer" onClick={() => open({ kind: 'view-sale', id: s.id })}>
                  <div className="flex-1 min-w-0"><div className="font-medium text-ink truncate">{idx.byId.client.get(s.clientId)?.name}</div><div className="text-[12px] text-muted">{s.number} · {productLabel(idx.byId.product.get(s.productId))} · {s.status.toLowerCase()}</div></div>
                  <div className="tabular text-ink">{kg(s.kg)}</div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card padded className="mb-4">
        <div className="flex items-start justify-between gap-3">
          <div><div className="text-[13.5px] font-semibold text-ink">Flete {l.freight.amount ? fm(l.freight.amount) : ''}</div><div className="text-[12px] text-muted">{payerLabel(l.freight.payer)}{l.freight.currency === 'USD' && l.freight.fxRate ? ` · a $\u00a0${fmtNum(l.freight.fxRate)}` : ''}</div></div>
          {l.freight.payer === 'Nosotros' && !l.freight.inSale && l.freight.amount > 0 && <Badge tone={due > 0.5 ? 'warning' : 'positive'}>{due > 0.5 ? `Debemos ${fm(due)}` : 'Pagado'}</Badge>}
        </div>
        {l.freight.inSale && <p className="text-[12px] text-muted mt-2">Está cargado en los gastos de la venta.</p>}
        {paid > 0 && <p className="text-[12px] text-muted mt-2">Pagado {fm(paid)}.</p>}
        {due > 0.5 && l.status !== 'Anulada' && <Button className="mt-3 w-full justify-center" icon={<Wallet className="size-4" />} onClick={() => setPay(true)}>Registrar pago del flete</Button>}
      </Card>
      {l.notes && <Card padded className="mb-4 text-[13px] text-ink-2">{l.notes}</Card>}
      <Card padded><MediaGallery kind="load" refId={l.id} title="Fotos de la carga" hint="Camión cargado, precinto, ticket de balanza." accept="image/*,application/pdf" emptyText="Sin fotos." /></Card>
      {edit && <LoadForm id={l.id} onClose={() => setEdit(false)} />}
      {pay && <QuickPayment title={`Pago del flete · carga ${l.number}`} type="egreso" currency={l.freight.currency} suggested={due} link={{ kind: 'load', id: l.id }} partyId={l.carrierId}
        description={`${carrier ?? 'Transportista'} · ${l.origin} → ${l.destination}`} category={{ match: /flete/i, name: 'Fletes y logística' }} onClose={() => setPay(false)} />}
    </Drawer>
  )
}

/** En el detalle de una venta: en qué camión va, o el botón para armar la carga. */
export function SaleLoadCard({ sale }: { sale: Sale }) {
  const { db } = useStore()
  const { open } = useUI()
  if (sale.status === 'Anulada') return null
  const l = db.loads.find((x) => x.status !== 'Anulada' && x.saleIds.includes(sale.id))
  if (!l) return <Button className="w-full justify-center mb-4" icon={<Truck className="size-4" />} onClick={() => open({ kind: 'load', saleIds: [sale.id] })}>Armar la carga (camión y papeles)</Button>
  const miss = missingDocs(db, l)
  return (
    <Card className="mb-4 overflow-hidden">
      <button type="button" className="w-full text-left px-5 py-3.5 flex items-center gap-3 hover:bg-subtle cursor-pointer" onClick={() => open({ kind: 'view-load', id: l.id })}>
        <IconBox tone={LOAD_TONE[l.status] === 'positive' ? 'positive' : 'info'}><Truck /></IconBox>
        <div className="flex-1 min-w-0">
          <div className="text-[13.5px] font-semibold text-ink">Carga {l.number} <Badge tone={LOAD_TONE[l.status]}>{l.status}</Badge></div>
          <div className="text-[12px] text-muted truncate">{[l.truck, l.driver, l.destination].filter(Boolean).join(' · ')}</div>
        </div>
        {miss.length ? <Badge tone="warning">Falta {miss.map(docLabel).join(', ')}</Badge> : <Badge tone="positive">Papeles OK</Badge>}
      </button>
    </Card>
  )
}

/** Hoja de ruta de la carga: transporte, papeles, mercadería y su trazabilidad. */
export function LoadDocument({ loadId }: { loadId: string }) {
  const { db, idx } = useStore()
  const l = db.loads.find((x) => x.id === loadId)
  if (!l) return null
  const carrier = l.carrierId ? idx.byId.supplier.get(l.carrierId) : undefined
  const sales = l.saleIds.map((sid) => db.sales.find((s) => s.id === sid)).filter((s): s is Sale => !!s)
  const trace = sales.flatMap((s) => traceSale(db, s).map((t) => ({ ...t, sale: s })))
  const req = requiredDocs(db, l)
  return (
    <Sheet>
      <Header title="HOJA DE RUTA" number={l.number} fecha={l.date} note={isExportLoad(db, l) ? 'Exportación' : undefined} />
      <div className="grid grid-cols-2 gap-x-6 gap-y-0.5 px-4 py-3 border-b border-[#d9d9d3]">
        <div><b>Transportista:</b> {carrier?.name ?? l.carrier ?? '—'}</div><div><b>CUIT:</b> {carrier?.cuit || '—'}</div>
        <div><b>Chofer:</b> {l.driver || '—'}</div><div><b>DNI:</b> {l.driverDni ? fmtNum(Number(l.driverDni)) : '—'}</div>
        <div><b>Camión:</b> {l.truck || '—'}</div><div><b>Acoplado:</b> {l.trailer || '—'}</div>
        <div><b>Origen:</b> {l.origin}</div><div><b>Destino:</b> {l.destination}</div>
        <div><b>Carga:</b> {kg(l.kg)}{l.units ? ` · ${fmtNum(l.units)} bultos` : ''}</div><div><b>Flete:</b> {l.freight.amount ? `${formatMoney(l.freight.amount, l.freight.currency)} · ${payerLabel(l.freight.payer).toLowerCase()}` : payerLabel(l.freight.payer)}</div>
      </div>
      <table className="w-full border-collapse">
        <thead><tr className="bg-[#efefea] text-[11px]"><th className="text-left px-4 py-1.5">Documento</th><th className="text-left px-2 py-1.5">Número</th><th className="text-left px-4 py-1.5">Fecha</th></tr></thead>
        <tbody>
          {LOAD_DOCS.filter((d) => req.includes(d.key) || l.docs[d.key]).map((d) => <tr key={d.key} className="border-b border-[#ececE6]"><td className="px-4 py-1">{d.label}</td><td className="px-2 py-1">{l.docs[d.key]?.number ?? 'FALTA'}</td><td className="px-4 py-1">{l.docs[d.key]?.date ? date(l.docs[d.key]!.date!) : '—'}</td></tr>)}
        </tbody>
      </table>
      <table className="w-full border-collapse border-t border-[#d9d9d3]">
        <thead><tr className="bg-[#efefea] text-[11px]"><th className="text-left px-4 py-1.5">Venta</th><th className="text-left px-2 py-1.5">Cliente</th><th className="text-left px-2 py-1.5">Producto</th><th className="text-right px-4 py-1.5">Kg</th></tr></thead>
        <tbody>
          {sales.map((s) => <tr key={s.id} className="border-b border-[#ececE6]"><td className="px-4 py-1">{s.number}</td><td className="px-2 py-1">{idx.byId.client.get(s.clientId)?.name}</td><td className="px-2 py-1">{productLabel(idx.byId.product.get(s.productId))}</td><td className="px-4 py-1 text-right tabular whitespace-nowrap">{kg(s.kg)}</td></tr>)}
          {!sales.length && <tr><td colSpan={4} className="px-4 py-2">Carga sin venta vinculada.</td></tr>}
        </tbody>
      </table>
      {trace.length > 0 && (
        <div className="px-4 py-3 border-t border-[#d9d9d3]">
          <div className="font-semibold mb-1">Trazabilidad (partidas de empaque)</div>
          {trace.map((t, i) => <div key={i} className="flex justify-between gap-3"><span>{t.sale.number} · Partida {t.run.number} · {lineLabel(t.line)} · {t.origin.producer}{t.origin.renspa ? ` · RENSPA ${t.origin.renspa}` : ''}</span><span className="tabular whitespace-nowrap">{kg(t.kg)}</span></div>)}
        </div>
      )}
      {l.notes && <div className="px-4 py-2 border-t border-[#d9d9d3]"><b>Observaciones:</b> {l.notes}</div>}
      <div className="grid grid-cols-3 border-t border-[#d9d9d3] pb-4">
        <Sign label="Despachó" /><Sign label="Chofer (firma y DNI)" /><Sign label="Recibió conforme" />
      </div>
    </Sheet>
  )
}
