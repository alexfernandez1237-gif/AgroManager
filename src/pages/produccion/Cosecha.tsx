import { useMemo, useState } from 'react'
import { ArrowRightLeft, PackageMinus, Plus, Tractor, Trash2, Warehouse } from 'lucide-react'
import { useStore } from '@/data/store'
import { crewJobTotal, productLabel } from '@/data/selectors'
import type { Harvest, UnitKey } from '@/data/types'
import { Badge, Button, Card, CardHeader, EmptyState, Metric, PageHeader, Progress, Tabs, useConfirm, useToast } from '@/components/ui'
import { HarvestForm } from '@/components/forms/production'
import { FieldLocationForm, ShrinkForm, StockMoveForm } from '@/components/forms/fieldwork'
import { fieldStock, harvestJobs, harvestRemovalProblem, removeHarvest } from '@/lib/fieldwork'
import { useUndoableTransact } from '@/lib/useUndo'
import { formatQty } from '@/lib/units'
import { date, kg, money, number, plural } from '@/lib/format'

/** Cosecha: rinde de cada lote, cosechas cargadas y mercadería que quedó en el campo. */
export function Cosecha() {
  const { db, today, can } = useStore()
  const toast = useToast()
  const confirm = useConfirm()
  const undoTransact = useUndoableTransact()
  const cfg = db.settings.units
  const current = db.campaigns.find((c) => c.status === 'En curso') ?? db.campaigns.at(-1)
  const [campaign, setCampaign] = useState(current?.id ?? '')
  const [form, setForm] = useState<{ k: 'harvest'; lotId?: string } | { k: 'loc' } | { k: 'move'; from: string; productId: string } | { k: 'shrink'; locationId: string; productId: string } | null>(null)
  const [all, setAll] = useState(false)
  const unitFor = (productId: string): UnitKey => (db.products.find((p) => p.id === productId)?.crop === 'Cebolla' ? 'bolsa25' : 't')

  const lots = db.lots.filter((l) => l.campaignId === campaign)
  const editable = can('harvests')
  const delHarvest = async (h: Harvest) => {
    const problem = harvestRemovalProblem(db, h.id)
    if (problem) { toast({ tone: 'error', title: 'No se puede eliminar la cosecha', description: problem }); return }
    const jobs = harvestJobs(db, h.id)
    const crewName = (id: string) => db.crews.find((c) => c.id === id)?.name ?? 'la cuadrilla'
    if (await confirm({ title: 'Eliminar cosecha', danger: true, confirmLabel: 'Eliminar', description: <>{kg(h.kg)} del {date(h.date)} en <b>{lotName(h.lotId)}</b>. Se descuentan del stock de {db.locations.find((l) => l.id === h.locationId)?.name ?? 'el depósito'}.
      {jobs.remove.map((j) => <span key={j.id}> También se elimina el trabajo a destajo de {crewName(j.crewId)} ({money(crewJobTotal(j))} sin pagar).</span>)}
      {jobs.keep.map((j) => <span key={j.id}> El trabajo de {crewName(j.crewId)} ya tiene pagos o liquidación: queda registrado.</span>)}</> }))
      undoTransact((d) => removeHarvest(d, h.id), 'Cosecha eliminada', jobs.remove.length ? 'El stock y lo que se debe a la cuadrilla se recalcularon.' : 'El stock se recalculó.')
  }
  const lotIds = new Set(lots.map((l) => l.id))
  const harvests = useMemo(() => db.harvests.filter((h) => lotIds.has(h.lotId)).sort((a, b) => b.date.localeCompare(a.date)), [db.harvests, campaign]) // eslint-disable-line
  const byLot = new Map<string, number>()
  for (const h of harvests) byLot.set(h.lotId, (byLot.get(h.lotId) ?? 0) + h.kg)
  const total = harvests.reduce((s, h) => s + h.kg, 0)
  const manual = harvests.filter((h) => h.method === 'Manual').reduce((s, h) => s + h.kg, 0)
  // Rinde del cultivo más cosechado de la campaña (o el de más hectáreas si todavía no se cosechó nada).
  const cropOf = (l: (typeof lots)[number]) => db.products.find((p) => p.id === l.productId)?.name ?? 'Otros'
  const cropKg = new Map<string, number>(), cropHa = new Map<string, number>()
  for (const l of lots) { const c = cropOf(l); cropHa.set(c, (cropHa.get(c) ?? 0) + l.hectares); if (byLot.get(l.id)) cropKg.set(c, (cropKg.get(c) ?? 0) + byLot.get(l.id)!) }
  const mainCrop = [...cropKg].sort((a, b) => b[1] - a[1])[0]?.[0] ?? [...cropHa].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Cebolla'
  const onion = lots.filter((l) => cropOf(l) === mainCrop && byLot.get(l.id))
  const onionHa = onion.reduce((s, l) => s + l.hectares, 0)
  const onionKg = onion.reduce((s, l) => s + (byLot.get(l.id) ?? 0), 0)
  // Mientras se cosecha, lo levantado dividido por todo el lote no es el rinde final.
  const partial = onion.some((l) => l.status === 'En cosecha')
  const bagged = onion.some((l) => db.products.find((p) => p.id === l.productId)?.crop === 'Cebolla')
  const stock = fieldStock(db)
  const inField = stock.reduce((s, x) => s + x.kg, 0)
  const lotName = (id: string) => { const l = db.lots.find((x) => x.id === id); return l ? `${db.fields.find((f) => f.id === l.fieldId)?.name} · ${l.name}` : '—' }
  // Cada carga se muestra con el peso por envase que tenía al cargarla.
  const qty = (h: Harvest) => {
    const unit = h.unit ?? unitFor(h.productId)
    const w = h.unitKg
    const c = !w ? cfg : unit === 'bolsa20' ? { ...cfg, bolsa20Kg: w } : unit === 'bolsa25' ? { ...cfg, bolsa25Kg: w } : unit === 'bigbag' ? { ...cfg, bigBagKg: w } : cfg
    return formatQty(h.kg, unit, c)
  }

  return (
    <div>
      <PageHeader eyebrow={<><Tractor className="size-3.5" /> Producción</>} title="Cosecha"
        description="Rinde de cada lote, cosechas manuales o mecánicas, y lo que quedó en pilas o big bags en el campo."
        actions={<><Button icon={<Warehouse className="size-4" />} onClick={() => setForm({ k: 'loc' })}>Nueva pila o big bags</Button><Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setForm({ k: 'harvest' })}>Registrar cosecha</Button></>} />
      <Tabs className="mb-4" value={campaign} onChange={setCampaign} items={db.campaigns.map((c) => ({ value: c.id, label: c.name }))} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <Metric label="Cosechado en la campaña" value={`${number(Math.round(total / 100) / 10)} t`} sub={`${plural(harvests.length, 'carga', 'cargas')}`} />
        <Metric label={`Rinde de ${mainCrop.toLowerCase()}`} value={onionHa ? `${kg(onionKg / onionHa)}/ha` : '—'} sub={!onionHa ? 'sin cosecha todavía' : `${bagged ? `${formatQty(onionKg / onionHa, 'bolsa25', cfg)}/ha` : `${(onionKg / onionHa / 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })} qq/ha`}${partial ? ' hasta ahora (falta cosechar)' : bagged ? '' : ` en ${number(onionHa)} ha`}`} />
        <Metric label="Cosecha manual" value={total ? `${Math.round((manual / total) * 100)} %` : '—'} sub={total ? `mecánica ${100 - Math.round((manual / total) * 100)} %` : undefined} />
        <Metric label="Stock en el campo" value={`${number(Math.round(inField / 100) / 10)} t`} sub={(() => { const n = stock.filter((s) => s.kg > 0).length; return `${n} ${n === 1 ? 'ubicación' : 'ubicaciones'} con mercadería` })()} />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1.25fr_1fr] items-start">
        <Card>
          <CardHeader title="Rinde por lote" subtitle="Cosechado contra lo esperado" />
          {lots.length === 0 ? <p className="px-5 pb-5 text-[13px] text-muted">No hay lotes en esta campaña.</p> : (
            <ul className="divide-y divide-line/60">
              {lots.map((l) => {
                const got = byLot.get(l.id) ?? 0
                const exp = l.hectares * l.expectedYieldKgHa
                const p = exp ? got / exp : 0
                const u = unitFor(l.productId)
                return (
                  <li key={l.id} className="px-5 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0"><div className="text-[13.5px] font-medium text-ink">{lotName(l.id)}</div><div className="text-[12px] text-muted">{productLabel(db.products.find((x) => x.id === l.productId))} · {number(l.hectares)} ha · {l.status}</div></div>
                      <div className="text-right shrink-0">
                        <div className="text-[13.5px] font-semibold tabular text-ink">{got ? `${kg(got / l.hectares)}/ha` : '—'}{got > 0 && l.status === 'En cosecha' && <span className="block text-[11px] font-normal text-warning">hasta ahora</span>}</div>
                        <div className="text-[11.5px] text-muted">{got ? `${u === 't' ? `${(got / l.hectares / 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })} qq` : formatQty(got / l.hectares, u, cfg)}/ha · ` : ''}esperado {kg(l.expectedYieldKgHa)}/ha</div>
                      </div>
                    </div>
                    {exp > 0 && got > 0 && <div className="mt-2 flex items-center gap-2"><Progress value={Math.min(100, p * 100)} tone={l.status === 'Cosechado' && p < 0.85 ? 'warning' : 'brand'} className="flex-1" /><span className="text-[11.5px] tabular text-muted whitespace-nowrap text-right">{formatQty(got, u, cfg)} · {Math.round(p * 100)} %</span></div>}
                    {(l.status === 'En crecimiento' || l.status === 'En cosecha' || l.status === 'Sembrado') && <button className="text-[12px] text-brand-700 hover:underline cursor-pointer mt-1" onClick={() => setForm({ k: 'harvest', lotId: l.id })}>Registrar cosecha</button>}
                  </li>
                )
              })}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Stock en el campo" subtitle="Pilas, big bags y bolsas antes de ir al galpón" actions={<Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setForm({ k: 'loc' })}>Nueva</Button>} />
          {stock.length === 0 ? <div className="pb-6"><EmptyState icon={<Warehouse />} title="Sin ubicaciones en el campo" description="Creá una pila o big bags para cosechar y dejar la mercadería en el lote." /></div> : (
            <ul className="divide-y divide-line/60">
              {stock.map(({ loc, items, lastIn }) => (
                <li key={loc.id} className="px-5 py-3">
                  <div className="flex items-center justify-between gap-2"><div className="text-[13.5px] font-medium text-ink">{loc.name}</div><Badge tone="neutral">{loc.format ?? 'Campo'}</Badge></div>
                  {lastIn && <div className="text-[11.5px] text-muted">Última entrada {date(lastIn)}</div>}
                  {items.length === 0 ? <p className="text-[12.5px] text-muted mt-1">Vacía.</p> : items.map((it) => (
                    <div key={it.product.id} className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[13px]"><span className="text-ink">{it.label}</span> {it.quality && <Badge tone={it.quality === 'Primera' ? 'positive' : it.quality === 'Descarte' ? 'negative' : 'warning'}>{it.quality}</Badge>}<div className="text-[12px] text-muted tabular">{kg(it.kg)} · {formatQty(it.kg, loc.format === 'Big bags' ? 'bigbag' : unitFor(it.product.id), cfg)}</div></div>
                      <div className="flex gap-1.5">
                        <Button size="sm" icon={<ArrowRightLeft className="size-3.5" />} onClick={() => setForm({ k: 'move', from: loc.id, productId: it.product.id })}>Trasladar</Button>
                        <Button size="sm" variant="ghost" icon={<PackageMinus className="size-3.5" />} onClick={() => setForm({ k: 'shrink', locationId: loc.id, productId: it.product.id })}>Merma</Button>
                      </div>
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="mt-5">
        <CardHeader title="Cosechas cargadas" subtitle={campaign === current?.id ? 'Campaña en curso' : db.campaigns.find((c) => c.id === campaign)?.name} />
        {harvests.length === 0 ? <p className="px-5 pb-5 text-[13px] text-muted">Todavía no hay cosechas en esta campaña.</p> : (
          <div className="overflow-x-auto border-t border-line">
            <table className="w-full text-[13px] min-w-[600px]">
              <thead><tr className="bg-subtle text-[12px] text-muted"><th className="text-left font-medium px-4 py-2.5">Fecha</th><th className="text-left font-medium px-4 py-2.5">Lote</th><th className="text-left font-medium px-4 py-2.5">Forma</th><th className="text-right font-medium px-4 py-2.5">Cantidad</th><th className="text-left font-medium px-4 py-2.5">Calidad</th><th className="text-left font-medium px-4 py-2.5 hidden md:table-cell">Destino</th>{editable && <th className="w-10"><span className="sr-only">Acciones</span></th>}</tr></thead>
              <tbody>
                {(all ? harvests : harvests.slice(0, 15)).map((h) => (
                  <tr key={h.id} className="border-t border-line/60">
                    <td className="px-4 py-2 tabular">{date(h.date)}</td>
                    <td className="px-4 py-2">{lotName(h.lotId)}<div className="text-[11.5px] text-muted">{productLabel(db.products.find((p) => p.id === h.productId))}</div></td>
                    <td className="px-4 py-2">{h.method ?? '—'}{h.crewId && <div className="text-[11.5px] text-muted">{db.crews.find((c) => c.id === h.crewId)?.name}</div>}</td>
                    <td className="px-4 py-2 text-right tabular whitespace-nowrap">{qty(h)}{(h.unit ?? 'kg') !== 'kg' && <div className="text-[11.5px] text-muted">{kg(h.kg)}</div>}</td>
                    <td className="px-4 py-2">{h.quality ? <Badge tone={h.quality === 'Primera' ? 'positive' : h.quality === 'Descarte' ? 'negative' : 'warning'}>{h.quality}</Badge> : '—'}</td>
                    <td className="px-4 py-2 hidden md:table-cell text-ink-2">{db.locations.find((l) => l.id === h.locationId)?.name}</td>
                    {editable && <td className="px-2 py-2"><Button size="icon-sm" variant="ghost" aria-label={`Eliminar la cosecha del ${date(h.date)}`} onClick={() => delHarvest(h)}><Trash2 className="size-3.5" /></Button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
            {harvests.length > 15 && <div className="border-t border-line px-4 py-2"><Button size="sm" variant="ghost" onClick={() => setAll((x) => !x)}>{all ? 'Ver menos' : `Ver todas (${harvests.length})`}</Button></div>}
          </div>
        )}
      </Card>
      <p className="text-[11.5px] text-faint mt-3">Al {date(today)}. Las bolsas y big bags se calculan con los pesos de Configuración (o los de cada carga).</p>

      {form?.k === 'harvest' && <HarvestForm lotId={form.lotId} onClose={() => setForm(null)} />}
      {form?.k === 'loc' && <FieldLocationForm onClose={() => setForm(null)} />}
      {form?.k === 'move' && <StockMoveForm from={form.from} productId={form.productId} onClose={() => setForm(null)} />}
      {form?.k === 'shrink' && <ShrinkForm locationId={form.locationId} productId={form.productId} onClose={() => setForm(null)} />}
    </div>
  )
}
