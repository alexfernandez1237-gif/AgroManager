import { useMemo, useState } from 'react'
import { Package, Plus, Warehouse } from 'lucide-react'
import { useStore } from '@/data/store'
import { inRange, PERIODS, periodRange, productLabel, type PeriodKey } from '@/data/selectors'
import { Badge, Button, Card, CardHeader, EmptyState, Metric, PageHeader, StackBar, Tabs } from '@/components/ui'
import { HBarList } from '@/components/charts'
import { useUI } from '@/components/layout/ui-state'
import { lineLabel, openLines, originInfo, packedKg, packStats, packUnitLabel, packYield, shrinkKg } from '@/lib/packing'
import { date, kg, number } from '@/lib/format'
import { OTHER, SERIES } from '@/lib/palette'

const pct = (x: number) => `${(x * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`
const tn = (x: number) => `${number(Math.round(x / 100) / 10)} t`

/** Galpón de empaque: partidas con su origen, rendimiento, calibres y lo empacado que falta vender. */
export function Empaque() {
  const { db, idx, today } = useStore()
  const { open } = useUI()
  const [period, setPeriod] = useState<PeriodKey>('90d')
  const [all, setAll] = useState(false)
  const range = periodRange(period, today).current
  const runs = useMemo(() => db.packRuns.filter((r) => inRange(r.date, range)).sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number)), [db.packRuns, range.from, range.to]) // eslint-disable-line
  const st = packStats(db, runs)
  const unsold = useMemo(() => openLines(db), [db])
  const unsoldKg = unsold.reduce((t, x) => t + x.remaining, 0)
  const byRun = new Map<string, typeof unsold>()
  for (const l of unsold) byRun.set(l.run.id, [...(byRun.get(l.run.id) ?? []), l])
  const cal = [...st.byCaliber.entries()].sort((a, b) => b[1] - a[1])
  const segments = [...cal.slice(0, 5).map(([label, value], i) => ({ label, value, color: SERIES[i] })), ...(cal.length > 5 ? [{ label: 'Otros', value: cal.slice(5).reduce((t, x) => t + x[1], 0), color: OTHER }] : [])]
  const exportKg = st.byMarket.get('Exportación') ?? 0
  const loc = (id: string) => idx.byId.location.get(id)?.name ?? '—'

  const newRun = <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind: 'packRun' })}>Nueva partida</Button>
  return (
    <div>
      <PageHeader eyebrow={<><Package className="size-3.5" /> Producción</>} title="Empaque"
        description="Lo que entra al galpón, cómo se clasifica por calibre y envase, el descarte y la merma. Cada partida queda atada a su productor, RENSPA y lote." actions={newRun} />
      <Tabs className="mb-4" value={period} onChange={(x) => setPeriod(x as PeriodKey)} items={PERIODS.filter((p) => p.key !== 'month').map((p) => ({ value: p.key, label: p.short }))} />

      {db.packRuns.length === 0 ? (
        <Card><div className="py-8"><EmptyState icon={<Warehouse />} title="Todavía no hay partidas empacadas" description="Cargá lo que entra al galpón (de un lote propio o de un productor), los calibres que salen y el descarte. El rendimiento y la merma se calculan solos." action={newRun} /></div></Card>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
            <Metric label="Empacado" value={tn(st.packed)} sub={`${runs.length} partida${runs.length === 1 ? '' : 's'} · entraron ${tn(st.kgIn)}`} />
            <Metric label="Rendimiento" value={st.kgIn ? pct(st.yield) : '—'} sub="aprovechable sobre lo que entró" tone={st.kgIn && st.yield < 0.75 ? 'warning' : undefined} />
            <Metric label="Descarte" value={st.kgIn ? pct(st.discard / st.kgIn) : '—'} sub={kg(st.discard)} />
            <Metric label="Merma" value={st.kgIn ? pct(st.shrink / st.kgIn) : '—'} sub={`${kg(st.shrink)} · tierra y deshidratación`} />
          </div>

          <div className="grid gap-5 xl:grid-cols-[1.2fr_1fr] items-start mb-5">
            <Card>
              <CardHeader title="Empacado sin vender" subtitle={unsoldKg ? `${tn(unsoldKg)} en ${byRun.size} partida${byRun.size === 1 ? '' : 's'}` : 'Todo lo empacado tiene venta'} />
              {byRun.size === 0 ? <p className="px-5 pb-5 text-[13px] text-muted">No queda mercadería empacada sin vincular a una venta.</p> : (
                <ul className="divide-y divide-line/60">
                  {[...byRun.values()].map((ls) => {
                    const r = ls[0].run
                    return (
                      <li key={r.id}>
                        <button type="button" className="w-full text-left px-5 py-3 hover:bg-subtle cursor-pointer" onClick={() => open({ kind: 'view-packRun', id: r.id })}>
                          <div className="flex items-center justify-between gap-2"><div className="min-w-0 text-[13.5px] font-medium text-ink">Partida {r.number} <span className="text-muted font-normal">· {date(r.date)} · {loc(r.locationId)}</span></div><span className="text-[13px] tabular font-semibold text-ink whitespace-nowrap shrink-0">{kg(ls.reduce((t, x) => t + x.remaining, 0))}</span></div>
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            {ls.map((x) => <Badge key={x.line.id} tone={x.line.market === 'Exportación' ? 'info' : 'neutral'}>{lineLabel(x.line)} · {x.line.unit === 'kg' ? kg(x.remaining) : ((n) => `${number(n)} ${packUnitLabel(x.line.unit, n)}`)(Math.round(x.remaining / x.line.unitKg))}</Badge>)}
                          </div>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </Card>
            <div className="flex flex-col gap-5">
              <Card padded>
                <h2 className="text-[14px] font-semibold text-ink">Calibres</h2>
                <p className="text-[12px] text-muted mb-3">{exportKg ? `${pct(exportKg / (st.packed || 1))} para exportación` : 'Todo para mercado interno'}</p>
                {segments.length ? <StackBar segments={segments} format={kg} columns={1} /> : <p className="text-[12.5px] text-muted">Sin partidas en el período.</p>}
              </Card>
              <Card>
                <CardHeader title="Rendimiento por origen" subtitle="Empacado sobre lo que entró" />
                <div className="px-5 pb-5">
                  {st.byOrigin.length ? <HBarList format={(n) => pct(n / 100)} items={st.byOrigin.slice(0, 6).map((o) => ({ key: o.label, label: o.label, value: Math.round((o.packed / o.kgIn) * 1000) / 10, sub: `${tn(o.kgIn)} · ${o.runs} partida${o.runs === 1 ? '' : 's'}` }))} /> : <p className="text-[12.5px] text-muted">Sin partidas en el período.</p>}
                </div>
              </Card>
            </div>
          </div>

          <Card>
            <CardHeader title="Partidas" subtitle={PERIODS.find((p) => p.key === period)?.label} />
            {runs.length === 0 ? <p className="px-5 pb-5 text-[13px] text-muted">No hay partidas en este período.</p> : (
              <>
                <ul className="md:hidden divide-y divide-line/60 border-t border-line">
                  {(all ? runs : runs.slice(0, 15)).map((r) => {
                    const o = originInfo(db, r.origin)
                    return (
                      <li key={r.id}>
                        <button type="button" className="w-full text-left px-4 py-3 hover:bg-subtle cursor-pointer" onClick={() => open({ kind: 'view-packRun', id: r.id })}>
                          <div className="flex items-center justify-between gap-2"><span className="text-[13.5px] font-medium text-ink">{r.number} · {date(r.date)}</span><Badge tone={packYield(r) >= 0.8 ? 'positive' : packYield(r) >= 0.7 ? 'warning' : 'negative'}>{pct(packYield(r))}</Badge></div>
                          <div className="text-[12px] text-muted truncate">{o.producer}{o.renspa ? ` · RENSPA ${o.renspa}` : ''}</div>
                          <div className="text-[12px] text-ink-2 tabular">{kg(r.kgIn)} → {kg(packedKg(r))}</div>
                        </button>
                      </li>
                    )
                  })}
                </ul>
                <div className="hidden md:block overflow-x-auto border-t border-line">
                  <table className="w-full text-[13px]">
                    <thead><tr className="bg-subtle text-[12px] text-muted"><th className="text-left font-medium px-4 py-2.5">Partida</th><th className="text-left font-medium px-4 py-2.5">Origen</th><th className="text-right font-medium px-4 py-2.5">Entró</th><th className="text-right font-medium px-4 py-2.5">Empacado</th><th className="text-right font-medium px-4 py-2.5">Descarte</th><th className="text-right font-medium px-4 py-2.5">Merma</th><th className="text-right font-medium px-4 py-2.5">Rendimiento</th></tr></thead>
                    <tbody>
                      {(all ? runs : runs.slice(0, 15)).map((r) => {
                        const o = originInfo(db, r.origin)
                        return (
                          <tr key={r.id} className="border-t border-line/60 hover:bg-subtle cursor-pointer" onClick={() => open({ kind: 'view-packRun', id: r.id })}>
                            <td className="px-4 py-2"><span className="font-medium text-ink">{r.number}</span><div className="text-[11.5px] text-muted">{date(r.date)} · {productLabel(idx.byId.product.get(r.productId))}</div></td>
                            <td className="px-4 py-2 max-w-[280px]"><div className="truncate">{o.producer}</div><div className="text-[11.5px] text-muted truncate">{o.renspa ? `RENSPA ${o.renspa}` : 'Sin RENSPA'}{o.place ? ` · ${o.place}` : ''}</div></td>
                            <td className="px-4 py-2 text-right tabular">{kg(r.kgIn)}</td>
                            <td className="px-4 py-2 text-right tabular">{kg(packedKg(r))}</td>
                            <td className="px-4 py-2 text-right tabular text-muted">{kg(r.discardKg)}</td>
                            <td className="px-4 py-2 text-right tabular text-muted">{kg(shrinkKg(r))}</td>
                            <td className="px-4 py-2 text-right"><Badge tone={packYield(r) >= 0.8 ? 'positive' : packYield(r) >= 0.7 ? 'warning' : 'negative'}>{pct(packYield(r))}</Badge></td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                {runs.length > 15 && <div className="border-t border-line px-4 py-2"><Button size="sm" variant="ghost" onClick={() => setAll((x) => !x)}>{all ? 'Ver menos' : `Ver todas (${runs.length})`}</Button></div>}
              </>
            )}
          </Card>
          <p className="text-[11.5px] text-faint mt-3">Rendimiento = empacado ÷ entrado. Merma = lo que entró menos lo empacado y el descarte. El descarte y la merma se descuentan del stock del depósito de origen.</p>
        </>
      )}
    </div>
  )
}
