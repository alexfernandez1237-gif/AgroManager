import { useMemo, useState } from 'react'
import { Beef, HandCoins, Plus } from 'lucide-react'
import { useStore } from '@/data/store'
import { CATTLE_CATEGORIES, type HerdMove, type HerdMoveKind } from '@/data/types'
import { Badge, Button, Card, CardHeader, EmptyState, Metric, PageHeader, StackBar, Tabs } from '@/components/ui'
import { AreaTrend, OTHER, SERIES } from '@/components/charts'
import { HerdMoveForm } from '@/components/forms/herd'
import { QuickPayment } from '@/components/forms/QuickPayment'
import { headsLabel, herdBalance, herdSeries, herdStats, herdTotal, herdTotals } from '@/lib/herd'
import { formatMoney } from '@/lib/currency'
import { addDays, date, kg, monthLabel, number } from '@/lib/format'

type Filter = 'todos' | HerdMoveKind
const KIND_TONE: Record<HerdMoveKind, 'positive' | 'negative' | 'info' | 'neutral' | 'warning'> = {
  'Existencia inicial': 'neutral', Nacimiento: 'positive', Compra: 'info', Venta: 'warning', Muerte: 'negative', Traslado: 'neutral', 'Cambio de categoría': 'neutral',
}
const pct = (x: number) => `${(x * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`

