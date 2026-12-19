import { useMemo, useState } from 'react'
import { ExportButtons } from '@/components/ExportButtons'
import { campaignResultDoc } from '@/lib/exports'
import { useSearchParams } from 'react-router-dom'
import { AlertTriangle, Calculator } from 'lucide-react'
import { useStore } from '@/data/store'
import { latestRate, productLabel, stockByProduct, stockLevels } from '@/data/selectors'
import type { Currency, Product, UnitKey } from '@/data/types'
import { Badge, Button, Card, CardHeader, Checkbox, Field, Metric, NumberInput, PageHeader, Select, StackBar, Tabs, useToast } from '@/components/ui'
import { BarsChart, EXPENSE, HBarList, INCOME, Legend, SERIES } from '@/components/charts'
import { activityPnL, adminShare, around, breakevenPrice, breakevenYield, cashProjection, COST_GROUPS, groupResults, lotResults, marginGrid, pick, sellSim, storeSim, storeSimDefaults, type GroupResult, type LotResult, type Money } from '@/lib/analysis'
import { MONTH_NAMES, perUnitLabel, signedPct, fmtPct } from '@/lib/prices'
import { addDays, monthLabel, number, plural } from '@/lib/format'
import { kgPerUnit, unitInfo, WEIGHT_UNITS } from '@/lib/units'
import { cn } from '@/lib/utils'

type Tab = 'costos' | 'equilibrio' | 'simulador' | 'flujo' | 'general'
const TABS: { value: Tab; label: string }[] = [
  { value: 'costos', label: 'Costos y márgenes' }, { value: 'equilibrio', label: 'Punto de equilibrio' }, { value: 'simulador', label: 'Simulador' },
  { value: 'flujo', label: 'Flujo de caja' }, { value: 'general', label: 'Establecimiento' },
]
/** Importe en la moneda elegida, sin decimales. */
const fm = (n: number | undefined, c: Currency) => (n === undefined || !isFinite(n) ? '—' : `${n < 0 ? '−' : ''}${c === 'USD' ? 'US$ ' : '$ '}${Math.round(Math.abs(n)).toLocaleString('es-AR')}`)
/** Precio unitario (con decimales cuando hace falta). */
const fu = (n: number | undefined, c: Currency) => {
  if (n === undefined || !isFinite(n)) return '—'
  const d = c === 'USD' ? (Math.abs(n) < 10 ? 3 : 0) : Math.abs(n) < 100 ? 2 : 0
  return `${n < 0 ? '−' : ''}${c === 'USD' ? 'US$ ' : '$ '}${Math.abs(n).toLocaleString('es-AR', { minimumFractionDigits: d ? 2 : 0, maximumFractionDigits: d })}`
}
const short = (n: number, c: Currency) => {
  const a = Math.abs(n), s = n < 0 ? '−' : '', p = c === 'USD' ? 'US$\u00a0' : '$\u00a0'
  return a >= 1e9 ? `${s}${p}${(a / 1e9).toLocaleString('es-AR', { maximumFractionDigits: 1 })}\u00a0mil\u00a0M` : a >= 1e6 ? `${s}${p}${(a / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })}\u00a0M` : `${s}${p}${Math.round(a).toLocaleString('es-AR')}`
}
const GROUP_COLOR = [SERIES[0], SERIES[1], SERIES[2], SERIES[3]]
/** Unidad con la que se suele pensar el precio de cada cultivo. */
const unitFor = (p?: Product): UnitKey => (p?.crop === 'Cereal' || p?.crop === 'Oleaginosa' || p?.crop === 'Forrajera' ? 't' : 'bolsa25')
/** Redondea un importe por unidad: con centavos solo si es chico. */
const r2 = (n: number) => (Math.abs(n) < 100 ? Math.round(n * 100) / 100 : Math.round(n))
const unitPlural = (u: UnitKey) => (u === 't' ? 'toneladas' : unitInfo(u).plural)

/** Finanzas y análisis: costos y márgenes, punto de equilibrio, simuladores, flujo de caja proyectado e ingresos y egresos del establecimiento. */
export function Analisis() {
  const [params, setParams] = useSearchParams()
  const tab = (TABS.some((t) => t.value === params.get('tab')) ? params.get('tab') : 'costos') as Tab
  return (
    <div>
      <PageHeader eyebrow={<><Calculator className="size-3.5" /> Gestión</>} title="Análisis"
        description="Costo por hectárea y por kilo, margen en pesos y en dólares, punto de equilibrio, simuladores de venta y flujo de caja de los próximos meses." />
      <Tabs className="mb-5" value={tab} onChange={(t) => setParams({ tab: t }, { replace: true })} items={TABS} />
      {tab === 'costos' && <Costs />}
      {tab === 'equilibrio' && <Breakeven />}
      {tab === 'simulador' && <Simulator />}
      {tab === 'flujo' && <CashFlow />}
      {tab === 'general' && <General />}
    </div>
  )
}

function useCampaign() {
  const { db } = useStore()
  const def = db.campaigns.find((c) => c.status === 'En curso')?.id ?? [...db.campaigns].sort((a, b) => b.startDate.localeCompare(a.startDate))[0]?.id ?? ''
  const [cid, setCid] = useState(def)
  return [db.campaigns.some((c) => c.id === cid) ? cid : def, setCid] as const
}
function CurrencySelect({ value, onChange }: { value: Currency; onChange: (c: Currency) => void }) {
  return <Select aria-label="Moneda" value={value} onChange={(e) => onChange(e.target.value as Currency)}><option value="ARS">En pesos</option><option value="USD">En dólares</option></Select>
}
function UnitSelect({ value, onChange }: { value: UnitKey; onChange: (u: UnitKey) => void }) {
  return <Select aria-label="Unidad" value={value} onChange={(e) => onChange(e.target.value as UnitKey)}>{WEIGHT_UNITS.map((u) => <option key={u.key} value={u.key}>Por {perUnitLabel(u.key)}</option>)}</Select>
}

