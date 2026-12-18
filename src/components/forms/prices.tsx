import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LineChart, Plus, Trash2, X } from 'lucide-react'
import { useStore } from '@/data/store'
import { productLabel } from '@/data/selectors'
import { CALIBERS, type Currency, type Sale, type UnitKey } from '@/data/types'
import { Badge, Button, Card, Field, Input, Modal, NumberInput, Select, useConfirm, useToast } from '@/components/ui'
import { useUI } from '@/components/layout/ui-state'
import { num } from '@/lib/useForm'
import { formatMoney, suggestedRate } from '@/lib/currency'
import { date } from '@/lib/format'
import { kgPerUnit, WEIGHT_UNITS } from '@/lib/units'
import { cn } from '@/lib/utils'
import { fmtPct, signedPct, groupPrices, lastPrice, marketOptions, perUnitLabel, PriceError, priceWarning, referenceFor, removePriceGroup, savePriceGroup, sortCalibers, type PriceGroupKey, type PriceGroupInput, type SaleRef } from '@/lib/prices'
import { FormError } from './shared'
import { CurrencyFields } from './trade-inputs'
import { useUndoableTransact } from '@/lib/useUndo'

interface Row { key: string; id?: string; caliber: string; price: number | ''; min: number | ''; max: number | '' }
let seq = 0
const newRow = (caliber = '', id?: string, price: number | '' = '', min: number | '' = '', max: number | '' = ''): Row => ({ key: `r${++seq}`, id, caliber, price, min, max })

/** Formato del precio por unidad (pesos sin decimales salvo por kg; dólares con dos). */
export function fmtPrice(n: number, currency: Currency, unit: UnitKey) {
  if (currency === 'USD') return `US$\u00a0${n.toLocaleString('es-AR', { minimumFractionDigits: unit === 't' ? 0 : 2, maximumFractionDigits: unit === 't' ? 0 : 3 })}`
  return formatMoney(unit === 'kg' && n < 1000 ? Math.round(n * 100) / 100 : Math.round(n), 'ARS')
}

/**
 * Carga de precios de un día: mercado, producto, unidad y un renglón por calibre (precio, mínimo y máximo).
 * Si ese día ya tiene precios cargados para el mercado y el producto, los abre para editarlos.
 */
