import { useMemo, useState } from 'react'
import { Droplets, FileText, LandPlot, Pencil, Plus } from 'lucide-react'
import { useStore } from '@/data/store'
import { productLabel } from '@/data/selectors'
import { TENURE_LABEL, type TenureKind } from '@/data/types'
import { Badge, Button, Card, EmptyState, FilterSelect, Metric, PageHeader, Select, useToast } from '@/components/ui'
import { FieldForm, PlotForm } from '@/components/forms/production'
import { MediaGallery } from '@/components/media'
import { plotRotation, setTenancy, tenancyOf, waterSummary } from '@/lib/land'
import { money, number, plural } from '@/lib/format'
import { cn } from '@/lib/utils'

const TENURE_TONE: Record<TenureKind, 'neutral' | 'info' | 'warning' | 'positive'> = { propio: 'positive', arrendado: 'warning', cedido: 'info', medieria: 'neutral' }

/** Establecimientos (RENSPA, superficie, riego) y lotes físicos con su rotación y tenencia por campaña. */
export function Tierras() {
  const { db, today, transact } = useStore()
  const toast = useToast()
  const current = db.campaigns.find((c) => c.status === 'En curso') ?? db.campaigns.at(-1)
  const [campaignId, setCampaignId] = useState(current?.id ?? '')
  const [form, setForm] = useState<{ k: 'field' | 'plot'; id?: string; fieldId?: string } | null>(null)
  const [docs, setDocs] = useState<string | null>(null)
  const campaigns = [...db.campaigns].sort((a, b) => a.startDate.localeCompare(b.startDate))
  const totals = useMemo(() => {
    const ha = db.fields.reduce((s, f) => s + f.hectares, 0)
    const irr = db.fields.reduce((s, f) => s + (f.irrigableHa ?? 0), 0)
    const ts = db.tenancies.filter((t) => t.campaignId === campaignId)
    const haOf = (k: TenureKind) => ts.filter((t) => t.kind === k).reduce((s, t) => s + (db.plots.find((p) => p.id === t.plotId)?.hectares ?? 0), 0)
    return { ha, irr, own: haOf('propio'), rented: haOf('arrendado'), ceded: haOf('cedido') }
  }, [db, campaignId])
  const changeTenure = (plotId: string, kind: TenureKind) => {
    transact((d) => setTenancy(d, plotId, campaignId, kind, tenancyOf(d, plotId, campaignId)?.leaseId))
    toast({ tone: 'success', title: `Tenencia: ${TENURE_LABEL[kind]}` })
  }

  return (
    <div>
      <PageHeader eyebrow={<><LandPlot className="size-3.5" /> Producción</>} title="Tierras"
        description="Establecimientos y lotes físicos: superficie, suelo, riego, rotación de cultivos y tenencia en cada campaña."
        actions={<><Button icon={<Plus className="size-4" />} onClick={() => setForm({ k: 'field' })}>Nuevo establecimiento</Button><Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setForm({ k: 'plot' })}>Nuevo lote físico</Button></>} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <Metric label="Superficie total" value={`${number(totals.ha)} ha`} sub={`${plural(db.fields.length, 'establecimiento', 'establecimientos')} · ${plural(db.plots.length, 'lote', 'lotes')}`} />
        <Metric label="Regable" value={`${number(totals.irr)} ha`} sub={totals.ha ? `${Math.round((totals.irr / totals.ha) * 100)}% del total` : undefined} />
        <Metric label="Propio en la campaña" value={`${number(totals.own)} ha`} />
        <Metric label="Arrendado / cedido" value={`${number(totals.rented)} / ${number(totals.ceded)} ha`} />
      </div>
      <div className="flex items-center gap-2 mb-3">
        <FilterSelect required label="Tenencia de la campaña" value={campaignId} onChange={(v) => v && setCampaignId(v)} options={db.campaigns.map((c) => ({ value: c.id, label: c.name }))} />
      </div>

      {db.fields.length === 0 ? (
        <Card className="py-14"><EmptyState icon={<LandPlot />} title="Todavía no hay establecimientos" description="Creá el primero con su superficie y RENSPA." action={<Button variant="primary" onClick={() => setForm({ k: 'field' })}>Nuevo establecimiento</Button>} /></Card>
      ) : (
        <div className="flex flex-col gap-5">
          {db.fields.map((f) => {
            const plots = db.plots.filter((p) => p.fieldId === f.id)
            const w = waterSummary(db, f.id, today)
            const assigned = plots.reduce((s, p) => s + p.hectares, 0)
            return (
              <Card key={f.id} className="overflow-hidden">
                <div className="px-5 pt-5 pb-3 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2"><h2 className="text-[17px] font-semibold text-ink">{f.name}</h2><Badge tone={f.tenure === 'Propio' ? 'positive' : 'warning'}>{f.tenure}</Badge></div>
                    <div className="text-[12.5px] text-muted mt-0.5">{f.location} · RENSPA {f.renspa || <span className="text-warning">sin cargar</span>}</div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" icon={<FileText className="size-3.5" />} aria-expanded={docs === f.id} onClick={() => setDocs(docs === f.id ? null : f.id)}>Documentos</Button>
                    <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => setForm({ k: 'field', id: f.id })}>Editar</Button>
                    <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setForm({ k: 'plot', fieldId: f.id })}>Lote</Button>
                  </div>
                </div>
                <div className="px-5 pb-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-[12.5px]">
                  <div><div className="text-muted">Superficie</div><div className="text-[15px] font-semibold tabular text-ink">{number(f.hectares)} ha</div><div className="text-faint">{number(assigned)} ha en lotes</div></div>
                  <div><div className="text-muted">Regable</div><div className="text-[15px] font-semibold tabular text-ink">{f.irrigableHa !== undefined ? `${number(f.irrigableHa)} ha` : '—'}</div></div>
                  <div><div className="text-muted flex items-center gap-1"><Droplets className="size-3" />Derecho de riego</div><div className="text-[15px] font-semibold tabular text-ink">{w.rightHa ? `${number(w.rightHa)} ha` : '—'}</div><div className="text-faint">{number(w.hoursYear)} h de turno en 12 meses</div></div>
                  <div><div className="text-muted">Canon adeudado</div><div className={cn('text-[15px] font-semibold tabular', w.overdue > 0 ? 'text-negative' : 'text-ink')}>{money(w.owed)}</div>{w.overdue > 0 && <div className="text-negative">{money(w.overdue)} vencido</div>}</div>
                </div>
                {docs === f.id && <div className="px-5 pb-4"><MediaGallery kind="field" refId={f.id} title="Documentos del establecimiento" hint="Escritura, plano, certificado de RENSPA, contratos." accept="image/*,application/pdf" /></div>}
                {plots.length === 0 ? (
                  <p className="px-5 pb-5 text-[13px] text-muted">Sin lotes físicos cargados.</p>
                ) : (
                  <div className="overflow-x-auto border-t border-line">
                    <table className="w-full text-[13px]">
                      <thead><tr className="bg-subtle text-[12px] text-muted">
                        <th className="text-left font-medium px-4 py-2.5">Lote</th>
                        <th className="text-right font-medium px-4 py-2.5">Sup.</th>
                        <th className="text-left font-medium px-4 py-2.5 hidden md:table-cell">Suelo</th>
                        <th className="text-left font-medium px-4 py-2.5">Rotación (campañas)</th>
                        <th className="text-left font-medium px-4 py-2.5">Tenencia</th>
                        <th><span className="sr-only">Acciones</span></th>
                      </tr></thead>
                      <tbody>
                        {plots.map((p) => {
                          const rot = plotRotation(db, p.id)
                          const t = tenancyOf(db, p.id, campaignId)
                          return (
                            <tr key={p.id} className="border-t border-line/60 align-top">
                              <td className="px-4 py-2.5"><div className="font-medium text-ink">{p.name}</div><div className="text-[12px] text-muted">{p.irrigable ? 'Regable' : 'Secano'}</div></td>
                              <td className="px-4 py-2.5 text-right tabular whitespace-nowrap">{number(p.hectares)} ha</td>
                              <td className="px-4 py-2.5 hidden md:table-cell text-ink-2">{p.soilType || '—'}</td>
                              <td className="px-4 py-2.5">
                                <div className="flex flex-wrap gap-1">
                                  {campaigns.map((c) => {
                                    const l = rot.find((x) => x.campaignId === c.id)
                                    return <span key={c.id} title={c.name} className={cn('text-[11.5px] px-2 py-0.5 rounded-full border whitespace-nowrap', l ? 'border-brand-300 text-ink-2 bg-brand-50' : 'border-dashed border-line text-faint')}>{c.name.replace('Campaña ', '')}: {l ? productLabel(db.products.find((x) => x.id === l.productId)).replace('Cebolla ', 'Ceb. ') : 'sin siembra'}</span>
                                  })}
                                </div>
                              </td>
                              <td className="px-4 py-2.5">
                                <Select value={t?.kind ?? ''} onChange={(e) => changeTenure(p.id, e.target.value as TenureKind)} className={cn('h-8 w-auto text-[12.5px]', !t && 'text-faint')} aria-label={`Tenencia de ${p.name}`}>
                                  {!t && <option value="">Sin definir</option>}
                                  {(Object.keys(TENURE_LABEL) as TenureKind[]).map((k) => <option key={k} value={k}>{TENURE_LABEL[k]}</option>)}
                                </Select>
                                {t && t.kind !== 'propio' && <div className="mt-1"><Badge tone={TENURE_TONE[t.kind]}>{t.leaseId ? db.leases.find((l) => l.id === t.leaseId)?.number ?? 'contrato' : 'sin contrato'}</Badge></div>}
                              </td>
                              <td className="px-2 py-2.5"><Button size="icon-sm" variant="ghost" aria-label={`Editar ${p.name}`} onClick={() => setForm({ k: 'plot', id: p.id })}><Pencil className="size-3.5" /></Button></td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            )
          })}
        </div>
      )}
      {form?.k === 'field' && <FieldForm id={form.id} onClose={() => setForm(null)} />}
      {form?.k === 'plot' && <PlotForm id={form.id} fieldId={form.fieldId} onClose={() => setForm(null)} />}
    </div>
  )
}
