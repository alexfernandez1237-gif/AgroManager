import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, FileText, Package, Pencil, Plus, Store, Tractor, Trash2, Truck, Warehouse, X } from 'lucide-react'
import { useStore } from '@/data/store'
import { productLabel, stockLevels } from '@/data/selectors'
import { CALIBERS, PACK_MARKETS, type DB, type PackMarket, type PackOrigin, type PackQuality, type Sale, type UnitKey } from '@/data/types'
import { useUI } from '@/components/layout/ui-state'
import { Badge, Button, Card, Drawer, Field, IconBox, Input, Modal, NumberInput, Ring, Select, Textarea, useConfirm, useToast } from '@/components/ui'
import { MediaGallery } from '@/components/media'
import { Header, Sheet, Sign } from '@/components/docs/BusinessDocs'
import { useForm, num, positive, required } from '@/lib/useForm'
import { lineLabel, lineSold, originInfo, PACK_UNITS, packedKg, PackError, packUnitLabel, packYield, removePackRun, runSales, savePackRun, shrinkKg, traceSale, type OriginInfo, type PackInput } from '@/lib/packing'
import { unitWeight } from './trade-inputs'
import { QtyField } from './trade-inputs'
import { date, kg, number as fmtNum } from '@/lib/format'
import { cn } from '@/lib/utils'
import { NEGATIVE, POSITIVE } from '@/lib/palette'
import { SectionTitle, Steps, SummaryBox, FormError } from './shared'
import { useUndoableTransact } from '@/lib/useUndo'

interface Row { id?: string; caliber: string; quality: PackQuality; market: PackMarket; unit: UnitKey; units: number | '' }
const pct = (x: number) => `${(x * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`
const emptyRows = (): Row[] => ['Calibre 3', 'Calibre 4', 'Calibre 2'].map((caliber) => ({ caliber, quality: 'Primera', market: 'Mercado interno', unit: 'bolsa20', units: '' }))
/** Galpón donde se empaca por defecto: el de la última partida, o uno que diga "empaque". */
const defaultShed = (db: DB) => [...db.packRuns].sort((a, b) => b.date.localeCompare(a.date))[0]?.locationId
  ?? db.locations.find((l) => l.kind === 'Galpón' && /empaque/i.test(l.name))?.id ?? db.locations.find((l) => l.kind === 'Galpón')?.id ?? ''