// ───────────────────────── Costos y márgenes ─────────────────────────
function Costs() {
  const { db, today, transact } = useStore()
  const toast = useToast()
  const [cid, setCid] = useCampaign()
  const [cur, setCur] = useState<Currency>('ARS')
  const [unit, setUnit] = useState<UnitKey>('bolsa25')
  const [by, setBy] = useState<'lote' | 'cultivo' | 'campo'>('lote')
  const [share, setShare] = useState<number | ''>(Math.round(adminShare(db) * 100))
  const rows = useMemo(() => lotResults(db, today, cid), [db, today, cid])
  const all = useMemo(() => lotResults(db, today), [db, today])
  const w = kgPerUnit(unit, db.settings.units) ?? 1
  const tot = groupResults(rows, () => ({ key: 'all', label: 'Total' }))[0]
  const list: (LotResult | GroupResult)[] = by === 'lote' ? rows : groupResults(rows, (r) => (by === 'cultivo' ? { key: r.crop, label: r.crop } : { key: r.field, label: r.field }))
  const camps = groupResults(all, (r) => ({ key: r.lot.campaignId, label: r.campaign })).sort((a, b) => a.label.localeCompare(b.label))
  const cats = new Map<string, number>()
  for (const r of rows) for (const [k, v] of r.byCategory) cats.set(k, (cats.get(k) ?? 0) + v)
  const p = (m: Money | undefined) => pick(m, cur)
  const label = (r: LotResult | GroupResult) => ('lot' in r ? `${r.field} · ${r.lot.name}` : r.label)
  const sub = (r: LotResult | GroupResult) => ('lot' in r ? r.product : `${r.lots.length} ${r.lots.length === 1 ? 'lote' : 'lotes'}`)
  const yieldHa = (r: LotResult | GroupResult) => (r.ha ? r.kg / r.ha : 0)
  const price = (r: LotResult | GroupResult) => ('lot' in r ? (r.price ? (cur === 'USD' ? r.price.usd : r.price.ars) : undefined) : r.revenue && r.kg ? p(r.revenue)! / r.kg : undefined)
  const be = (r: LotResult | GroupResult) => { const pr = price(r); return pr && r.ha ? p(r.cost)! / r.ha / pr : undefined }
  const estimated = rows.some((r) => r.estimated)
  const running = db.campaigns.find((c) => c.id === cid)?.status === 'En curso'
  if (!rows.length) return <Card padded><p className="text-[13px] text-muted">Esta campaña no tiene lotes sembrados.</p></Card>
  return (
    <>
      <div className="grid grid-cols-2 lg:flex gap-2 mb-4">
        <Select aria-label="Campaña" value={cid} onChange={(e) => setCid(e.target.value)}>{db.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <CurrencySelect value={cur} onChange={setCur} />
        <UnitSelect value={unit} onChange={setUnit} />
        <div className="flex gap-2 lg:order-last lg:ml-auto"><ExportButtons size="md" build={() => campaignResultDoc(db, today, cid)} /></div>
        <Tabs className="max-lg:col-span-2 max-lg:w-fit" value={by} onChange={setBy} items={[{ value: 'lote', label: 'Lotes' }, { value: 'cultivo', label: 'Cultivos' }, { value: 'campo', label: 'Campos' }]} />
      </div>
      {running && <p className="mb-3 text-[12.5px] text-muted">Campaña en curso: los costos son los cargados hasta hoy y los lotes sin cosechar van con el rinde esperado. El margen va a bajar a medida que se carguen los gastos que faltan.</p>}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <Metric label="Costo total" value={short(p(tot.cost)!, cur)} sub={`${number(tot.ha)} ha · ${fm(p(tot.costHa), cur)}/ha`} />
        <Metric label={`Costo por ${unit === 'kg' ? 'kilo' : unit === 't' ? 'tonelada' : unit === 'bigbag' ? 'big bag' : 'bolsa'}`} value={fu(p(tot.costKg)! * w, cur)} sub={`${number(Math.round(tot.kg / 1000))} t${tot.estimated ? ', con rindes esperados' : ' cosechadas'}`} />
        <Metric label="Ingreso estimado" value={tot.revenue ? short(p(tot.revenue)!, cur) : '—'} sub={tot.revenue ? 'kilos × precio' : 'falta algún precio'} />
        <Metric label="Margen bruto" value={tot.margin ? short(p(tot.margin)!, cur) : '—'} sub={tot.marginHa ? `${fm(p(tot.marginHa), cur)}/ha` : undefined} tone={tot.margin ? (tot.margin.ars >= 0 ? 'positive' : 'negative') : undefined} />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1fr_1.4fr] items-start mb-5">
        <Card padded>
          <h2 className="text-[14px] font-semibold text-ink mb-3">De qué está hecho el costo</h2>
          <StackBar segments={COST_GROUPS.map((g, i) => ({ label: g, value: Math.max(0, p(tot.groups[g])!), color: GROUP_COLOR[i] }))} format={(n) => short(n, cur)} columns={1} />
          <div className="mt-4 text-[12px] text-muted mb-2">Rubros principales (en pesos)</div>
          <HBarList items={[...cats].sort((a, b) => b[1] - a[1]).slice(0, 7).map(([k, v]) => ({ key: k, label: k, value: v }))} format={(n) => short(n, 'ARS')} />
        </Card>
        <Card padded>
          <h2 className="text-[14px] font-semibold text-ink">Cómo se calcula</h2>
          <ul className="mt-2 text-[12.5px] text-ink-2 flex flex-col gap-1.5 list-disc pl-4">
            <li><b>Directos</b>: gastos imputados al lote, insumos usados (a costo promedio), labores contratadas, jornales y sueldos de la campaña.</li>
            <li><b>Arrendamiento</b>: lo pactado en el contrato, repartido entre los lotes sembrados en esa tierra. En especie o a porcentaje, valuado al precio esperado.</li>
            <li><b>Canon de riego</b>: las cuotas que vencen en la campaña, entre los lotes del campo.</li>
            <li><b>Indirectos</b>: gastos de producción sin lote y una parte de la administración, por hectárea.</li>
            <li>Los dólares salen del tipo de cambio de la fecha de cada gasto. El precio es el de lo vendido de esa cosecha (neto de gastos de venta) o, si todavía no se vendió, el promedio del mercado de los últimos 12 meses.</li>
          </ul>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <Field label="Administración que va a los lotes" className="w-[240px]"><NumberInput value={share} onChange={setShare} suffix="%" /></Field>
            <Button size="sm" onClick={() => { const v = Math.min(100, Math.max(0, Number(share) || 0)); transact((d) => { d.settings.costing = { adminShare: v } }); setShare(v); toast({ tone: 'success', title: 'Prorrateo actualizado', description: `${v} % de la administración va a los lotes` }) }}>Aplicar</Button>
          </div>
        </Card>
      </div>

      <Card className="mb-5">
        <CardHeader title={by === 'lote' ? 'Por lote' : by === 'cultivo' ? 'Por cultivo' : 'Por campo'} subtitle={`${db.campaigns.find((c) => c.id === cid)?.name ?? ''} · precios por ${perUnitLabel(unit)}${estimated ? ' · * rinde esperado (sin cosecha todavía)' : ''}`} />
        <div className="hidden lg:block overflow-x-auto border-t border-line">
          <table className="w-full text-[13px]">
            <thead><tr className="bg-subtle text-[12px] text-muted">
              {[by === 'lote' ? 'Lote' : by === 'cultivo' ? 'Cultivo' : 'Campo', 'Sup.', 'Costo/ha', 'Rinde', `Costo/${unit === 'kg' ? 'kg' : 'u.'}`, `Precio/${unit === 'kg' ? 'kg' : 'u.'}`, 'Margen', 'Margen/ha', 'Equilibrio'].map((h, i) => <th key={i} className={cn('font-medium px-3 py-2.5 whitespace-nowrap', i === 0 ? 'text-left px-5' : 'text-right')}>{h}</th>)}
            </tr></thead>
            <tbody>
              {list.map((r) => {
                const m = p(r.margin)
                const pr = price(r)
                const b = be(r)
                return (
                  <tr key={'lot' in r ? r.lot.id : r.key} className="border-t border-line/60">
                    <td className="px-5 py-2"><div className="text-ink font-medium">{label(r)}</div><div className="text-[11.5px] text-muted">{sub(r)}</div></td>
                    <td className="px-3 py-2 text-right tabular">{number(r.ha)} ha</td>
                    <td className="px-3 py-2 text-right tabular">{fm(p(r.costHa), cur)}</td>
                    <td className="px-3 py-2 text-right tabular whitespace-nowrap">{number(Math.round(yieldHa(r)))} kg{r.estimated ? '*' : ''}</td>
                    <td className="px-3 py-2 text-right tabular">{fu(p(r.costKg)! * w, cur)}</td>
                    <td className="px-3 py-2 text-right tabular">{pr !== undefined ? fu(pr * w, cur) : '—'}{'lot' in r && r.price && <div className="text-[10.5px] text-faint">{r.price.source === 'ventas' ? 'vendido' : r.price.source === 'mercado' ? 'mercado' : 'promedio'}</div>}</td>
                    <td className={cn('px-3 py-2 text-right tabular font-medium', m === undefined ? 'text-muted' : m >= 0 ? 'text-positive' : 'text-negative')}>{m === undefined ? '—' : short(m, cur)}</td>
                    <td className="px-3 py-2 text-right tabular">{fm(p(r.marginHa), cur)}</td>
                    <td className="px-3 py-2 text-right tabular whitespace-nowrap">{b !== undefined ? <span className={cn(b > yieldHa(r) && 'text-negative')}>{number(Math.round(b))} kg/ha</span> : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <ul className="lg:hidden divide-y divide-line/60 border-t border-line">
          {list.map((r) => {
            const m = p(r.margin)
            return (
              <li key={'lot' in r ? r.lot.id : r.key} className="px-4 py-3">
                <div className="flex items-start gap-3">
                  <div className="flex-1 min-w-0"><div className="text-[13.5px] text-ink font-medium truncate">{label(r)}</div><div className="text-[12px] text-muted truncate">{sub(r)} · {number(r.ha)} ha · {number(Math.round(yieldHa(r)))} kg/ha{r.estimated ? '*' : ''}</div></div>
                  <div className={cn('text-[13.5px] font-semibold tabular', m === undefined ? 'text-muted' : m >= 0 ? 'text-positive' : 'text-negative')}>{m === undefined ? '—' : short(m, cur)}</div>
                </div>
                <div className="mt-1.5 grid grid-cols-3 gap-2 text-[11.5px] text-muted">
                  <div>Costo/ha<div className="text-ink tabular">{fm(p(r.costHa), cur)}</div></div>
                  <div>Costo/{unit === 'kg' ? 'kg' : 'u.'}<div className="text-ink tabular">{fu(p(r.costKg)! * w, cur)}</div></div>
                  <div>Equilibrio<div className="text-ink tabular">{be(r) !== undefined ? `${number(Math.round(be(r)!))} kg/ha` : '—'}</div></div>
                </div>
              </li>
            )
          })}
        </ul>
      </Card>

      {camps.length > 1 && (
        <Card>
          <CardHeader title="Campaña contra campaña" subtitle="En dólares se ve sin la inflación" />
          <div className="overflow-x-auto border-t border-line">
            <table className="w-full text-[13px]">
              <thead><tr className="bg-subtle text-[12px] text-muted">{['Campaña', 'Sup.', 'Costo/ha', 'Costo/ha US$', 'Margen', 'Margen US$'].map((h, i) => <th key={h} className={cn('font-medium px-3 py-2.5 whitespace-nowrap', i === 0 ? 'text-left px-5' : 'text-right')}>{h}</th>)}</tr></thead>
              <tbody>{camps.map((g) => (
                <tr key={g.key} className="border-t border-line/60">
                  <td className="px-5 py-2 text-ink font-medium whitespace-nowrap">{g.label}{g.estimated && <span className="text-muted font-normal"> *</span>}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap">{number(g.ha)} ha</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap">{fm(g.costHa.ars, 'ARS')}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap">{fm(g.costHa.usd, 'USD')}</td>
                  <td className={cn('px-3 py-2 text-right tabular whitespace-nowrap', g.margin && (g.margin.ars >= 0 ? 'text-positive' : 'text-negative'))}>{g.margin ? short(g.margin.ars, 'ARS') : '—'}</td>
                  <td className={cn('px-3 py-2 text-right tabular whitespace-nowrap', g.margin && (g.margin.usd >= 0 ? 'text-positive' : 'text-negative'))}>{g.margin ? short(g.margin.usd, 'USD') : '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  )
}

// ───────────────────────── Punto de equilibrio ─────────────────────────
function Breakeven() {
  const { db, today } = useStore()
  const [cid, setCid] = useCampaign()
  const rows = useMemo(() => lotResults(db, today, cid), [db, today, cid])
  const crops = groupResults(rows, (r) => ({ key: r.lot.productId, label: r.product }))
  const options = [...crops.map((g) => ({ key: `c:${g.key}`, pid: g.key, label: `${g.label} (todos los lotes)`, ha: g.ha, cost: g.cost.ars, kg: g.kg, price: g.revenue && g.kg ? g.revenue.ars / g.kg : undefined })),
    ...rows.map((r) => ({ key: `l:${r.lot.id}`, pid: r.lot.productId, label: `${r.field} · ${r.lot.name} — ${r.product}`, ha: r.ha, cost: r.cost.ars, kg: r.kg, price: r.price?.ars }))]
  const [sel, setSel] = useState('')
  const o = options.find((x) => x.key === sel) ?? options[0]
  const [unit, setUnit] = useState<UnitKey>(() => unitFor(db.products.find((x) => x.id === o?.pid)))
  const w = kgPerUnit(unit, db.settings.units) ?? 1
  const [costHa, setCostHa] = useState<number | ''>('')
  const [price, setPrice] = useState<number | ''>('')
  const [yld, setYld] = useState<number | ''>('')
  const [sales, setSales] = useState<number | ''>('')
  const load = (k: string) => { setSel(k); setCostHa(''); setPrice(''); setYld(''); const x = options.find((y) => y.key === k); if (x) setUnit(unitFor(db.products.find((p) => p.id === x.pid))) }
  if (!o) return <Card padded><p className="text-[13px] text-muted">Esta campaña no tiene lotes sembrados.</p></Card>
  const cHa = costHa === '' ? Math.round(o.ha ? o.cost / o.ha : 0) : Number(costHa)
  const pKg = price === '' ? (o.price ?? 0) : Number(price) / w
  const yHa = yld === '' ? Math.round(o.ha ? o.kg / o.ha : 0) : Number(yld)
  const sKg = Number(sales) || 0
  const needY = breakevenYield(cHa, pKg, sKg)
  const needP = breakevenPrice(cHa, yHa, sKg)
  const marginHa = yHa * (pKg - sKg) - cHa
  const prices = around(pKg * w, 0.15, w >= 20 ? 100 : 1)
  const yields = around(yHa, 0.15, 500)
  const grid = marginGrid(cHa, sKg, prices.map((x) => x / w), yields)
  return (
    <>
      <div className="grid sm:grid-cols-2 lg:flex gap-2 mb-4">
        <Select aria-label="Campaña" value={cid} onChange={(e) => { setCid(e.target.value); load('') }}>{db.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <Select aria-label="Cultivo o lote" value={o.key} onChange={(e) => load(e.target.value)}>{options.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</Select>
        <UnitSelect value={unit} onChange={setUnit} />
      </div>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1fr_1.3fr] items-start">
        <Card padded>
          <h2 className="text-[14px] font-semibold text-ink mb-3">Datos</h2>
          <div className="grid sm:grid-cols-2 gap-x-4 gap-y-3">
            <Field label="Costo por hectárea" hint={`Del análisis: ${fm(o.ha ? o.cost / o.ha : 0, 'ARS')}`}><NumberInput value={costHa === '' ? cHa : costHa} onChange={setCostHa} prefix="$" /></Field>
            <Field label={`Precio por ${perUnitLabel(unit)}`} hint={o.price ? `Esperado: ${fu(o.price * w, 'ARS')}` : 'Sin precio: cargalo'}><NumberInput value={price === '' ? r2(pKg * w) : price} onChange={setPrice} prefix="$" /></Field>
            <Field label="Rinde (kg/ha)" hint={`Del lote: ${number(Math.round(o.ha ? o.kg / o.ha : 0))} kg/ha`}><NumberInput value={yld === '' ? yHa : yld} onChange={setYld} suffix="kg/ha" /></Field>
            <Field label="Gastos de venta por kg" hint="Flete, comisión, bolsa (los que no están en el costo)"><NumberInput value={sales} onChange={setSales} prefix="$" /></Field>
          </div>
          <div className="mt-4 grid gap-2">
            <div className="rounded-xl border border-line bg-subtle px-4 py-3">
              <div className="text-[12px] text-muted">Rinde necesario a {fu(pKg * w, 'ARS')} por {perUnitLabel(unit)}</div>
              <div className="text-[20px] font-semibold text-ink tabular">{isFinite(needY) ? `${number(Math.round(needY))} kg/ha` : 'No se cubre: el precio no paga los gastos de venta'}</div>
              {isFinite(needY) && w > 1 && <div className="text-[12px] text-muted">{number(Math.round(needY / w))} {unitPlural(unit)} por ha{yHa ? ` · ${needY <= yHa ? `con ${number(yHa)} kg/ha sobra ${fmtPct(yHa / needY - 1)}` : `con ${number(yHa)} kg/ha falta ${fmtPct(needY / yHa - 1)}`}` : ''}</div>}
            </div>
            <div className="rounded-xl border border-line bg-subtle px-4 py-3">
              <div className="text-[12px] text-muted">Precio necesario con {number(yHa)} kg/ha</div>
              <div className="text-[20px] font-semibold text-ink tabular">{isFinite(needP) ? `${fu(needP * w, 'ARS')} por ${perUnitLabel(unit)}` : '—'}</div>
              {isFinite(needP) && pKg > 0 && <div className="text-[12px] text-muted">{pKg >= needP ? `a ${fu(pKg * w, 'ARS')} sobra ${fmtPct(pKg / needP - 1)}` : `a ${fu(pKg * w, 'ARS')} falta ${fmtPct(needP / pKg - 1)}`}</div>}
            </div>
            <div className={cn('rounded-xl px-4 py-3 text-[13px]', marginHa >= 0 ? 'bg-positive-soft text-positive' : 'bg-negative-soft text-negative')}>Con esos datos el margen es <b>{fm(marginHa, 'ARS')} por ha</b> ({short(marginHa * o.ha, 'ARS')} en {number(o.ha)} ha).</div>
          </div>
        </Card>
        <Card>
          <CardHeader title="Margen por hectárea según precio y rinde" subtitle={`Precio por ${perUnitLabel(unit)} en las columnas, rinde en las filas`} />
          <div className="overflow-x-auto border-t border-line">
            <table className="w-full text-[12.5px]">
              <thead><tr className="bg-subtle text-muted"><th className="px-3 py-2 text-left font-medium">kg/ha</th>{prices.map((x) => <th key={x} className="px-2 py-2 text-right font-medium tabular whitespace-nowrap">{fu(x, 'ARS')}</th>)}</tr></thead>
              <tbody>{grid.map((row, i) => (
                <tr key={yields[i]} className="border-t border-line/60">
                  <td className="px-3 py-2 tabular text-ink font-medium whitespace-nowrap">{number(yields[i])}</td>
                  {row.map((v, j) => <td key={j} className={cn('px-2 py-2 text-right tabular whitespace-nowrap', v >= 0 ? 'text-positive' : 'text-negative', i === 2 && j === 2 && 'font-semibold bg-subtle')}>{short(v, 'ARS').replace(/\$\s/, '')}</td>)}
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p className="px-5 py-3 text-[11.5px] text-faint">En verde se cubren los costos. El centro es el precio y el rinde de arriba; cada paso es ±15 %.</p>
        </Card>
      </div>
    </>
  )
}

// ───────────────────────── Simulador ─────────────────────────
function Simulator() {
  const { db, today } = useStore()
  const rate = latestRate(db, today) || 1
  const own = db.products.filter((p) => p.own)
  const stock = useMemo(() => stockByProduct(stockLevels(db, { asOf: today })), [db, today])
  const [pid, setPid] = useState(own[0]?.id ?? db.products[0]?.id ?? '')
  const allRes = useMemo(() => lotResults(db, today), [db, today])
  // Costo por kilo de la última cosecha de ese producto.
  const costKg = useMemo(() => {
    const done = allRes.filter((r) => r.lot.productId === pid && !r.estimated)
    const camp = [...new Set(done.map((r) => r.lot.campaignId))].map((c) => db.campaigns.find((x) => x.id === c)!).filter(Boolean).sort((a, b) => b.startDate.localeCompare(a.startDate))[0]
    const g = groupResults(done.filter((r) => r.lot.campaignId === camp?.id), () => ({ key: 'x', label: 'x' }))[0]
    return g ? { ars: g.costKg.ars, label: camp!.name } : undefined
  }, [allRes, pid, db.campaigns])
  const defs = useMemo(() => storeSimDefaults(db, pid, today), [db, pid, today])
  const refKg = defs.usdKg ? defs.usdKg * rate : undefined
  const [unit, setUnit] = useState<UnitKey>(() => unitFor(db.products.find((x) => x.id === pid)))
  const w = kgPerUnit(unit, db.settings.units) ?? 1
  const [qty, setQty] = useState<number | ''>('')
  const [price, setPrice] = useState<number | ''>('')
  const [comm, setComm] = useState<number | ''>(0)
  const [freight, setFreight] = useState<number | ''>(0)
  const [cost, setCost] = useState<number | ''>('')
  const pUnit = price === '' ? Math.round((refKg ?? 0) * w) : Number(price)
  const cKg = cost === '' ? costKg?.ars ?? 0 : Number(cost) / w
  const have = stock.get(pid) ?? 0
  const q = qty === '' ? (have > 0 ? Math.round(have / w) : 1000) : Number(qty)
  const kgs = q * w
  const s = sellSim({ kg: kgs, pricePerKg: pUnit / w, commissionPct: Number(comm) || 0, freightPerKg: (Number(freight) || 0) / w, costPerKg: cKg, refPerKg: refKg })
  // Guardar
  const [kgStore, setKgStore] = useState<number | ''>('')
  const [shrink, setShrink] = useState<number | ''>(1.5)
  const [storeCost, setStoreCost] = useState<number | ''>(5)
  const [rateM, setRateM] = useState<number | ''>(1)
  const [priceNow, setPriceNow] = useState<number | ''>('')
  const kStore = kgStore === '' ? Math.max(0, Math.round(have)) : Number(kgStore)
  const pNowKg = priceNow === '' ? refKg ?? 0 : Number(priceNow) / w
  const month = Number(today.slice(5, 7))
  const sim = storeSim({ kg: kStore, usdKgNow: pNowKg / rate, month, index: defs.season.months.map((m) => m.index), shrinkPctMonth: Number(shrink) || 0, storeUsdKgMonth: (Number(storeCost) || 0) / w / rate, ratePctMonth: Number(rateM) || 0 })
  const best = sim.filter((r) => r.gain !== undefined).sort((a, b) => b.gain! - a.gain!)[0]
  return (
    <>
      <div className="grid grid-cols-2 lg:flex gap-2 mb-4">
        <Select aria-label="Producto" value={pid} onChange={(e) => { setPid(e.target.value); setUnit(unitFor(db.products.find((x) => x.id === e.target.value))); setQty(''); setPrice(''); setCost(''); setKgStore(''); setPriceNow('') }}>{db.products.map((p) => <option key={p.id} value={p.id}>{productLabel(p)}</option>)}</Select>
        <UnitSelect value={unit} onChange={(u) => { setUnit(u); setQty(''); setPrice(''); setCost(''); setPriceNow('') }} />
      </div>
      <div className="grid gap-5 xl:grid-cols-2 items-start">
        <Card padded>
          <h2 className="text-[14px] font-semibold text-ink">Si vendo ahora</h2>
          <p className="text-[12px] text-muted mb-3">Cuánto queda limpio y cuánto se gana sobre el costo de producirlo.</p>
          <div className="grid sm:grid-cols-2 gap-x-4 gap-y-3">
            <Field label={`Cantidad (${unitPlural(unit)})`} hint={`Hay ${number(Math.round(have / w))} ${unitPlural(unit)} en stock`}><NumberInput value={qty === '' ? q : qty} onChange={setQty} /></Field>
            <Field label={`Precio por ${perUnitLabel(unit)}`} hint={refKg ? `Referencia: ${fu(refKg * w, 'ARS')} (${defs.market})` : undefined}><NumberInput value={price === '' ? pUnit : price} onChange={setPrice} prefix="$" /></Field>
            <Field label="Comisión"><NumberInput value={comm} onChange={setComm} suffix="%" /></Field>
            <Field label={`Flete y gastos por ${perUnitLabel(unit)}`}><NumberInput value={freight} onChange={setFreight} prefix="$" /></Field>
            <Field label={`Costo de producción por ${perUnitLabel(unit)}`} className="sm:col-span-2" hint={costKg ? `De la ${costKg.label}: ${fu(costKg.ars * w, 'ARS')}` : 'Sin cosecha cerrada de este producto: cargalo a mano'}><NumberInput value={cost === '' ? r2(cKg * w) : cost} onChange={setCost} prefix="$" /></Field>
          </div>
          {kgs > have + w / 2 && <div className="mt-3 flex items-center gap-2 rounded-xl bg-warning-soft text-warning px-3 py-2 text-[12.5px]"><AlertTriangle className="size-4 shrink-0" /> Es más de lo que hay en stock ({number(Math.round(have / w))}).</div>}
          <div className="mt-4 rounded-xl border border-line bg-subtle px-4 py-3 text-[13px]">
            {[['Venta bruta', fm(s.gross, 'ARS')], ['Comisión', `− ${fm(s.commission, 'ARS')}`], ['Flete y gastos', `− ${fm(s.freight, 'ARS')}`], ['Neto', fm(s.net, 'ARS')], ['Costo de producción', `− ${fm(s.cost, 'ARS')}`]].map(([a, b], i) => (
              <div key={a} className={cn('flex justify-between py-0.5', i === 3 && 'border-t border-line mt-1 pt-1.5 font-medium text-ink')}><span className="text-muted">{a}</span><span className="tabular">{b}</span></div>
            ))}
            <div className={cn('flex justify-between border-t border-line mt-1 pt-1.5 font-semibold', s.margin >= 0 ? 'text-positive' : 'text-negative')}><span>Margen</span><span className="tabular">{fm(s.margin, 'ARS')}{s.gross > 0 && ` (${signedPct(s.marginPct)})`}</span></div>
            <div className="text-[12px] text-muted mt-1.5">{fm(s.net / rate, 'USD')} netos · {fu(s.netPerKg * w, 'ARS')} netos por {perUnitLabel(unit)}{s.vsRef !== undefined && Math.abs(s.vsRef) >= 0.005 && ` · precio ${signedPct(s.vsRef)} contra la referencia`}</div>
          </div>
        </Card>

        <Card padded>
          <h2 className="text-[14px] font-semibold text-ink">Si guardo y vendo más adelante</h2>
          <p className="text-[12px] text-muted mb-3">Precio esperado con la estacionalidad de {defs.market} (en dólares), menos la merma, el costo de guardar y lo que rinde la plata si vendés hoy.</p>
          {!defs.season.enough || !refKg ? <p className="text-[13px] text-muted">Hacen falta al menos 8 meses de precios de {defs.market} para este producto (Gestión → Precios).</p> : (
            <>
              <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                <Field label="Kilos a guardar" hint={`Stock: ${number(Math.round(have))} kg`}><NumberInput value={kgStore === '' ? kStore : kgStore} onChange={setKgStore} suffix="kg" /></Field>
                <Field label={`Precio hoy por ${perUnitLabel(unit)}`}><NumberInput value={priceNow === '' ? Math.round(pNowKg * w) : priceNow} onChange={setPriceNow} prefix="$" /></Field>
                <Field label="Merma por mes"><NumberInput value={shrink} onChange={setShrink} suffix="%" /></Field>
                <Field label={`Guardar, por ${perUnitLabel(unit)} y mes`}><NumberInput value={storeCost} onChange={setStoreCost} prefix="$" /></Field>
                <Field label="Tasa mensual en dólares" hint="Lo que rendiría la plata"><NumberInput value={rateM} onChange={setRateM} suffix="%" /></Field>
              </div>
              <div className={cn('mt-3 rounded-xl px-3 py-2 text-[13px]', best && best.gain! > 0 ? 'bg-positive-soft text-positive' : 'bg-subtle text-ink-2 border border-line')}>
                {best && best.gain! > 0 ? <>Conviene esperar a <b>{MONTH_NAMES[best.month - 1]}</b>: {fm(best.gain! * rate, 'ARS')} más que vender hoy ({fm(best.gain!, 'USD')}).</> : <>Con estos datos <b>no conviene guardar</b>: vender hoy rinde más que cualquier mes de los próximos once.</>}
              </div>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-[12.5px]">
                  <thead><tr className="text-muted border-b border-line"><th className="text-left font-medium py-1.5">Vender en</th><th className="text-right font-medium">Precio esp.</th><th className="text-right font-medium hidden sm:table-cell">Mín. para empatar</th><th className="text-right font-medium">Contra hoy</th></tr></thead>
                  <tbody>{sim.map((r) => (
                    <tr key={r.months} className={cn('border-b border-line/50', best && r.month === best.month && best.gain! > 0 && 'bg-positive-soft/60')}>
                      <td className="py-1.5 text-ink">{MONTH_NAMES[r.month - 1]} <span className="text-faint">({r.months} {r.months === 1 ? 'mes' : 'meses'})</span></td>
                      <td className="text-right tabular">{r.usdKg ? fu(r.usdKg * rate * w, 'ARS') : '—'}</td>
                      <td className="text-right tabular hidden sm:table-cell">{r.minUsdKg ? fu(r.minUsdKg * rate * w, 'ARS') : '—'}</td>
                      <td className={cn('text-right tabular font-medium', r.gain === undefined ? 'text-muted' : r.gain >= 0 ? 'text-positive' : 'text-negative')}>{r.gain === undefined ? '—' : short(r.gain * rate, 'ARS')}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
              <p className="text-[11.5px] text-faint mt-2">Pesos al dólar de hoy ({fu(rate, 'ARS')}). Es un promedio de años anteriores, no una promesa: la estacionalidad puede no repetirse.</p>
            </>
          )}
        </Card>
      </div>
    </>
  )
}

// ───────────────────────── Flujo de caja ─────────────────────────
function CashFlow() {
  const { db, today } = useStore()
  const [months, setMonths] = useState<'3' | '6' | '12'>('6')
  const [overhead, setOverhead] = useState(true)
  const [open, setOpen] = useState<string | null>(null)
  const p = useMemo(() => cashProjection(db, today, Number(months), { overhead }), [db, today, months, overhead])
  const totalIn = p.months.reduce((s, m) => s + m.inflow, 0), totalOut = p.months.reduce((s, m) => s + m.outflow, 0)
  const sources = [...new Set(p.items.map((i) => `${i.dir}|${i.source}`))].sort()
  const end = p.months.at(-1)!
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <Tabs value={months} onChange={setMonths} items={[{ value: '3', label: '3 meses' }, { value: '6', label: '6 meses' }, { value: '12', label: '12 meses' }]} />
        <div className="max-w-md"><Checkbox checked={overhead} onChange={setOverhead} label="Sumar gastos generales estimados" description={`Promedio de los últimos 3 meses: ${short(p.overheadMonth, 'ARS')} por mes`} /></div>
      </div>
      {p.negativeFrom && <div className="mb-4 flex items-center gap-2 rounded-xl bg-negative-soft text-negative px-4 py-3 text-[13px]"><AlertTriangle className="size-4 shrink-0" /> Con lo que hay cargado, la caja quedaría en rojo en {monthLabel(p.negativeFrom, true)}. Revisá cobros, cheques o financiación.</div>}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <Metric label="Hoy en cajas y bancos" value={short(p.opening, 'ARS')} sub="sin la cartera de cheques" />
        <Metric label="Cobros que vienen" value={short(totalIn, 'ARS')} sub={p.overdueIn ? `${short(p.overdueIn, 'ARS')} ya vencidos` : 'nada vencido'} tone="positive" />
        <Metric label="Pagos que vienen" value={short(totalOut, 'ARS')} sub={p.overdueOut ? `${short(p.overdueOut, 'ARS')} ya vencidos` : 'nada vencido'} tone="negative" />
        <Metric label={`Saldo en ${monthLabel(end.key, true)}`} value={short(end.closing, 'ARS')} sub={p.low.key === end.key ? 'es el saldo más bajo de estos meses' : `el más bajo: ${short(p.low.closing, 'ARS')} en ${monthLabel(p.low.key)}`} tone={end.closing < 0 ? 'negative' : undefined} />
      </div>
      <Card className="mb-5" padded>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 mb-2"><h2 className="text-[14px] font-semibold text-ink">Cobros y pagos por mes</h2><Legend items={[{ label: 'Cobros', color: INCOME }, { label: 'Pagos', color: EXPENSE }]} /></div>
        <BarsChart data={p.months.map((m) => ({ key: m.key, Cobros: m.inflow, Pagos: m.outflow }))} xKey="key" xFormat={(k) => monthLabel(k)} series={[{ key: 'Cobros', label: 'Cobros', color: INCOME }, { key: 'Pagos', label: 'Pagos', color: EXPENSE }]} height={220} allTicks />
      </Card>
      <Card className="mb-5">
        <CardHeader title="Detalle por mes" subtitle="Solo lo que ya está cargado: no suma ventas que todavía no se hicieron. Lo vencido se cuenta hoy y los cheques emitidos salen del banco cuando vencen." />
        <div className="overflow-x-auto border-t border-line">
          <table className="w-full text-[12.5px]">
            <thead><tr className="bg-subtle text-muted"><th className="text-left font-medium px-5 py-2.5">Concepto</th>{p.months.map((m) => <th key={m.key} className="text-right font-medium px-3 py-2.5 whitespace-nowrap">{monthLabel(m.key)}</th>)}</tr></thead>
            <tbody>
              <tr className="border-t border-line/60"><td className="px-5 py-2 text-muted whitespace-nowrap">Saldo inicial</td>{p.months.map((m) => <td key={m.key} className="px-3 py-2 text-right tabular text-muted whitespace-nowrap">{short(m.opening, 'ARS')}</td>)}</tr>
              {sources.map((k) => {
                const [dir, src] = k.split('|')
                return (
                  <tr key={k} className="border-t border-line/60">
                    <td className="px-5 py-2 whitespace-nowrap"><span className={cn('inline-block size-1.5 rounded-full mr-2 align-middle', dir === 'in' ? 'bg-positive' : 'bg-negative')} />{src}</td>
                    {p.months.map((m) => { const v = m.bySource.get(src as never) ?? 0; return <td key={m.key} className={cn('px-3 py-2 text-right tabular whitespace-nowrap', !v && 'text-faint')}>{v ? `${dir === 'in' ? '' : '−'}${short(v, 'ARS').replace(/\$\s/, '')}` : '·'}</td> })}
                  </tr>
                )
              })}
              <tr className="border-t border-line bg-subtle/60 font-semibold"><td className="px-5 py-2 whitespace-nowrap">Saldo al cierre</td>{p.months.map((m) => <td key={m.key} className={cn('px-3 py-2 text-right tabular whitespace-nowrap', m.closing < 0 && 'text-negative')}>{short(m.closing, 'ARS')}</td>)}</tr>
            </tbody>
          </table>
        </div>
      </Card>
      <Card>
        <CardHeader title="Qué entra y qué sale" subtitle={`${plural(p.items.length, 'movimiento', 'movimientos')} esperados`} />
        <ul className="divide-y divide-line/60 border-t border-line">
          {p.months.map((m) => {
            const its = p.items.filter((i) => i.date.slice(0, 7) === m.key)
            if (!its.length) return null
            return (
              <li key={m.key}>
                <button type="button" className="w-full text-left px-5 py-2.5 flex items-center gap-3 hover:bg-subtle cursor-pointer" onClick={() => setOpen(open === m.key ? null : m.key)} aria-expanded={open === m.key}>
                  <span className="flex-1 text-[13px] text-ink font-medium capitalize">{monthLabel(m.key, true)} <span className="text-muted font-normal">· {its.length}</span></span>
                  {m.inflow > 0 && <span className="text-[12.5px] tabular text-positive">+{short(m.inflow, 'ARS').replace(/\$\s/, '')}</span>}
                  {m.outflow > 0 && <span className="text-[12.5px] tabular text-negative">−{short(m.outflow, 'ARS').replace(/\$\s/, '')}</span>}
                </button>
                {open === m.key && (
                  <ul className="bg-subtle/50 border-t border-line/60">
                    {its.map((i, n) => (
                      <li key={n} className="px-5 py-1.5 flex items-center gap-3 text-[12.5px]">
                        <span className="w-[46px] shrink-0 tabular text-muted">{i.date.slice(8, 10)}/{i.date.slice(5, 7)}</span>
                        <span className="flex-1 min-w-0 truncate"><span className="text-ink">{i.source}</span> <span className="text-muted">· {i.label}</span>{i.overdue && <Badge tone="warning" className="ml-1.5">vencido</Badge>}</span>
                        <span className={cn('tabular', i.dir === 'in' ? 'text-positive' : 'text-negative')}>{i.dir === 'in' ? '+' : '−'}{fm(i.ars, 'ARS').replace(/\$\s/, '')}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
      </Card>
    </>
  )
}

// ───────────────────────── Establecimiento ─────────────────────────
function General() {
  const { db, today } = useStore()
  const [range, setRange] = useState<'12m' | 'anio' | 'ant'>('12m')
  const [cur, setCur] = useState<Currency>('ARS')
  const y = Number(today.slice(0, 4))
  const r = range === '12m' ? { from: addDays(today, -364), to: today, label: 'Últimos 12 meses' } : range === 'anio' ? { from: `${y}-01-01`, to: today, label: `Año ${y}` } : { from: `${y - 1}-01-01`, to: `${y - 1}-12-31`, label: `Año ${y - 1}` }
  const pnl = useMemo(() => activityPnL(db, r.from, r.to), [db, r.from, r.to])
  const p = (m: Money) => pick(m, cur)!
  return (
    <>
      <div className="flex flex-wrap gap-2 mb-4">
        <Tabs value={range} onChange={setRange} items={[{ value: '12m', label: '12 meses' }, { value: 'anio', label: `Año ${y}` }, { value: 'ant', label: `Año ${y - 1}` }]} />
        <div className="w-[150px]"><CurrencySelect value={cur} onChange={setCur} /></div>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 mb-5">
        <Metric label="Ingresos" value={short(p(pnl.total.income), cur)} sub={r.label} tone="positive" />
        <Metric label="Egresos" value={short(p(pnl.total.expense), cur)} sub="lo pagado" tone="negative" />
        <Metric label="Resultado de caja" value={short(p(pnl.total.result), cur)} sub="ingresos − egresos" tone={pnl.total.result.ars >= 0 ? 'positive' : 'negative'} />
      </div>
      <Card>
        <CardHeader title="Por actividad" subtitle="Lo cobrado y lo pagado en el período (sin transferencias entre cuentas propias)" />
        <div className="overflow-x-auto border-t border-line">
          <table className="w-full text-[13px]">
            <thead><tr className="bg-subtle text-[12px] text-muted">{['Actividad', 'Ingresos', 'Egresos', 'Resultado'].map((h, i) => <th key={h} className={cn('font-medium px-3 py-2.5', i === 0 ? 'text-left px-5' : 'text-right')}>{h}</th>)}</tr></thead>
            <tbody>
              {pnl.rows.map((x) => (
                <tr key={x.activity} className="border-t border-line/60">
                  <td className="px-5 py-2 text-ink font-medium">{x.activity}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap">{short(p(x.income), cur)}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap">{short(p(x.expense), cur)}</td>
                  <td className={cn('px-3 py-2 text-right tabular font-medium whitespace-nowrap', p(x.result) >= 0 ? 'text-positive' : 'text-negative')}>{short(p(x.result), cur)}</td>
                </tr>
              ))}
              <tr className="border-t border-line bg-subtle/60 font-semibold"><td className="px-5 py-2">Total</td><td className="px-3 py-2 text-right tabular whitespace-nowrap">{short(p(pnl.total.income), cur)}</td><td className="px-3 py-2 text-right tabular whitespace-nowrap">{short(p(pnl.total.expense), cur)}</td><td className={cn('px-3 py-2 text-right tabular', p(pnl.total.result) >= 0 ? 'text-positive' : 'text-negative')}>{short(p(pnl.total.result), cur)}</td></tr>
            </tbody>
          </table>
        </div>
        <p className="px-5 py-3 text-[11.5px] text-faint">Es el resultado de caja (lo cobrado y pagado). La administración no tiene ingresos propios: su costo se reparte en Costos y márgenes.</p>
      </Card>
    </>
  )
}
