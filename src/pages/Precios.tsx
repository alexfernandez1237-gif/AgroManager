import { useMemo, useState } from 'react'
import { LineChart as LineIcon, Plus, Settings2 } from 'lucide-react'
import { useStore } from '@/data/store'
import { productLabel } from '@/data/selectors'
import type { Currency, PriceRefs, UnitKey } from '@/data/types'
import { Badge, Button, Card, CardHeader, EmptyState, Field, Metric, Modal, PageHeader, Select, Tabs, useToast } from '@/components/ui'
import { LinesChart, SERIES } from '@/components/charts'
import { useUI } from '@/components/layout/ui-state'
import { diffText, diffTone, fmtPrice } from '@/components/forms/prices'
import { addDays, date, monthLabel, plural } from '@/lib/format'
import { kgPerUnit, WEIGHT_UNITS } from '@/lib/units'
import { cn } from '@/lib/utils'
import { ExportButtons } from '@/components/ExportButtons'
import { pricesDoc } from '@/lib/exports'
import { signedPct, DEFAULT_REFS, marketOptions, MONTH_NAMES, MONTH_SHORT, perUnitLabel, priceGroups, priceRefs, priceSeries, priceStats, salesVsReference, seasonality, sortCalibers, sortMarkets, storeGain } from '@/lib/prices'

type Range = '6m' | '1a' | '2a' | 'todo'
const RANGES: { value: Range; label: string; days?: number }[] = [{ value: '6m', label: '6 meses', days: 182 }, { value: '1a', label: '1 año', days: 365 }, { value: '2a', label: '2 años', days: 730 }, { value: 'todo', label: 'Todo' }]
const signed = signedPct
const list = (ms: number[]) => { const n = [...ms].sort((a, b) => a - b).map((m) => MONTH_NAMES[m - 1]); return n.length > 1 ? `${n.slice(0, -1).join(', ')} y ${n.at(-1)}` : n[0] ?? '' }