/** Partida empacada: ingreso al galpón (origen y kilos) y clasificación (calibres, envases, descarte). */
export function PackRunForm({ id, onClose, onSaved }: { id?: string; onClose: () => void; onSaved?: (id: string) => void }) {
  const { db, today, transact } = useStore()
  const toast = useToast()
  const cfg = db.settings.units
  const ex = id ? db.packRuns.find((r) => r.id === id) : undefined
  const onionFirst = [...db.products].sort((a, b) => Number(b.crop === 'Cebolla' || b.line === 'Cebolla') - Number(a.crop === 'Cebolla' || a.line === 'Cebolla'))
  const o = ex?.origin
  const f = useForm({
    date: ex?.date ?? today,
    productId: ex?.productId ?? onionFirst[0]?.id ?? '',
    originKind: (o?.kind ?? 'lot') as PackOrigin['kind'],
    lotId: o?.kind === 'lot' ? o.lotId : '',
    purchaseId: o?.kind === 'purchase' ? o.purchaseId : '',
    producer: o?.kind === 'other' ? o.producer : '',
    renspa: o?.kind === 'other' ? o.renspa ?? '' : '',
    place: o?.kind === 'other' ? o.place ?? '' : '',
    fromLocationId: ex?.fromLocationId ?? defaultShed(db),
    locationId: ex?.locationId ?? defaultShed(db),
    qty: (ex?.kgIn ?? '') as number | '',
    unit: 'kg' as UnitKey,
    discard: (ex?.discardKg ?? '') as number | '',
    notes: ex?.notes ?? '',
  })
  const v = f.values
  const [rows, setRows] = useState<Row[]>(ex ? ex.lines.map((l) => ({ id: l.id, caliber: l.caliber, quality: l.quality, market: l.market, unit: l.unit, units: l.units })) : emptyRows())
  const [step, setStep] = useState(0)
  const [err, setErr] = useState('')
  const sold = useMemo(() => lineSold(db), [db])

  // Stock donde está la mercadería, sin contar esta partida (al editar).
  const levels = useMemo(() => stockLevels({ ...db, adjustments: db.adjustments.filter((a) => !(a.ref?.kind === 'pack' && a.ref.id === ex?.id)) }), [db, ex?.id])
  const avail = (loc: string) => levels.get(`${v.productId}|${loc}`) ?? 0
  const kgIn = num(v.qty) * unitWeight(v.unit, cfg)
  const wOf = (u: UnitKey) => (u === 'kg' ? 1 : unitWeight(u, cfg))
  const rowKg = (r: Row) => num(r.units) * wOf(r.unit)
  const packed = rows.reduce((t, r) => t + rowKg(r), 0)
  const discard = num(v.discard)
  const shrink = kgIn - packed - discard
  const yieldP = kgIn ? packed / kgIn : 0
  const byMarket = (m: PackMarket) => rows.filter((r) => r.market === m).reduce((t, r) => t + rowKg(r), 0)

  // Primero los lotes cosechados más recientemente: son los que entran al galpón.
  const lastHarvest = new Map<string, string>()
  for (const h of db.harvests) if (h.date > (lastHarvest.get(h.lotId) ?? '')) lastHarvest.set(h.lotId, h.date)
  const lots = db.lots.filter((l) => l.productId === v.productId)
    .sort((a, b) => (lastHarvest.get(b.id) ?? '').localeCompare(lastHarvest.get(a.id) ?? '') || (b.sowingDate ?? '').localeCompare(a.sowingDate ?? ''))
  const purchases = db.purchases.filter((p) => p.productId === v.productId && p.date <= v.date).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40)
  const lotName = (lid: string) => { const l = db.lots.find((x) => x.id === lid); const fl = db.fields.find((x) => x.id === l?.fieldId); return l ? `${fl?.name ?? ''} · ${l.name} — ${db.campaigns.find((c) => c.id === l.campaignId)?.name ?? ''}` : '' }
  const origin: PackOrigin = v.originKind === 'lot' ? { kind: 'lot', lotId: v.lotId } : v.originKind === 'purchase' ? { kind: 'purchase', purchaseId: v.purchaseId } : { kind: 'other', producer: v.producer.trim(), renspa: v.renspa.trim() || undefined, place: v.place.trim() || undefined }
  const info: OriginInfo | undefined = (v.originKind === 'lot' && v.lotId) || (v.originKind === 'purchase' && v.purchaseId) ? originInfo(db, origin) : undefined

  // Al elegir el origen se propone de dónde sale la mercadería: la pila o el galpón donde está.
  const pickLot = (lid: string) => {
    f.set('lotId', lid)
    const byLoc = new Map<string, number>()
    for (const h of db.harvests) if (h.lotId === lid) byLoc.set(h.locationId, (byLoc.get(h.locationId) ?? 0) + h.kg)
    const best = [...byLoc.entries()].filter(([l]) => avail(l) > 0).sort((a, b) => b[1] - a[1])[0]?.[0]
    if (best) f.set('fromLocationId', best)
  }
  // Partida nueva de lote propio: se propone el último lote cosechado de ese producto.
  useEffect(() => {
    if (ex || v.originKind !== 'lot' || v.lotId) return
    const recent = lots.find((l) => lastHarvest.has(l.id))
    if (recent) pickLot(recent.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.productId, v.originKind])
  const pickPurchase = (pid: string) => {
    f.set('purchaseId', pid)
    const p = db.purchases.find((x) => x.id === pid)
    if (p) f.set('fromLocationId', p.locationId)
  }
  const setRow = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch, ...(patch.market === 'Exportación' && r.unit === 'bolsa20' ? { unit: 'bolsa25' as UnitKey } : {}) } : r)))

  const input = (): PackInput => ({
    id: ex?.id, date: v.date, productId: v.productId, fromLocationId: v.fromLocationId, locationId: v.locationId, kgIn, origin,
    lines: rows.filter((r) => num(r.units) > 0).map((r) => ({ id: r.id, caliber: r.caliber, quality: r.quality, market: r.market, unit: r.unit, unitKg: wOf(r.unit), units: num(r.units) })),
    discardKg: discard, notes: v.notes,
  })
  const next = () => {
    const ok = f.validate({
      date: required('La fecha'), productId: required('El producto'), qty: positive('Lo que entró'),
      lotId: (x) => (v.originKind === 'lot' && !x ? 'Elegí el lote' : undefined),
      purchaseId: (x) => (v.originKind === 'purchase' && !x ? 'Elegí la compra' : undefined),
      producer: (x) => (v.originKind === 'other' && !String(x).trim() ? 'Poné el productor' : undefined),
      fromLocationId: (x) => (kgIn > avail(String(x)) + 0.5 ? `Ahí hay ${kg(Math.max(0, avail(String(x))))}` : undefined),
    })
    if (ok) { setErr(''); setStep(1) } else toast({ tone: 'error', title: 'Completá los datos marcados' })
  }
  const save = () => {
    setErr('')
    const x = input()
    try { savePackRun(structuredClone(db), x) } catch (e) { if (e instanceof PackError) { setErr(e.message); return } throw e }
    let saved = ''
    let number = ''
    transact((d) => { const r = savePackRun(d, x); saved = r.id; number = r.number })
    toast({ tone: 'success', title: ex ? `Partida ${number} actualizada` : `Partida ${number} empacada`, description: `${kg(packed)} empacados · rendimiento ${pct(yieldP)}` })
    onSaved?.(saved)
    onClose()
  }

  return (
    <Modal open onClose={onClose} size="xl" icon={<Package className="size-4.5" />} title={ex ? `Editar partida ${ex.number}` : 'Nueva partida de empaque'}
      description="Lo que entró al galpón, de dónde vino y cómo se clasificó. El número de partida es el lote de empaque."
      footer={<>
        {step > 0 ? <Button onClick={() => setStep(0)}>Atrás</Button> : <Button onClick={onClose}>Cancelar</Button>}
        {step === 0 ? <Button variant="primary" onClick={next}>Siguiente</Button> : <Button variant="primary" onClick={save}>{ex ? 'Guardar cambios' : 'Guardar partida'}</Button>}
      </>}>
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_250px] gap-6">
        <div className="min-w-0">
          <Steps steps={['Ingreso', 'Clasificación']} current={step} onJump={(i) => (i === 0 ? setStep(0) : next())} />
          {step === 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 animate-fade-in">
              <Field label="Fecha" required error={f.errors.date}><Input type="date" value={v.date} max={today} onChange={(e) => f.set('date', e.target.value)} /></Field>
              <Field label="Producto" required>
                <Select value={v.productId} onChange={(e) => { f.set('productId', e.target.value); f.set('lotId', ''); f.set('purchaseId', '') }}>
                  {onionFirst.map((p) => <option key={p.id} value={p.id}>{productLabel(p)}</option>)}
                </Select>
              </Field>
              <Field label="Origen de la mercadería" className="sm:col-span-2">
                <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Origen">
                  {([['lot', 'Lote propio'], ['purchase', 'Compra a productor'], ['other', 'Otro productor']] as const).map(([k, label]) => (
                    <button key={k} type="button" role="radio" aria-checked={v.originKind === k} onClick={() => f.set('originKind', k)}
                      className={cn('h-10 px-2 rounded-full border text-[12.5px] whitespace-nowrap sm:text-[13px] font-medium transition-colors cursor-pointer px-1', v.originKind === k ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-line bg-surface text-muted hover:text-ink')}>{label}</button>
                  ))}
                </div>
              </Field>
              {v.originKind === 'lot' && (
                <Field label="Lote" required error={f.errors.lotId} className="sm:col-span-2" hint={info?.renspa ? `RENSPA ${info.renspa}${info.harvest ? ` · cosechado del ${date(info.harvest.from)} al ${date(info.harvest.to)}` : ''}` : undefined}>
                  <Select value={v.lotId} onChange={(e) => pickLot(e.target.value)} placeholder={lots.length ? 'Elegí el lote' : 'No hay lotes de este producto'} invalid={!!f.errors.lotId}>
                    {lots.map((l) => <option key={l.id} value={l.id}>{lotName(l.id)}</option>)}
                  </Select>
                </Field>
              )}
              {v.originKind === 'purchase' && (
                <Field label="Compra" required error={f.errors.purchaseId} className="sm:col-span-2" hint={info ? [info.renspa ? `RENSPA ${info.renspa}` : 'La compra no tiene RENSPA: cargalo en la compra', info.place].filter(Boolean).join(' · ') : undefined}>
                  <Select value={v.purchaseId} onChange={(e) => pickPurchase(e.target.value)} placeholder={purchases.length ? 'Elegí la compra' : 'No hay compras de este producto'} invalid={!!f.errors.purchaseId}>
                    {purchases.map((p) => <option key={p.id} value={p.id}>{p.number} · {db.suppliers.find((s) => s.id === p.supplierId)?.name} · {date(p.date)} · {kg(p.kg)}</option>)}
                  </Select>
                </Field>
              )}
              {v.originKind === 'other' && (
                <>
                  <Field label="Productor" required error={f.errors.producer}><Input value={v.producer} onChange={(e) => f.set('producer', e.target.value)} placeholder="Nombre o razón social" invalid={!!f.errors.producer} /></Field>
                  <Field label="RENSPA"><Input value={v.renspa} onChange={(e) => f.set('renspa', e.target.value)} placeholder="06.876.0.00123/00" /></Field>
                  <Field label="Establecimiento o lote" className="sm:col-span-2"><Input value={v.place} onChange={(e) => f.set('place', e.target.value)} placeholder="Chacra, lote y localidad" /></Field>
                </>
              )}
              <Field label="Sale de" error={f.errors.fromLocationId} hint={<span>Hay <b className="text-ink">{kg(Math.max(0, avail(v.fromLocationId)))}</b> de este producto</span>}>
                <Select value={v.fromLocationId} onChange={(e) => f.set('fromLocationId', e.target.value)}>
                  {db.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </Select>
              </Field>
              <Field label="Galpón de empaque" hint={v.fromLocationId !== v.locationId ? 'Lo empacado pasa a este galpón.' : 'Se empaca donde está.'}>
                <Select value={v.locationId} onChange={(e) => f.set('locationId', e.target.value)}>
                  {db.locations.filter((l) => l.kind !== 'Campo').map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </Select>
              </Field>
              <QtyField label="Entró al galpón" qty={v.qty} unit={v.unit} cfg={cfg} onQty={(x) => f.set('qty', x)} onUnit={(u) => { if (v.qty !== '') f.set('qty', Math.round((num(v.qty) * unitWeight(v.unit, cfg) / unitWeight(u, cfg)) * 100) / 100); f.set('unit', u) }} error={f.errors.qty} />
            </div>
          ) : (
            <div className="flex flex-col gap-4 animate-fade-in">
              <SectionTitle>Clasificación y envasado</SectionTitle>
              <div className="flex flex-col gap-2.5">
                {rows.map((r, i) => {
                  const s = r.id ? sold.get(r.id) ?? 0 : 0
                  return (
                    <div key={i} className="rounded-xl border border-line p-2.5 grid grid-cols-2 sm:grid-cols-3 gap-2 items-end">
                      <label className="text-[11.5px] text-muted flex flex-col gap-1"><span className="truncate">Calibre <span className="text-faint">· {CALIBERS.find((c) => c.value === r.caliber)?.hint}</span></span>
                        <Select value={r.caliber} onChange={(e) => setRow(i, { caliber: e.target.value })} aria-label="Calibre">
                          {CALIBERS.map((c) => <option key={c.value} value={c.value}>{c.value}</option>)}
                        </Select>
                      </label>
                      <label className="text-[11.5px] text-muted flex flex-col gap-1">Calidad
                        <Select value={r.quality} onChange={(e) => setRow(i, { quality: e.target.value as PackQuality })} aria-label="Calidad"><option>Primera</option><option>Segunda</option></Select>
                      </label>
                      <label className="text-[11.5px] text-muted flex flex-col gap-1 col-span-2 sm:col-span-1">Destino
                        <Select value={r.market} onChange={(e) => setRow(i, { market: e.target.value as PackMarket })} aria-label="Destino">{PACK_MARKETS.map((m) => <option key={m}>{m}</option>)}</Select>
                      </label>
                      <label className="text-[11.5px] text-muted flex flex-col gap-1">Envase
                        <Select value={r.unit} onChange={(e) => setRow(i, { unit: e.target.value as UnitKey })} aria-label="Envase">{PACK_UNITS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}</Select>
                      </label>
                      <label className="text-[11.5px] text-muted flex flex-col gap-1">Cantidad
                        <NumberInput value={r.units} onChange={(x) => setRow(i, { units: x })} suffix={r.unit === 'kg' ? 'kg' : r.unit === 'bigbag' ? 'big bags' : 'bolsas'} />
                      </label>
                      <div className="flex items-center justify-between gap-2 h-10 col-span-2 sm:col-span-1">
                        <span className="text-[12.5px] tabular text-ink">{rowKg(r) > 0 ? kg(rowKg(r)) : '—'}{s > 0 && <span className="block text-[11px] text-muted">vendidos {kg(s)}</span>}</span>
                        <Button size="icon-sm" variant="ghost" aria-label="Quitar renglón" disabled={s > 0} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}><X className="size-4" /></Button>
                      </div>
                    </div>
                  )
                })}
                <Button size="sm" className="self-start" icon={<Plus className="size-3.5" />} onClick={() => setRows((rs) => [...rs, { caliber: 'Calibre 3', quality: 'Primera', market: rs.at(-1)?.market ?? 'Mercado interno', unit: rs.at(-1)?.unit ?? 'bolsa20', units: '' }])}>Agregar calibre</Button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Descarte" hint="Podrida, brotada, deforme o golpeada."><NumberInput value={v.discard} onChange={(x) => f.set('discard', x)} suffix="kg" /></Field>
                <Field label="Merma" hint="Tierra, catáfilas y deshidratación: lo que falta.">
                  <div className={cn('h-10 rounded-xl border px-3 flex items-center text-[13.5px] tabular', shrink < -0.5 ? 'border-negative/60 text-negative bg-negative-soft' : 'border-line bg-subtle text-ink')}>{shrink < -0.5 ? `Sobran ${kg(-shrink)}` : `${kg(Math.max(0, shrink))}${kgIn ? ` · ${pct(Math.max(0, shrink) / kgIn)}` : ''}`}</div>
                </Field>
                <Field label="Observaciones" className="sm:col-span-2"><Textarea rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} placeholder="Estado de la mercadería, brotado, golpes, cuadrilla…" /></Field>
              </div>
              <FormError>{err}</FormError>
            </div>
          )}
        </div>
        <div className="lg:sticky lg:top-0 self-start flex flex-col gap-3">
          <SummaryBox rows={[
            { label: 'Entró', value: kg(kgIn) },
            { label: 'Empacado', value: kg(packed) },
            { label: 'Descarte', value: kg(discard), tone: 'muted' },
            { label: 'Merma', value: kg(Math.max(0, shrink)), tone: shrink < -0.5 ? 'negative' : 'muted' },
            { label: 'Rendimiento', value: kgIn ? pct(yieldP) : '—', strong: true, tone: kgIn && yieldP < 0.7 ? 'warning' : undefined },
          ]} />
          {packed > 0 && <SummaryBox rows={PACK_MARKETS.filter((m) => byMarket(m) > 0).map((m) => ({ label: m, value: kg(byMarket(m)) }))} />}
        </div>
      </div>
    </Modal>
  )
}