/** Ganadería básica: rodeo por campo y categoría, altas y bajas, traslados y ventas con kilos y precio. */
export function Ganaderia() {
  const { db, today } = useStore()
  const [form, setForm] = useState<{ id?: string; kind?: HerdMoveKind } | null>(null)
  const [pay, setPay] = useState<HerdMove | null>(null)
  const [filter, setFilter] = useState<Filter>('todos')
  const [all, setAll] = useState(false)
  const t = herdTotals(db)
  const st = herdStats(db, addDays(today, -364), today)
  const series = useMemo(() => herdSeries(db, 12, today), [db, today])
  const fields = db.fields.filter((f) => t.byField.get(f.id))
  const cats = CATTLE_CATEGORIES.filter((c) => t.byCategory.get(c.value))
  const moves = useMemo(() => [...db.herdMoves].filter((m) => filter === 'todos' || m.kind === filter).sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number)), [db.herdMoves, filter])
  const open$ = db.herdMoves.filter((m) => (m.kind === 'Venta' || m.kind === 'Compra') && herdBalance(db, m) > 0.5).sort((a, b) => (a.dueDate ?? a.date).localeCompare(b.dueDate ?? b.date))
  const fname = (id?: string) => db.fields.find((f) => f.id === id)?.name ?? '—'
  const party = (m: HerdMove) => (m.kind === 'Venta' ? db.clients : db.suppliers).find((p) => p.id === m.partyId)?.name
  const detail = (m: HerdMove) => {
    if (m.kind === 'Traslado') return `${fname(m.fieldId)} → ${fname(m.toFieldId)}`
    if (m.kind === 'Cambio de categoría') return `Pasan a ${m.toCategory?.toLowerCase()} · ${fname(m.fieldId)}`
    if (m.kind === 'Muerte') return `${m.cause ?? 'Causa desconocida'} · ${fname(m.fieldId)}`
    if (m.kind === 'Venta' || m.kind === 'Compra') return `${party(m) ?? 'Sin ' + (m.kind === 'Venta' ? 'cliente' : 'proveedor')} · ${kg(m.kg ?? 0)} · ${formatMoney(m.pricePerKg ?? 0, m.currency ?? 'ARS')}/kg`
    return fname(m.fieldId)
  }
  // Hasta 7 categorías se muestran todas; con más, las últimas se juntan en "Otras" (nunca una sola).
  const nCats = cats.length > 7 ? 6 : 7
  const segments = [...cats.slice(0, nCats).map((c, i) => ({ label: c.value, value: t.byCategory.get(c.value) ?? 0, color: i < 6 ? SERIES[i] : OTHER })), ...(cats.length > nCats ? [{ label: 'Otras', value: cats.slice(nCats).reduce((s, c) => s + (t.byCategory.get(c.value) ?? 0), 0), color: OTHER }] : [])]
  const add = <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setForm({})}>Registrar movimiento</Button>
  const shown = all ? moves : moves.slice(0, 15)

  return (
    <div>
      <PageHeader eyebrow={<><Beef className="size-3.5" /> Producción</>} title="Ganadería"
        description="Rodeo por campo y categoría. Nacimientos, compras, ventas con kilos y precio, muertes, traslados entre campos y cambios de categoría." actions={add} />
      {db.herdMoves.length === 0 ? (
        <Card><div className="py-8"><EmptyState icon={<Beef />} title="Todavía no hay hacienda cargada" description="Empezá con la existencia inicial de cada campo y categoría. Después registrá nacimientos, compras, ventas, muertes y traslados." action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setForm({ kind: 'Existencia inicial' })}>Cargar existencia inicial</Button>} /></div></Card>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
            <Metric label="Cabezas" value={number(t.total)} sub={`en ${fields.length} campo${fields.length === 1 ? '' : 's'}`} />
            <Metric label="Nacimientos" value={number(st.births)} sub="últimos 12 meses" />
            <Metric label="Mortandad" value={pct(st.mortality)} sub={`${st.deaths} muerte${st.deaths === 1 ? '' : 's'} en 12 meses`} tone={st.mortality > 0.04 ? 'warning' : undefined} />
            <Metric label="Vendido" value={`${number(Math.round(st.salesKg / 100) / 10)} t`} sub={st.sold ? `${st.sold} cab. · ${formatMoney(st.perKg, 'ARS')}/kg · ${number(Math.round(st.perHead))} kg/cab.` : 'sin ventas en 12 meses'} />
          </div>

          <div className="grid gap-5 xl:grid-cols-[1.3fr_1fr] items-start mb-5">
            <Card>
              <CardHeader title="Rodeo" subtitle={`Al ${date(today)}`} actions={<Button size="sm" onClick={() => setForm({ kind: 'Traslado' })}>Trasladar</Button>} />
              <ul className="sm:hidden border-t border-line divide-y divide-line/60">
                {cats.map((c) => {
                  const parts = fields.map((f) => ({ name: f.name, n: t.grid.get(f.id)?.get(c.value) ?? 0 })).filter((x) => x.n > 0)
                  return (
                    <li key={c.value} className="px-4 py-2.5 flex items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="text-[13.5px] text-ink font-medium">{c.value}</div>
                        {fields.length > 1 && <div className="text-[11.5px] text-muted truncate">{parts.map((x) => `${x.name} ${number(x.n)}`).join(' · ')}</div>}
                      </div>
                      <div className="text-[14px] tabular font-semibold text-ink">{number(t.byCategory.get(c.value) ?? 0)}</div>
                    </li>
                  )
                })}
                <li className="px-4 py-2.5 flex items-center gap-3 bg-subtle/60 font-semibold">
                  <div className="flex-1 min-w-0"><div className="text-[13.5px] text-ink">Total</div>{fields.length > 1 && <div className="text-[11.5px] text-muted font-normal truncate">{fields.map((f) => `${f.name} ${number(t.byField.get(f.id) ?? 0)}`).join(' · ')}</div>}</div>
                  <div className="text-[14px] tabular text-ink">{number(t.total)}</div>
                </li>
              </ul>
              <div className="hidden sm:block overflow-x-auto border-t border-line">
                <table className="w-full text-[13px]">
                  <thead><tr className="bg-subtle text-[12px] text-muted"><th className="text-left font-medium px-4 py-2.5">Categoría</th>{fields.map((f) => <th key={f.id} className="text-right font-medium px-3 py-2.5 whitespace-nowrap">{f.name}</th>)}<th className="text-right font-medium px-4 py-2.5">Total</th></tr></thead>
                  <tbody>
                    {cats.map((c) => (
                      <tr key={c.value} className="border-t border-line/60">
                        <td className="px-4 py-2"><div className="text-ink font-medium">{c.value}</div><div className="text-[11.5px] text-muted hidden sm:block">{c.hint}</div></td>
                        {fields.map((f) => <td key={f.id} className="px-3 py-2 text-right tabular">{t.grid.get(f.id)?.get(c.value) ?? '—'}</td>)}
                        <td className="px-4 py-2 text-right tabular font-semibold text-ink">{number(t.byCategory.get(c.value) ?? 0)}</td>
                      </tr>
                    ))}
                    <tr className="border-t border-line bg-subtle/60 font-semibold"><td className="px-4 py-2">Total</td>{fields.map((f) => <td key={f.id} className="px-3 py-2 text-right tabular">{number(t.byField.get(f.id) ?? 0)}</td>)}<td className="px-4 py-2 text-right tabular">{number(t.total)}</td></tr>
                  </tbody>
                </table>
              </div>
            </Card>
            <div className="flex flex-col gap-5">
              <Card padded>
                <h2 className="text-[14px] font-semibold text-ink mb-3">Composición</h2>
                <StackBar segments={segments} format={(n) => `${number(n)} cab.`} columns={1} />
              </Card>
              <Card padded>
                <h2 className="text-[14px] font-semibold text-ink">Evolución</h2>
                <p className="text-[12px] text-muted mb-2">Cabezas a fin de cada mes</p>
                <AreaTrend data={series} xKey="month" xFormat={(m) => monthLabel(m)} labelFormat={(m) => monthLabel(m, true)} yFormat={(n) => number(n)} valueFormat={(n) => `${number(n)} cab.`} series={[{ key: 'total', label: 'Cabezas', color: SERIES[0] }]} height={150} fitDomain />
              </Card>
            </div>
          </div>

          {open$.length > 0 && (
            <Card className="mb-5">
              <CardHeader title="A cobrar y a pagar" subtitle="Ventas y compras de hacienda con saldo" />
              <ul className="divide-y divide-line/60 border-t border-line">
                {open$.map((m) => (
                  <li key={m.id} className="px-5 py-3 flex flex-wrap items-center gap-3">
                    <div className="flex-1 min-w-[200px]"><div className="text-[13.5px] font-medium text-ink">{m.kind} {m.number} · {headsLabel(m.heads, m.category)}</div><div className="text-[12px] text-muted">{party(m) ?? '—'} · vence {date(m.dueDate ?? m.date)}</div></div>
                    <div className="text-right"><div className="text-[13.5px] font-semibold tabular text-ink">{formatMoney(herdBalance(db, m), m.currency ?? 'ARS')}</div><div className="text-[11.5px] text-muted">de {formatMoney(herdTotal(m), m.currency ?? 'ARS')}</div></div>
                    <Button size="sm" icon={<HandCoins className="size-3.5" />} onClick={() => setPay(m)}>{m.kind === 'Venta' ? 'Cobrar' : 'Pagar'}</Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <CardHeader title="Movimientos" subtitle={`${moves.length} registro${moves.length === 1 ? '' : 's'}`} />
            <Tabs className="mx-5 mb-3" value={filter} onChange={(x) => setFilter(x as Filter)} items={[{ value: 'todos', label: 'Todos' }, { value: 'Nacimiento', label: 'Nacimientos' }, { value: 'Venta', label: 'Ventas' }, { value: 'Compra', label: 'Compras' }, { value: 'Muerte', label: 'Muertes' }, { value: 'Traslado', label: 'Traslados' }]} />
            <ul className="divide-y divide-line/60 border-t border-line">
              {shown.map((m) => (
                <li key={m.id}>
                  <button type="button" className="w-full text-left px-5 py-2.5 flex items-center gap-3 hover:bg-subtle cursor-pointer" onClick={() => setForm({ id: m.id })}>
                    <div className="w-[74px] shrink-0 text-[12px] text-muted tabular">{date(m.date)}</div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] text-ink"><Badge tone={KIND_TONE[m.kind]}>{m.kind}</Badge> <span className="font-medium">{headsLabel(m.heads, m.category)}</span></div>
                      <div className="text-[12px] text-muted truncate">{detail(m)}</div>
                    </div>
                    {(m.kind === 'Venta' || m.kind === 'Compra') && <div className="text-right text-[12.5px] tabular text-ink hidden sm:block">{formatMoney(herdTotal(m), m.currency ?? 'ARS')}</div>}
                  </button>
                </li>
              ))}
            </ul>
            {moves.length > 15 && <div className="border-t border-line px-4 py-2"><Button size="sm" variant="ghost" onClick={() => setAll((x) => !x)}>{all ? 'Ver menos' : `Ver todos (${moves.length})`}</Button></div>}
          </Card>
          <p className="text-[11.5px] text-faint mt-3">Las existencias se calculan con los movimientos: no se pueden registrar más bajas que las cabezas que hay. El DT-e se carga a mano.</p>
        </>
      )}
      {form && <HerdMoveForm id={form.id} kind={form.kind} onClose={() => setForm(null)} />}
      {pay && <QuickPayment title={`${pay.kind === 'Venta' ? 'Cobro' : 'Pago'} ${pay.number}`} type={pay.kind === 'Venta' ? 'ingreso' : 'egreso'} currency={pay.currency ?? 'ARS'} suggested={herdBalance(db, pay)}
        link={{ kind: 'herd', id: pay.id }} partyId={pay.partyId} activity="Ganadería" description={`${headsLabel(pay.heads, pay.category)} · ${party(pay) ?? ''}`}
        category={{ match: /hacienda/i, name: pay.kind === 'Venta' ? 'Venta de hacienda' : 'Compra de hacienda' }} onClose={() => setPay(null)} />}
    </div>
  )
}