export function PriceForm({ group, onClose }: { group?: PriceGroupKey; onClose: () => void }) {
  const { db, today, transact } = useStore()
  const toast = useToast()
  const undoTransact = useUndoableTransact()
  const confirm = useConfirm()
  const markets = useMemo(() => marketOptions(db), [db])
  const lastAny = useMemo(() => [...db.marketPrices].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))[0], [db])
  const sources = useMemo(() => [...new Set(db.marketPrices.map((p) => p.source).filter(Boolean) as string[])], [db])
  const [orig, setOrig] = useState<PriceGroupKey | undefined>(group)
  const [d, setD] = useState(() => group ?? { date: today, market: lastAny?.market ?? markets[0], productId: lastAny?.productId ?? db.products.find((p) => p.own)?.id ?? db.products[0]?.id ?? '' })
  const [unit, setUnit] = useState<UnitKey>('bolsa25')
  const [currency, setCurrency] = useState<Currency>('ARS')
  const [fxRate, setFxRate] = useState<number | ''>(suggestedRate(db.fxRates, today) ?? '')
  const [source, setSource] = useState('')
  const [rows, setRows] = useState<Row[]>([newRow()])
  const [err, setErr] = useState('')
  const [loaded, setLoaded] = useState(false)

  // Al cambiar el día, el mercado o el producto: abre lo ya cargado o propone los calibres de la última vez.
  useEffect(() => {
    const ex = groupPrices(db, d)
    if (ex.length && (!group || (orig && ex[0].date === orig.date && ex[0].market === orig.market && ex[0].productId === orig.productId))) {
      const p = ex[0]
      setOrig(d); setLoaded(!group); setUnit(p.unit); setCurrency(p.currency); if (p.fxRate) setFxRate(p.fxRate); setSource(p.source ?? '')
      setRows(ex.map((x) => newRow(x.caliber ?? '', x.id, x.price, x.min ?? '', x.max ?? '')))
      return
    }
    if (group) return
    setOrig(undefined); setLoaded(false)
    const prev = [...db.marketPrices].filter((p) => p.market === d.market && p.productId === d.productId && p.date < d.date).sort((a, b) => b.date.localeCompare(a.date))[0]
    if (prev) {
      const tmpl = groupPrices(db, prev)
      setUnit(prev.unit); setCurrency(prev.currency); setSource(prev.source ?? '')
      setRows((rs) => (rs.some((r) => r.price !== '') ? rs.map((r) => ({ ...r, id: undefined })) : tmpl.map((x) => newRow(x.caliber ?? ''))))
    } else {
      setRows((rs) => rs.map((r) => ({ ...r, id: undefined })))
      if (/zona/i.test(d.market)) setUnit('kg')
      if (/export|fob/i.test(d.market)) { setUnit('t'); setCurrency('USD') }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.date, d.market, d.productId])

  const setRow = (key: string, patch: Partial<Row>) => { setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r))); setErr('') }
  const used = new Set(rows.map((r) => r.caliber))
  const addRow = () => setRows((rs) => [...rs, newRow(CALIBERS.find((c) => !used.has(c.value))?.value ?? '')])
  const calOptions = sortCalibers([...CALIBERS.map((c) => c.value), ...db.marketPrices.filter((p) => p.productId === d.productId).map((p) => p.caliber)])
  const w = kgPerUnit(unit, db.settings.units) ?? 1
  const unitL = perUnitLabel(unit)

  const input = (): PriceGroupInput => ({
    original: orig, date: d.date, market: d.market, productId: d.productId, unit, currency, fxRate: currency === 'USD' ? num(fxRate) || undefined : undefined, source,
    rows: rows.map((r) => ({ id: r.id, caliber: r.caliber, price: r.price, min: r.min, max: r.max })),
  })
  const save = async () => {
    setErr('')
    const x = input()
    let n: number
    try { n = savePriceGroup(structuredClone(db), x, today).length } catch (e) { if (e instanceof PriceError) { setErr(e.message); return } throw e }
    // Un precio muy lejos del anterior suele ser la unidad equivocada (precio por kg cargado como bolsa, o al revés).
    const odd = rows.filter((r) => r.price !== '' && priceWarning(db, { market: d.market, productId: d.productId, caliber: r.caliber || undefined, date: d.date, unit, currency, fxRate: num(fxRate) || undefined }, num(r.price)))
    if (odd.length && !(await confirm({
      title: odd.length === 1 ? 'Un precio es muy distinto al anterior' : `${odd.length} precios son muy distintos a los anteriores`,
      description: `Revisá que estén cargados por ${perUnitLabel(unit)} y en ${currency === 'USD' ? 'dólares' : 'pesos'}. Si el mercado se movió así, guardalos igual.`,
      confirmLabel: 'Guardar igual',
    }))) return
    transact((dd) => { savePriceGroup(dd, x, today) })
    toast({ tone: 'success', title: orig ? 'Precios actualizados' : 'Precios cargados', description: `${d.market} · ${date(d.date)} · ${n} ${n === 1 ? 'precio' : 'precios'}` })
    onClose()
  }
  const del = async () => {
    if (!orig) return
    if (!(await confirm({ title: 'Eliminar los precios de este día', danger: true, confirmLabel: 'Eliminar', description: `${orig.market} · ${date(orig.date)} · ${productLabel(db.products.find((p) => p.id === orig.productId))}. Las ventas de esos días quedan sin precio de referencia.` }))) return
    undoTransact((dd) => { removePriceGroup(dd, orig) }, 'Precios eliminados')
    onClose()
  }

  return (
    <Modal open onClose={onClose} size="lg" icon={<LineChart className="size-4.5" />} title={group ? 'Editar precios' : 'Cargar precios de mercado'}
      description="Un día, un mercado y un producto, con un renglón por calibre. Se cargan a mano: del boletín del mercado, del puestero o de lo que se pagó en la zona."
      footer={<>
        {orig && <Button variant="ghost" className="mr-auto" icon={<Trash2 className="size-4 text-negative" />} onClick={del}>Eliminar</Button>}
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" onClick={save}>{orig ? 'Guardar cambios' : 'Guardar precios'}</Button>
      </>}>
      <div className="grid sm:grid-cols-2 gap-x-4 gap-y-3">
        <Field label="Fecha" required>
          <Input type="date" value={d.date} max={today} onChange={(e) => setD({ ...d, date: e.target.value })} />
        </Field>
        <Field label="Mercado" required hint="Elegí uno o escribí otro.">
          <Input list="price-markets" value={d.market} onChange={(e) => setD({ ...d, market: e.target.value })} placeholder="Mercado Central de Buenos Aires" />
          <datalist id="price-markets">{markets.map((m) => <option key={m} value={m} />)}</datalist>
        </Field>
        <Field label="Producto" required>
          <Select value={d.productId} onChange={(e) => setD({ ...d, productId: e.target.value })}>
            {db.products.map((p) => <option key={p.id} value={p.id}>{productLabel(p)}</option>)}
          </Select>
        </Field>
        <Field label="El precio es por" hint={unit !== 'kg' ? `${w.toLocaleString('es-AR')} kg (Configuración general)` : undefined}>
          <Select value={unit} onChange={(e) => setUnit(e.target.value as UnitKey)}>
            {WEIGHT_UNITS.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}
          </Select>
        </Field>
        <CurrencyFields currency={currency} onCurrency={setCurrency} fxRate={fxRate} onFxRate={setFxRate} rates={db.fxRates} date={d.date} />
        <Field label="Fuente" className="sm:col-span-2" hint="Opcional: boletín del mercado, llamado al puestero, cámara…">
          <Input list="price-sources" value={source} onChange={(e) => setSource(e.target.value)} />
          <datalist id="price-sources">{sources.map((s) => <option key={s} value={s} />)}</datalist>
        </Field>
      </div>

      {loaded && <div className="mt-3 rounded-xl bg-info-soft text-info px-3 py-2 text-[12.5px]">Ese día ya tenía precios cargados: los estás editando.</div>}

      <div className="mt-4">
        <div className="flex items-center justify-between mb-2">
          <div className="text-[12.5px] font-medium text-muted">Precios por {unitL}</div>
          <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={addRow}>Agregar calibre</Button>
        </div>
        <div className="hidden sm:grid grid-cols-[1.4fr_1fr_1.15fr_1fr_32px] gap-2 px-1 pb-1 text-[11.5px] text-muted">
          <span>Calibre</span><span>Mínimo</span><span>Precio *</span><span>Máximo</span><span />
        </div>
        <ul className="flex flex-col gap-2">
          {rows.map((r) => {
            const prev = lastPrice(db, { market: d.market, productId: d.productId, caliber: r.caliber || undefined, before: d.date })
            const warn = r.price !== '' ? priceWarning(db, { market: d.market, productId: d.productId, caliber: r.caliber || undefined, date: d.date, unit, currency, fxRate: num(fxRate) || undefined }, num(r.price)) : undefined
            return (
              <li key={r.key} className="rounded-xl border border-line/70 sm:border-0 p-2.5 sm:p-0">
                <div className="grid grid-cols-3 sm:grid-cols-[1.4fr_1fr_1.15fr_1fr_32px] gap-2 items-center">
                  <div className="col-span-3 sm:col-span-1 flex gap-2 items-center">
                    <div className="flex-1 min-w-0"><Select aria-label="Calibre" value={r.caliber} onChange={(e) => setRow(r.key, { caliber: e.target.value })}>
                      <option value="">Sin calibre</option>
                      {calOptions.filter(Boolean).map((c) => <option key={c} value={c}>{c}</option>)}
                    </Select></div>
                    <button type="button" aria-label="Quitar renglón" className="sm:hidden size-8 grid place-items-center text-muted hover:text-negative cursor-pointer shrink-0" onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.key !== r.key) : [newRow()]))}><X className="size-4" /></button>
                  </div>
                  <div><span className="sm:hidden text-[11px] text-muted">Mínimo</span><NumberInput aria-label={`Mínimo${r.caliber ? ` · ${r.caliber}` : ''}`} value={r.min} onChange={(x) => setRow(r.key, { min: x })} placeholder="—" /></div>
                  <div><span className="sm:hidden text-[11px] text-muted">Precio</span><NumberInput aria-label={`Precio${r.caliber ? ` · ${r.caliber}` : ''}`} value={r.price} onChange={(x) => setRow(r.key, { price: x })} prefix={currency === 'USD' ? 'US$' : '$'} placeholder={prev && prev.unit === unit && prev.currency === currency ? String(prev.price) : undefined} /></div>
                  <div><span className="sm:hidden text-[11px] text-muted">Máximo</span><NumberInput aria-label={`Máximo${r.caliber ? ` · ${r.caliber}` : ''}`} value={r.max} onChange={(x) => setRow(r.key, { max: x })} placeholder="—" /></div>
                  <button type="button" aria-label="Quitar renglón" className="hidden sm:grid size-8 place-items-center text-muted hover:text-negative cursor-pointer" onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.key !== r.key) : [newRow()]))}><X className="size-4" /></button>
                </div>
                {(warn || prev) && (
                  <div className={cn('text-[11.5px] mt-1 px-1', warn ? 'text-warning' : 'text-muted')}>
                    {warn ?? `Anterior: ${fmtPrice(prev!.price, prev!.currency, prev!.unit)} por ${perUnitLabel(prev!.unit)} el ${date(prev!.date)}`}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </div>
      <FormError className="mt-3">{err}</FormError>
    </Modal>
  )
}