/** Precios de mercado: histórico, estacionalidad para decidir cuándo vender y ventas contra la referencia del día. */
export function Precios() {
  const { db, today } = useStore()
  const { open } = useUI()
  const products = useMemo(() => {
    const count = new Map<string, number>()
    for (const p of db.marketPrices) count.set(p.productId, (count.get(p.productId) ?? 0) + 1)
    return db.products.filter((p) => count.has(p.id)).sort((a, b) => (count.get(b.id) ?? 0) - (count.get(a.id) ?? 0))
  }, [db])
  const [productId, setProductId] = useState('')
  const pid = products.some((p) => p.id === productId) ? productId : products[0]?.id ?? ''
  const markets = useMemo(() => sortMarkets(db.marketPrices.filter((p) => p.productId === pid).map((p) => p.market)), [db, pid])
  const [marketSel, setMarket] = useState('')
  const refs = priceRefs(db)
  const market = markets.includes(marketSel) ? marketSel : markets.includes(refs.consignment) ? refs.consignment : markets[0] ?? ''
  const cals = useMemo(() => sortCalibers(db.marketPrices.filter((p) => p.productId === pid && p.market === market).map((p) => p.caliber)), [db, pid, market])
  const [calSel, setCal] = useState<string | null>(null)
  // Calibre para los indicadores y la estacionalidad: el elegido, el calibre 3 o el que haya.
  const cal = calSel !== null && (calSel === '*' || cals.includes(calSel)) ? calSel : '*'
  const focusCal = cal !== '*' ? cal : cals.includes('Calibre 3') ? 'Calibre 3' : cals.length === 1 ? cals[0] : undefined
  const lastOf = useMemo(() => [...db.marketPrices].filter((p) => p.productId === pid && p.market === market).sort((a, b) => b.date.localeCompare(a.date))[0], [db, pid, market])
  const [unitSel, setUnit] = useState<UnitKey | ''>('')
  const unit: UnitKey = unitSel || lastOf?.unit || 'kg'
  const [curSel, setCur] = useState<Currency | ''>('')
  const cur: Currency = curSel || lastOf?.currency || 'ARS'
  const w = kgPerUnit(unit, db.settings.units) ?? 1
  const [range, setRange] = useState<Range>('1a')
  const [by, setBy] = useState<'caliber' | 'market'>('caliber')
  const [showAll, setShowAll] = useState(false)
  const [allSales, setAllSales] = useState(false)
  const [refsOpen, setRefsOpen] = useState(false)

  const filter = { productId: pid, market, caliber: focusCal }
  const stats = useMemo(() => priceStats(db, filter, today, cur, w), [db, pid, market, focusCal, today, cur, w]) // eslint-disable-line react-hooks/exhaustive-deps
  const season = useMemo(() => seasonality(db, filter), [db, pid, market, focusCal]) // eslint-disable-line react-hooks/exhaustive-deps
  const from = RANGES.find((r) => r.value === range)!.days ? addDays(today, -RANGES.find((r) => r.value === range)!.days!) : undefined
  const series = useMemo(() => by === 'caliber'
    ? priceSeries(db, { productId: pid, market, caliber: cal === '*' ? undefined : cal }, 'caliber', { from, to: today, currency: cur, unitKg: w })
    : priceSeries(db, { productId: pid, caliber: focusCal }, 'market', { from, to: today, currency: cur, unitKg: w }), [db, pid, market, cal, focusCal, by, from, today, cur, w])
  const vs = useMemo(() => salesVsReference(db, addDays(today, -90), today, pid), [db, today, pid])
  const groups = useMemo(() => priceGroups(db), [db])
  const fmt = (n: number) => fmtPrice(n, cur, unit)
  const unitL = perUnitLabel(unit)
  const add = <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind: 'price' })}>Cargar precios</Button>

  if (!db.marketPrices.length) {
    return (
      <div>
        <PageHeader eyebrow={<><LineIcon className="size-3.5" /> Gestión</>} title="Precios de mercado" description="Precio del día por mercado, calibre y unidad. Histórico, estacionalidad y comparación de cada venta contra la referencia." actions={add} />
        <Card><div className="py-8"><EmptyState icon={<LineIcon />} title="Todavía no hay precios cargados" description="Cargá el precio del día del Mercado Central, de la zona o de exportación. Con unos meses de datos vas a ver la estacionalidad y si vendiste arriba o abajo del mercado." action={add} /></div></Card>
      </div>
    )
  }

  const best = season.high, worst = season.low
  const gain = best && worst ? storeGain(season, worst.month, best.month) : undefined
  const maxIdx = Math.max(...season.months.map((m) => m.index ?? 0), 100)
  const minIdx = Math.min(...season.months.map((m) => m.index ?? 100), 100)
  const salesRows = vs.rows.filter((r) => r.ref)
  const shownSales = allSales ? salesRows : salesRows.slice(0, 8)
  const shownGroups = showAll ? groups.slice(0, 120) : groups.slice(0, 12)

  return (
    <div>
      <PageHeader eyebrow={<><LineIcon className="size-3.5" /> Gestión</>} title="Precios de mercado"
        description="Precio del día por mercado, calibre y unidad. Histórico, estacionalidad para decidir cuándo vender y cada venta contra la referencia del día." actions={<><ExportButtons size="md" build={() => pricesDoc(db, today, pid, from)} />{add}</>} />

      <div className="grid grid-cols-2 lg:flex lg:flex-wrap gap-2 mb-4">
        <Select aria-label="Producto" className="lg:w-auto" value={pid} onChange={(e) => { setProductId(e.target.value); setCal(null); setMarket('') }}>
          {products.map((p) => <option key={p.id} value={p.id}>{productLabel(p)}</option>)}
        </Select>
        <div className="col-span-2 order-1 lg:order-none">
        <Select aria-label="Mercado" className="lg:w-auto" value={market} onChange={(e) => { setMarket(e.target.value); setCal(null); setUnit(''); setCur('') }}>
          {markets.map((m) => <option key={m} value={m}>{m}</option>)}
        </Select>
        </div>
        <Select aria-label="Calibre" className="lg:w-auto" value={cal} onChange={(e) => setCal(e.target.value)}>
          <option value="*">Todos los calibres</option>
          {cals.filter(Boolean).map((c) => <option key={c} value={c}>{c}</option>)}
        </Select>
        <div className="col-span-2 lg:col-auto flex gap-2 order-2 lg:order-none">
          <div className="flex-1 min-w-0 lg:flex-none"><Select aria-label="Unidad" value={unit} onChange={(e) => setUnit(e.target.value as UnitKey)}>
            {WEIGHT_UNITS.map((u) => <option key={u.key} value={u.key}>Por {perUnitLabel(u.key)}</option>)}
          </Select></div>
          <Select aria-label="Moneda" className="w-[92px] shrink-0" value={cur} onChange={(e) => setCur(e.target.value as Currency)}>
            <option value="ARS">Pesos</option><option value="USD">Dólares</option>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <Metric label={`Último precio${focusCal ? ` · ${focusCal}` : ''}`} value={stats ? fmt(stats.last) : '—'} sub={stats ? `por ${unitL} · ${date(stats.lastDay)}` : 'sin datos'} tone={stats && stats.daysOld > 7 ? 'warning' : undefined} />
        <Metric label="Contra hace 30 días" value={stats?.change !== undefined ? signed(stats.change) : '—'} sub={stats?.prev !== undefined ? `antes ${fmt(stats.prev)}` : 'sin precio de hace un mes'} tone={stats?.change !== undefined ? (stats.change >= 0.03 ? 'positive' : stats.change <= -0.03 ? 'negative' : undefined) : undefined} />
        <Metric label="Contra el promedio del año" value={stats ? signed(stats.vsAvg) : '—'} sub={stats ? `promedio ${fmt(stats.avg)}` : undefined} tone={stats ? (stats.vsAvg >= 0.05 ? 'positive' : stats.vsAvg <= -0.05 ? 'negative' : undefined) : undefined} />
        <Metric label="Tus ventas (90 días)" value={vs.diff !== undefined ? signed(vs.diff) : '—'} sub={vs.withRef ? `${plural(vs.withRef, 'venta', 'ventas')} contra la referencia` : 'sin ventas con referencia'} tone={vs.diff !== undefined ? (vs.diff >= 0.02 ? 'positive' : vs.diff <= -0.02 ? 'negative' : undefined) : undefined} />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1.5fr_1fr] items-start mb-5">
        <Card>
          <CardHeader title="Histórico" subtitle={`${by === 'caliber' ? market : `Mercados${focusCal ? ` · ${focusCal}` : ''}`} · por ${unitL} · en ${cur === 'USD' ? 'dólares' : 'pesos'}`}
            actions={<Tabs value={by} onChange={setBy} items={[{ value: 'caliber', label: 'Calibres' }, { value: 'market', label: 'Mercados' }]} />} />
          <div className="px-5 pb-2"><Tabs value={range} onChange={setRange} items={RANGES.map((r) => ({ value: r.value, label: r.label }))} /></div>
          <div className="px-2 pb-3">
            {series.rows.length > 1 ? (
              <LinesChart data={series.rows} xKey="date" xFormat={(d) => (range === '6m' ? date(d).slice(0, 5) : monthLabel(d.slice(0, 7)))} yFormat={(n) => (cur === 'USD' ? n.toLocaleString('es-AR', { maximumFractionDigits: 2 }) : n >= 1000 ? `${(n / 1000).toLocaleString('es-AR', { maximumFractionDigits: 1 })} mil` : n.toLocaleString('es-AR', { maximumFractionDigits: 0 }))} valueFormat={fmt}
                series={series.keys.slice(0, 6).map((k, i) => ({ key: k, label: k, color: SERIES[i] }))} height={280} minTickGap={36} labelFormat={(d) => date(d)} />
            ) : <p className="px-3 py-10 text-center text-[13px] text-muted">Hacen falta al menos dos fechas con precio en este período.</p>}
          </div>
        </Card>

        <Card padded>
          <h2 className="text-[14px] font-semibold text-ink">Estacionalidad</h2>
          <p className="text-[12px] text-muted mb-3">{market}{focusCal ? ` · ${focusCal}` : ''} · cuánto vale cada mes contra el promedio (100), en dólares para sacar la inflación</p>
          {season.enough ? (
            <>
              <div className="flex items-end gap-[3px] h-[150px]" role="img" aria-label="Índice de estacionalidad por mes">
                {season.months.map((m) => {
                  const v = m.index ?? 0
                  const h = m.index === null ? 0 : 12 + ((v - minIdx) / Math.max(1, maxIdx - minIdx)) * 88
                  const hi = season.best.includes(m.month), lo = season.worst.includes(m.month)
                  return (
                    <div key={m.month} className="flex-1 flex flex-col items-center justify-end h-full min-w-0" title={m.index === null ? `${MONTH_NAMES[m.month - 1]}: sin datos` : `${MONTH_NAMES[m.month - 1]}: ${Math.round(v)} (${signed(v / 100 - 1)} contra el promedio)`}>
                      <span className={cn('text-[10px] tabular mb-0.5', hi ? 'text-positive font-semibold' : lo ? 'text-negative' : 'text-faint')}>{m.index === null ? '' : Math.round(v)}</span>
                      <div className={cn('w-full rounded-t-[4px]', hi ? 'bg-positive' : lo ? 'bg-negative/70' : 'bg-ink/15')} style={{ height: `${h}%` }} />
                    </div>
                  )
                })}
              </div>
              <div className="flex gap-[3px] mt-1 border-t border-line pt-1">{MONTH_SHORT.map((m) => <span key={m} className="flex-1 text-center text-[10.5px] text-muted min-w-0">{m}</span>)}</div>
              <div className="mt-3 flex flex-col gap-1.5 text-[12.5px]">
                {best && <div><span className="text-positive font-medium">Más caro:</span> <span className="text-ink-2">{list(season.best)} ({signed(best.index / 100 - 1)} en {MONTH_NAMES[best.month - 1]})</span></div>}
                {worst && <div><span className="text-negative font-medium">Más barato:</span> <span className="text-ink-2">{list(season.worst)} ({signed(worst.index / 100 - 1)} en {MONTH_NAMES[worst.month - 1]})</span></div>}
                {gain !== undefined && gain > 0 && <div className="rounded-xl bg-subtle border border-line px-3 py-2 text-ink-2 mt-1">Guardar de {MONTH_NAMES[worst!.month - 1]} a {MONTH_NAMES[best!.month - 1]} suele pagar <b className="text-ink">{signed(gain)}</b> en dólares, sin contar la merma ni el costo de guardar.</div>}
                <div className="text-[11.5px] text-faint">{season.monthsLoaded} meses con precios{season.method === 'media móvil' ? ' · contra la media móvil de 12 meses' : ' · con dos años o más el cálculo saca también la tendencia'}.</div>
              </div>
            </>
          ) : <p className="text-[13px] text-muted py-6">Hacen falta precios de al menos 8 meses distintos para ver la estacionalidad (hay {season.covered}).</p>}
        </Card>
      </div>

      <Card className="mb-5">
        <CardHeader title="Tus ventas contra la referencia" subtitle={`${productLabel(db.products.find((p) => p.id === pid))} · últimos 90 días`}
          actions={<Button size="sm" icon={<Settings2 className="size-3.5" />} onClick={() => setRefsOpen(true)}>Referencias</Button>} />
        {salesRows.length ? (
          <>
            <div className="px-5 pb-3 text-[13px] text-ink-2">
              {vs.diff !== undefined && <>En promedio vendiste <b className={cn(vs.diff >= 0 ? 'text-positive' : 'text-negative')}>{diffText(vs.diff)}</b>{diffText(vs.diff).endsWith('referencia') ? '' : ' de la referencia'}{vs.amountARS ? <> ({vs.amountARS > 0 ? '+' : '−'}{fmtPrice(Math.abs(vs.amountARS), 'ARS', 'kg')} sobre esos kilos)</> : null}. </>}
              {vs.above} {vs.above === 1 ? 'venta' : 'ventas'} arriba, {vs.below} abajo{vs.withRef - vs.above - vs.below > 0 ? ` y ${vs.withRef - vs.above - vs.below} en línea (±3 %)` : ''}{vs.without ? ` · ${vs.without} sin precio de referencia` : ''}.
                          <p className="text-[12px] text-muted mt-1">Se comparan las ventas en zona contra {refs.local}, las consignaciones contra {refs.consignment} y las exportaciones contra {refs.export}.</p>
            </div>
            <div className="hidden md:block border-t border-line">
              <table className="w-full text-[13px]">
                <thead><tr className="bg-subtle text-[12px] text-muted"><th className="text-left font-medium px-5 py-2.5">Fecha</th><th className="text-left font-medium px-3 py-2.5">Venta</th><th className="text-right font-medium px-3 py-2.5">Obtenido</th><th className="text-right font-medium px-3 py-2.5">Referencia</th><th className="text-right font-medium px-5 py-2.5">Diferencia</th></tr></thead>
                <tbody>
                  {shownSales.map(({ sale: s, ref }) => (
                    <tr key={s.id} className="border-t border-line/60 hover:bg-subtle cursor-pointer" onClick={() => open({ kind: 'view-sale', id: s.id })}>
                      <td className="px-5 py-2 tabular text-muted">{date(s.date)}</td>
                      <td className="px-3 py-2"><div className="text-ink font-medium">{s.number} · {db.clients.find((c) => c.id === s.clientId)?.name ?? '—'}</div><div className="text-[11.5px] text-muted">{s.saleType ?? 'Venta'}</div></td>
                      <td className="px-3 py-2 text-right tabular text-ink">{fmtPrice(s.pricePerKg * (s.unitKg || 1), s.currency, s.unit)}<div className="text-[11px] text-faint">por {perUnitLabel(s.unit)}</div></td>
                      <td className="px-3 py-2 text-right tabular">{fmtPrice(ref!.perKg * (s.unitKg || 1), s.currency, s.unit)}<div className="text-[11px] text-faint">{ref!.market}{ref!.caliber ? ` · ${ref!.caliber}` : ''} · {date(ref!.date).slice(0, 5)}</div></td>
                      <td className="px-5 py-2 text-right"><Badge tone={diffTone(ref!.diff)}>{signed(ref!.diff)}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="md:hidden divide-y divide-line/60 border-t border-line">
              {shownSales.map(({ sale: s, ref }) => (
                <li key={s.id}>
                  <button type="button" className="w-full text-left px-4 py-2.5 flex items-center gap-3 hover:bg-subtle cursor-pointer" onClick={() => open({ kind: 'view-sale', id: s.id })}>
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] text-ink font-medium truncate">{s.number} · {db.clients.find((c) => c.id === s.clientId)?.name ?? '—'}</div>
                      <div className="text-[11.5px] text-muted truncate">{date(s.date)} · {fmtPrice(s.pricePerKg * (s.unitKg || 1), s.currency, s.unit)} contra {fmtPrice(ref!.perKg * (s.unitKg || 1), s.currency, s.unit)} por {perUnitLabel(s.unit)}</div>
                    </div>
                    <Badge tone={diffTone(ref!.diff)}>{signed(ref!.diff)}</Badge>
                  </button>
                </li>
              ))}
            </ul>
            {salesRows.length > 8 && <div className="border-t border-line px-4 py-2"><Button size="sm" variant="ghost" onClick={() => setAllSales((x) => !x)}>{allSales ? 'Ver menos' : `Ver todas (${salesRows.length})`}</Button></div>}
          </>
        ) : <p className="px-5 pb-5 text-[13px] text-muted">No hay ventas de este producto con precio de referencia en los últimos 90 días.</p>}
      </Card>

      <Card>
        <CardHeader title="Precios cargados" subtitle={`${plural(groups.length, 'día', 'días')} de mercado`} />
        <ul className="divide-y divide-line/60 border-t border-line">
          {shownGroups.map((g) => {
            const p = g.prices[0]
            return (
              <li key={`${g.key.date}|${g.key.market}|${g.key.productId}`}>
                <button type="button" className="w-full text-left px-5 py-2.5 flex items-center gap-3 hover:bg-subtle cursor-pointer" onClick={() => open({ kind: 'price', group: g.key })}>
                  <div className="w-[74px] shrink-0 text-[12px] text-muted tabular">{date(g.key.date)}</div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] text-ink"><span className="font-medium">{g.key.market}</span> <span className="text-muted">· {productLabel(db.products.find((x) => x.id === g.key.productId))}</span></div>
                    <div className="text-[12px] text-muted truncate">{g.prices.map((x) => `${x.caliber ? `${x.caliber.replace('Calibre ', 'C')} ` : ''}${fmtPrice(x.price, x.currency, x.unit)}`).join(' · ')} por {perUnitLabel(p.unit)}</div>
                  </div>
                </button>
              </li>
            )
          })}
        </ul>
        {groups.length > 12 && <div className="border-t border-line px-4 py-2"><Button size="sm" variant="ghost" onClick={() => setShowAll((x) => !x)}>{showAll ? 'Ver menos' : `Ver más (${Math.min(groups.length, 120)} de ${groups.length})`}</Button></div>}
      </Card>
      <p className="text-[11.5px] text-faint mt-3">Los precios se cargan a mano. La estacionalidad se calcula en dólares por kilo con el tipo de cambio de cada día. Una venta se compara con el precio del mismo día o el último de la semana anterior.</p>
      {refsOpen && <RefsModal onClose={() => setRefsOpen(false)} />}
    </div>
  )
}