/** Origen → galpón → clientes, en una línea. */
export function OriginBlock({ info }: { info: OriginInfo }) {
  return (
    <div className="min-w-0">
      <div className="text-[13px] font-medium text-ink truncate">{info.producer}</div>
      <div className="text-[12px] text-muted">{[info.renspa ? `RENSPA ${info.renspa}` : 'Sin RENSPA', info.place].filter(Boolean).join(' · ')}</div>
      {info.kind === 'lot' && info.harvest && <div className="text-[11.5px] text-faint">{info.campaign} · cosecha {date(info.harvest.from)}{info.harvest.to !== info.harvest.from ? ` al ${date(info.harvest.to)}` : ''}</div>}
      {info.kind === 'purchase' && info.purchase && <div className="text-[11.5px] text-faint">Compra {info.purchase.number} del {date(info.purchase.date)}{info.purchase.condition ? ` · ${info.purchase.condition.toLowerCase()}` : ''}</div>}
    </div>
  )
}

/** Detalle de una partida: origen, rendimiento, calibres y a quién se vendió. */
export function PackRunDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { db, idx } = useStore()
  const { open } = useUI()
  const confirm = useConfirm()
  const undoTransact = useUndoableTransact()
  const [edit, setEdit] = useState(false)
  const r = db.packRuns.find((x) => x.id === id)
  if (!r) return null
  const info = originInfo(db, r.origin)
  const sales = runSales(db, r)
  const sold = lineSold(db)
  const packed = packedKg(r)
  const y = packYield(r)
  const soldKg = sales.reduce((t, x) => t + x.kg, 0)
  const clients = new Set(sales.map((x) => x.sale.clientId))
  const del = async () => {
    const ok = await confirm({ title: `Eliminar la partida ${r.number}`, danger: true, confirmLabel: 'Eliminar',
      description: <>Se devuelve el stock (descarte, merma y traslado al galpón).{sales.length > 0 && <> Las <b>{new Set(sales.map((x) => x.sale.id)).size} ventas</b> vinculadas quedan sin trazabilidad.</>}</> })
    if (!ok) return
    undoTransact((d) => removePackRun(d, r.id), `Partida ${r.number} eliminada`)
    onClose()
  }
  return (
    <Drawer open onClose={onClose} title={<span className="flex items-center gap-2">Partida {r.number} <Badge tone={y >= 0.8 ? 'positive' : y >= 0.7 ? 'warning' : 'negative'}>{pct(y)}</Badge></span>}
      subtitle={`${date(r.date)} · ${idx.byId.location.get(r.locationId)?.name ?? ''} · ${productLabel(idx.byId.product.get(r.productId))}`}
      actions={<>
        <Button size="sm" icon={<FileText className="size-3.5" />} onClick={() => open({ kind: 'doc', doc: 'partida', id: r.id })}>Ficha</Button>
        <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => setEdit(true)}>Editar</Button>
        <Button size="icon-sm" variant="ghost" aria-label="Eliminar" onClick={del}><Trash2 className="size-4 text-negative" /></Button>
      </>}>
      <Card padded className="mb-4">
        <div className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-start gap-2">
          <div className="min-w-0 text-center flex flex-col items-center gap-1.5">
            <IconBox tone="info">{info.kind === 'lot' ? <Tractor /> : <Truck />}</IconBox>
            <div className="text-[11.5px] text-muted">{info.kind === 'lot' ? 'Lote propio' : info.kind === 'purchase' ? 'Compra a productor' : 'Productor'}</div>
          </div>
          <ArrowRight className="size-4 text-faint mt-3" />
          <div className="min-w-0 text-center flex flex-col items-center gap-1.5">
            <IconBox tone="brand"><Warehouse /></IconBox>
            <div className="text-[11.5px] text-muted">{kg(r.kgIn)} → {kg(packed)}</div>
          </div>
          <ArrowRight className="size-4 text-faint mt-3" />
          <div className="min-w-0 text-center flex flex-col items-center gap-1.5">
            <IconBox tone="positive"><Store /></IconBox>
            <div className="text-[11.5px] text-muted">{clients.size ? `${clients.size} cliente${clients.size > 1 ? 's' : ''}` : 'Sin vender'}</div>
          </div>
        </div>
        <div className="mt-4 rounded-xl bg-subtle border border-line px-3.5 py-3"><OriginBlock info={info} /></div>
      </Card>

      <Card padded className="mb-4">
        <div className="flex items-center gap-5">
          <Ring value={y * 100} size={84} stroke={8} color={y >= 0.7 ? POSITIVE : NEGATIVE}><div className="text-[15px] font-semibold tabular">{Math.round(y * 100)}%</div></Ring>
          <dl className="flex-1 grid grid-cols-2 gap-x-4 gap-y-2 text-[12.5px]">
            <div><dt className="text-muted">Entró</dt><dd className="font-semibold text-ink tabular">{kg(r.kgIn)}</dd></div>
            <div><dt className="text-muted">Empacado</dt><dd className="font-semibold text-ink tabular">{kg(packed)}</dd></div>
            <div><dt className="text-muted">Descarte</dt><dd className="font-medium text-ink tabular">{kg(r.discardKg)} · {pct(r.discardKg / r.kgIn)}</dd></div>
            <div><dt className="text-muted">Merma</dt><dd className="font-medium text-ink tabular">{kg(shrinkKg(r))} · {pct(shrinkKg(r) / r.kgIn)}</dd></div>
          </dl>
        </div>
      </Card>

      <Card className="mb-4 overflow-hidden">
        <div className="px-5 pt-4 pb-2 flex items-center justify-between"><h4 className="text-[13.5px] font-semibold text-ink">Calibres empacados</h4><span className="text-[12px] text-muted">vendido {kg(soldKg)} de {kg(packed)}</span></div>
        <ul className="divide-y divide-line/70">
          {r.lines.map((l) => {
            const s = sold.get(l.id) ?? 0
            return (
              <li key={l.id} className="px-5 py-2.5 flex items-center gap-3 text-[13px]">
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-ink">{lineLabel(l)} <Badge tone={l.market === 'Exportación' ? 'info' : 'neutral'}>{l.market}</Badge></div>
                  <div className="text-[12px] text-muted">{l.unit === 'kg' ? kg(l.kg) : `${fmtNum(l.units)} ${packUnitLabel(l.unit, l.units)} · ${kg(l.kg)}`}</div>
                </div>
                <div className="text-right text-[12px]"><div className="text-ink tabular">{l.kg - s > 0.5 ? `quedan ${kg(l.kg - s)}` : 'vendido'}</div>{s > 0 && l.kg - s > 0.5 && <div className="text-muted tabular">vendidos {kg(s)}</div>}</div>
              </li>
            )
          })}
        </ul>
      </Card>

      <Card className="mb-4 overflow-hidden">
        <div className="px-5 pt-4 pb-2"><h4 className="text-[13.5px] font-semibold text-ink">A quién se vendió</h4></div>
        {sales.length === 0 ? <p className="px-5 pb-4 text-[12.5px] text-muted">Todavía no hay ventas vinculadas. Al cargar una venta desde este galpón, se propone esta partida.</p> : (
          <ul className="divide-y divide-line/70">
            {sales.map((x, i) => (
              <li key={i}>
                <button type="button" className="w-full text-left px-5 py-2.5 flex items-center gap-3 text-[13px] hover:bg-subtle cursor-pointer" onClick={() => open({ kind: 'view-sale', id: x.sale.id })}>
                  <div className="flex-1 min-w-0"><div className="font-medium text-ink truncate">{idx.byId.client.get(x.sale.clientId)?.name}</div><div className="text-[12px] text-muted">{x.sale.number} · {date(x.sale.date)} · {lineLabel(x.line)}{x.sale.destination ? ` · ${x.sale.destination}` : ''}</div></div>
                  <div className="tabular text-ink">{kg(x.kg)}</div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {r.notes && <Card padded className="mb-4 text-[13px] text-ink-2">{r.notes}</Card>}
      <Card padded><MediaGallery kind="packing" refId={r.id} title="Fotos y planillas" hint="Planilla de clasificación, fotos de la mercadería o del descarte." accept="image/*,application/pdf" emptyText="Sin archivos adjuntos." /></Card>
      {edit && <PackRunForm id={r.id} onClose={() => setEdit(false)} />}
    </Drawer>
  )
}

/** Trazabilidad de una venta: de qué partidas, calibres y productores salió. */
export function SaleTrace({ sale }: { sale: Sale }) {
  const { db } = useStore()
  const { open } = useUI()
  const t = traceSale(db, sale)
  if (!t.length) return null
  const traced = t.reduce((s, x) => s + x.kg, 0)
  return (
    <Card className="mb-4 overflow-hidden">
      <div className="px-5 pt-4 pb-2 flex items-center justify-between gap-2">
        <div><h4 className="text-[13.5px] font-semibold text-ink">Trazabilidad</h4><p className="text-[12px] text-muted">{traced < sale.kg - 0.5 ? `${kg(traced)} de ${kg(sale.kg)} con partida` : 'Toda la carga tiene partida de origen'}</p></div>
        <Button size="sm" icon={<FileText className="size-3.5" />} onClick={() => open({ kind: 'doc', doc: 'trazabilidad', id: sale.id })}>Ficha</Button>
      </div>
      <ul className="divide-y divide-line/70">
        {t.map((x, i) => (
          <li key={i}>
            <button type="button" className="w-full text-left px-5 py-2.5 flex items-start gap-3 hover:bg-subtle cursor-pointer" onClick={() => open({ kind: 'view-packRun', id: x.run.id })}>
              <div className="flex-1 min-w-0">
                <div className="text-[13px] font-medium text-ink">Partida {x.run.number} · {lineLabel(x.line)} <span className="text-muted font-normal">· {date(x.run.date)}</span></div>
                <div className="text-[12px] text-muted truncate">{x.origin.producer}{x.origin.renspa ? ` · RENSPA ${x.origin.renspa}` : ''}{x.origin.place ? ` · ${x.origin.place}` : ''}</div>
              </div>
              <div className="text-[13px] tabular text-ink">{kg(x.kg)}</div>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  )
}

/** En una compra a productor: en qué partidas se empacó esa mercadería. */
export function PurchasePackRuns({ purchaseId }: { purchaseId: string }) {
  const { db } = useStore()
  const { open } = useUI()
  const runs = db.packRuns.filter((r) => r.origin.kind === 'purchase' && r.origin.purchaseId === purchaseId).sort((a, b) => a.date.localeCompare(b.date))
  if (!runs.length) return null
  return (
    <Card className="mb-4 overflow-hidden">
      <div className="px-5 pt-4 pb-2"><h4 className="text-[13.5px] font-semibold text-ink">Empacado en el galpón</h4><p className="text-[12px] text-muted">{kg(runs.reduce((t, r) => t + r.kgIn, 0))} entraron en {runs.length} partida{runs.length > 1 ? 's' : ''}</p></div>
      <ul className="divide-y divide-line/70">
        {runs.map((r) => (
          <li key={r.id}>
            <button type="button" className="w-full text-left px-5 py-2.5 flex items-center gap-3 text-[13px] hover:bg-subtle cursor-pointer" onClick={() => open({ kind: 'view-packRun', id: r.id })}>
              <div className="flex-1 min-w-0"><div className="font-medium text-ink">Partida {r.number}</div><div className="text-[12px] text-muted">{date(r.date)} · {kg(r.kgIn)} → {kg(packedKg(r))}</div></div>
              <Badge tone={packYield(r) >= 0.8 ? 'positive' : packYield(r) >= 0.7 ? 'warning' : 'negative'}>{pct(packYield(r))}</Badge>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  )
}

/** Ficha de trazabilidad de una carga (venta): partidas, calibres y origen con RENSPA. */
export function TraceDocument({ saleId }: { saleId: string }) {
  const { db, idx } = useStore()
  const s = db.sales.find((x) => x.id === saleId)
  if (!s) return null
  const c = idx.byId.client.get(s.clientId)
  const t = traceSale(db, s)
  const traced = t.reduce((a, x) => a + x.kg, 0)
  return (
    <Sheet>
      <Header title="TRAZABILIDAD" number={s.number.replace('V-', 'T-')} fecha={s.date} note={`Carga de la venta ${s.number}`} />
      <div className="grid grid-cols-2 gap-x-6 gap-y-0.5 px-4 py-3 border-b border-[#d9d9d3]">
        <div><b>Cliente:</b> {c?.name}</div><div><b>CUIT:</b> {c?.cuit || '—'}</div>
        <div><b>Destino:</b> {s.destination || c?.city || '—'}</div><div><b>Depósito de origen:</b> {idx.byId.location.get(s.locationId)?.name}</div>
        <div><b>Producto:</b> {productLabel(idx.byId.product.get(s.productId))}</div><div><b>Cantidad:</b> {kg(s.kg)}</div>
      </div>
      <table className="w-full border-collapse">
        <thead><tr className="bg-[#efefea] text-[10.5px]"><th className="text-left px-3 py-1.5">Partida</th><th className="text-left px-2 py-1.5">Calibre / envase</th><th className="text-right px-2 py-1.5">Kg</th><th className="text-left px-2 py-1.5">Productor y RENSPA</th><th className="text-left px-3 py-1.5">Establecimiento / lote</th></tr></thead>
        <tbody>
          {t.map((x, i) => (
            <tr key={i} className="border-b border-[#ececE6] align-top">
              <td className="px-3 py-1.5"><b>{x.run.number}</b><div className="text-[10.5px] text-[#5f645d]">empacada {date(x.run.date)}</div></td>
              <td className="px-2 py-1.5">{lineLabel(x.line)}<div className="text-[10.5px] text-[#5f645d]">{packUnitLabel(x.line.unit)} · {x.line.market}</div></td>
              <td className="px-2 py-1.5 text-right tabular whitespace-nowrap">{kg(x.kg)}</td>
              <td className="px-2 py-1.5">{x.origin.producer}<div className="text-[10.5px] text-[#5f645d]">{x.origin.renspa ? `RENSPA ${x.origin.renspa}` : 'Sin RENSPA'}</div></td>
              <td className="px-3 py-1.5">{x.origin.place ?? '—'}<div className="text-[10.5px] text-[#5f645d]">{x.origin.harvest ? `Cosecha ${date(x.origin.harvest.from)}${x.origin.harvest.to !== x.origin.harvest.from ? ` al ${date(x.origin.harvest.to)}` : ''}` : x.origin.purchase ? `Compra ${x.origin.purchase.number} del ${date(x.origin.purchase.date)}` : ''}</div></td>
            </tr>
          ))}
          {!t.length && <tr><td colSpan={5} className="px-4 py-3">La venta no tiene partidas vinculadas.</td></tr>}
        </tbody>
      </table>
      {traced < s.kg - 0.5 && <div className="px-4 py-2 border-t border-[#d9d9d3] text-[11px]">{kg(s.kg - traced)} de la carga sin partida asignada.</div>}
      <div className="grid grid-cols-2 pb-4 border-t border-[#d9d9d3]"><span /><Sign label="Responsable del galpón" /></div>
    </Sheet>
  )
}

/** Ficha de una partida empacada: origen, clasificación, rendimiento y destinos. */
export function PackRunDocument({ runId }: { runId: string }) {
  const { db, idx } = useStore()
  const r = db.packRuns.find((x) => x.id === runId)
  if (!r) return null
  const info = originInfo(db, r.origin)
  const sales = runSales(db, r)
  return (
    <Sheet>
      <Header title="PARTIDA EMPACADA" number={r.number} fecha={r.date} note={idx.byId.location.get(r.locationId)?.name} />
      <div className="grid grid-cols-2 gap-x-6 gap-y-0.5 px-4 py-3 border-b border-[#d9d9d3]">
        <div><b>Producto:</b> {productLabel(idx.byId.product.get(r.productId))}</div><div><b>Productor:</b> {info.producer}</div>
        <div><b>RENSPA:</b> {info.renspa ?? '—'}</div><div><b>Establecimiento / lote:</b> {info.place ?? '—'}</div>
        <div><b>Entró:</b> {kg(r.kgIn)}</div><div><b>Rendimiento:</b> {pct(packYield(r))} · descarte {kg(r.discardKg)} · merma {kg(shrinkKg(r))}</div>
      </div>
      <table className="w-full border-collapse">
        <thead><tr className="bg-[#efefea] text-[11px]"><th className="text-left px-4 py-1.5">Calibre</th><th className="text-left px-2 py-1.5">Destino</th><th className="text-left px-2 py-1.5">Envase</th><th className="text-right px-2 py-1.5">Cantidad</th><th className="text-right px-4 py-1.5">Kg</th></tr></thead>
        <tbody>
          {r.lines.map((l) => <tr key={l.id} className="border-b border-[#ececE6]"><td className="px-4 py-1">{lineLabel(l)}</td><td className="px-2 py-1">{l.market}</td><td className="px-2 py-1">{packUnitLabel(l.unit)}</td><td className="px-2 py-1 text-right tabular">{l.unit === 'kg' ? '—' : fmtNum(l.units)}</td><td className="px-4 py-1 text-right tabular">{kg(l.kg)}</td></tr>)}
        </tbody>
      </table>
      <div className="px-4 py-3 border-t border-[#d9d9d3]">
        <div className="font-semibold mb-1">Destino de la mercadería</div>
        {sales.length ? sales.map((x, i) => <div key={i} className="flex justify-between"><span>{date(x.sale.date)} · {x.sale.number} · {idx.byId.client.get(x.sale.clientId)?.name} · {lineLabel(x.line)}</span><span className="tabular">{kg(x.kg)}</span></div>) : <div>Sin ventas vinculadas.</div>}
      </div>
      {r.notes && <div className="px-4 py-2 border-t border-[#d9d9d3]"><b>Observaciones:</b> {r.notes}</div>}
      <div className="grid grid-cols-2 pb-4 border-t border-[#d9d9d3]"><span /><Sign label="Responsable del galpón" /></div>
    </Sheet>
  )
}