/** Texto de la diferencia: "6 % arriba", "3 % abajo", "igual". */
export function diffText(diff: number) {
  if (Math.abs(diff) < 0.005) return 'igual que la referencia'
  return `${fmtPct(diff)} ${diff > 0 ? 'arriba' : 'abajo'}`
}
export const diffTone = (diff: number) => (diff >= 0.03 ? 'positive' : diff <= -0.03 ? 'negative' : 'neutral') as 'positive' | 'negative' | 'neutral'

/** Precio de referencia del día para una venta (en el formulario de venta). */
export function RefPriceLine({ sale }: { sale: Pick<Sale, 'date' | 'productId' | 'pricePerKg' | 'currency' | 'fxRate' | 'saleType' | 'kg' | 'packLines' | 'unit' | 'unitKg'> }) {
  const { db } = useStore()
  const ref = useMemo(() => referenceFor(db, { ...sale, status: 'Entregada', pricePerKg: sale.pricePerKg || 1 } as Sale), [db, sale])
  if (!ref) return null
  const w = sale.unitKg || 1
  const has = sale.pricePerKg > 0
  return (
    <div className="sm:col-span-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-subtle border border-line px-3 py-2 text-[12.5px]">
      <LineChart className="size-3.5 text-muted" />
      <span className="text-muted">Referencia:</span>
      <span className="text-ink font-medium tabular">{fmtPrice(ref.perKg * w, sale.currency, sale.unit)} por {perUnitLabel(sale.unit)}</span>
      <span className="text-muted">· {ref.market}{ref.caliber ? ` · ${ref.caliber}` : ''} · {date(ref.date)}</span>
      {has && <Badge tone={diffTone(ref.diff)}>{diffText(ref.diff)}</Badge>}
    </div>
  )
}