/** Contra qué mercado comparar cada tipo de venta. */
function RefsModal({ onClose }: { onClose: () => void }) {
  const { db, transact } = useStore()
  const toast = useToast()
  const [r, setR] = useState<PriceRefs>(priceRefs(db))
  const opts = marketOptions(db)
  const row = (k: keyof PriceRefs, label: string, hint: string) => (
    <Field label={label} hint={hint}>
      <Select value={r[k]} onChange={(e) => setR({ ...r, [k]: e.target.value })}>{opts.map((m) => <option key={m} value={m}>{m}</option>)}</Select>
    </Field>
  )
  return (
    <Modal open onClose={onClose} size="sm" title="Mercados de referencia" description="Contra qué precio se compara cada venta. Si ese mercado no tiene precio en la semana, se usa el de las ventas en zona."
      footer={<><Button variant="ghost" className="mr-auto" onClick={() => setR(DEFAULT_REFS)}>Volver a los de siempre</Button><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={() => { transact((d) => { d.settings.priceRefs = r }); toast({ tone: 'success', title: 'Referencias guardadas' }); onClose() }}>Guardar</Button></>}>
      <div className="flex flex-col gap-3">
        {row('local', 'Ventas en el campo o el galpón', 'Contado y cuenta corriente')}
        {row('consignment', 'Consignaciones', 'Lo que vende el puesto del mercado')}
        {row('export', 'Exportaciones', 'Precio FOB en dólares')}
      </div>
    </Modal>
  )
}