/** En el detalle de la venta: precio obtenido contra el precio de referencia del día. */
export function SaleRefCard({ sale }: { sale: Sale }) {
  const { db } = useStore()
  const { closeAll } = useUI()
  const navigate = useNavigate()
  const ref: SaleRef | undefined = useMemo(() => referenceFor(db, sale), [db, sale])
  if (!ref) return null
  const w = sale.unitKg || 1
  const estimate = sale.saleType === 'Consignación' && !sale.consignment?.settledDate
  return (
    <Card className="mb-4 overflow-hidden">
      <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="text-[13.5px] font-semibold text-ink">Precio contra el mercado</h4>
          <p className="text-[12px] text-muted">{ref.market}{ref.caliber ? ` · ${ref.caliber}` : ref.averaged ? ' · promedio de calibres' : ''} · {date(ref.date)}{estimate ? ' · precio estimado (falta la liquidación)' : ''}</p>
        </div>
        <Button size="sm" variant="ghost" onClick={() => { closeAll(); navigate('/precios') }}>Ver precios</Button>
      </div>
      <div className="grid grid-cols-3 border-t border-line divide-x divide-line">
        <div className="px-4 py-3"><div className="text-[11.5px] text-muted">Obtenido</div><div className="text-[14px] font-semibold tabular text-ink">{fmtPrice(sale.pricePerKg * w, sale.currency, sale.unit)}</div><div className="text-[11px] text-faint">por {perUnitLabel(sale.unit)}</div></div>
        <div className="px-4 py-3"><div className="text-[11.5px] text-muted">Referencia</div><div className="text-[14px] font-semibold tabular text-ink">{fmtPrice(ref.perKg * w, sale.currency, sale.unit)}</div><div className="text-[11px] text-faint">por {perUnitLabel(sale.unit)}</div></div>
        <div className="px-4 py-3"><div className="text-[11.5px] text-muted">Diferencia</div><div className={cn('text-[14px] font-semibold tabular', ref.diff >= 0.03 ? 'text-positive' : ref.diff <= -0.03 ? 'text-negative' : 'text-ink')}>{signedPct(ref.diff)}</div><div className="text-[11px] text-faint tabular">{ref.amountARS >= 0 ? '+' : '−'}{formatMoney(Math.abs(ref.amountARS), 'ARS')}</div></div>
      </div>
    </Card>
  )
}
