import { LotHistory } from '@/components/production/LotHistory'
import { lazy, Suspense, useMemo, useState } from 'react'
import { MapPin, MoreHorizontal, Pencil, Plus, Sprout, Tractor, Trash2 } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUndoableRemove } from '@/lib/useUndo'
import { lotStats, type LotStats } from '@/data/production'
import { LOT_STATUSES, type LotStatus } from '@/data/types'
import { Badge, Button, Card, DataTable, EmptyState, FilterSelect, MenuItem, PageHeader, Popover, SearchInput, Tabs, Tip, useConfirm, useToast, type Column, type Tone } from '@/components/ui'
import { productLabel } from '@/data/selectors'
import { useListView } from '../Ventas'
import { MediaCover } from '@/components/media'
import { InlineSelect } from '@/components/operations'
import { FieldForm, HarvestForm, LotForm } from '@/components/forms/production'
import { date, diffDays, kg, moneyShort, number, tons } from '@/lib/format'
import { cn, matches } from '@/lib/utils'

/** Color por cultivo (misma paleta categórica de los gráficos). */
const FieldMap = lazy(() => import('@/components/FieldMap'))

export const CROP_COLORS: Record<string, string> = { 'p-val': '#1f8a5b', 'p-mor': '#6250d6', 'p-zap': '#eda100' }

export const lotTone = (s: LotStatus): Tone => (s === 'Cosechado' ? 'neutral' : s === 'En crecimiento' ? 'positive' : s === 'En cosecha' ? 'warning' : s === 'Sembrado' ? 'brand' : 'info')

type Form = { k: 'field'; id?: string } | { k: 'lot'; id?: string; fieldId?: string } | { k: 'harvest'; lotId?: string } | null

export function Campos() {
  const [hist, setHist] = useState<string | null>(null)
  const { db, idx, today, update } = useStore()
  const confirm = useConfirm()
  const undoRemove = useUndoableRemove()
  const toast = useToast()
  const [form, setForm] = useState<Form>(null)
  const active = db.campaigns.find((c) => c.status === 'En curso')
  const [campaign, setCampaign] = useState(active?.id ?? '')
  const [field, setField] = useState('')
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const stats = useMemo(() => lotStats(db, idx), [db, idx])
  const rows = stats.filter((s) => (!campaign || s.lot.campaignId === campaign) && (!field || s.lot.fieldId === field) && (!status || s.lot.status === status) && matches(q, s.lot.name, s.fieldName, s.productName))

  const delLot = async (s: LotStats) => {
    const used = db.harvests.some((h) => h.lotId === s.lot.id) || db.movements.some((m) => m.lotId === s.lot.id) || db.crewJobs.some((j) => j.lotId === s.lot.id)
    if (used) { toast({ tone: 'error', title: 'No se puede eliminar el lote', description: 'Tiene cosechas, gastos o trabajos asociados.' }); return }
    if (await confirm({ title: 'Eliminar lote', description: <>Se eliminará <b>{s.fieldName} · {s.lot.name}</b>.</>, danger: true, confirmLabel: 'Eliminar' })) {
      undoRemove('lots', s.lot.id, 'Lote eliminado')
    }
  }

  const cols: Column<LotStats>[] = [
    { key: 'lot', header: 'Lote', sort: (s) => s.fieldName + s.lot.name, cell: (s) => <div className="min-w-[150px]"><div className="text-ink font-medium">{s.fieldName} · {s.lot.name}</div><div className="text-[12px] text-muted">{s.campaignName}</div></div> },
    { key: 'crop', header: 'Cultivo', sort: (s) => s.productName, cell: (s) => <span className="whitespace-nowrap">{s.productName}</span> },
    { key: 'ha', header: 'Superficie', align: 'right', sort: (s) => s.lot.hectares, cell: (s) => `${number(s.lot.hectares)} ha` },
    { key: 'sow', header: 'Siembra', sort: (s) => s.lot.sowingDate, cell: (s) => <span className="text-muted whitespace-nowrap">{s.lot.sowingDate ? date(s.lot.sowingDate) : '—'}</span>, hideBelow: 'lg' },
    { key: 'irr', header: 'Riego', cell: (s) => <span className="text-muted">{s.lot.irrigation}</span>, hideBelow: 'xl' },
    { key: 'yield', header: 'Rinde (kg/ha)', align: 'right', sort: (s) => s.yieldKgHa, cell: (s) => <div className="whitespace-nowrap">{s.harvestedKg ? <span className={cn('font-medium', s.yieldKgHa >= s.lot.expectedYieldKgHa ? 'text-positive' : 'text-ink')}>{number(s.yieldKgHa)}</span> : <span className="text-faint">—</span>}<div className="text-[12px] text-muted">esp. {number(s.lot.expectedYieldKgHa)}</div></div>, hideBelow: 'md' },
    { key: 'kg', header: 'Cosechado', align: 'right', sort: (s) => s.harvestedKg, cell: (s) => (s.harvestedKg ? kg(s.harvestedKg) : <span className="text-faint">—</span>), hideBelow: 'sm' },
    { key: 'status', header: 'Estado', sort: (s) => s.lot.status, cell: (s) => <Badge tone={lotTone(s.lot.status)} dot>{s.lot.status}</Badge> },
    { key: 'a', header: '', width: '48px', cell: (s) => <LotMenu onEdit={() => setForm({ k: 'lot', id: s.lot.id })} onHarvest={() => setForm({ k: 'harvest', lotId: s.lot.id })} onDelete={() => delLot(s)} canHarvest={!['En preparación', 'En descanso'].includes(s.lot.status)} /> },
  ]

  const [view, setView] = useListView('agromanager:lotes-view')
  const [mapView, setMapView] = useState<'mapa' | 'esquema'>(() => { try { return (localStorage.getItem('agromanager:campos-map') as 'mapa' | 'esquema') ?? 'mapa' } catch { return 'mapa' } })
  const setMapViewP = (v: 'mapa' | 'esquema') => { setMapView(v); try { localStorage.setItem('agromanager:campos-map', v) } catch { /* noop */ } }
  const crop = (pid: string) => CROP_COLORS[pid] ?? '#9ca19a'
  const cycle = (s: LotStats) => {
    const c = idx.byId.campaign.get(s.lot.campaignId)
    if (!s.lot.sowingDate || !c?.endDate) return null
    if (s.lot.status === 'Cosechado') return 100
    return Math.max(0, Math.min(100, (diffDays(today, s.lot.sowingDate) / Math.max(1, diffDays(c.endDate, s.lot.sowingDate))) * 100))
  }

  return (
    <div>
      <PageHeader
        eyebrow={<><Sprout className="size-3.5" /> Producción</>}
        title="Campos y lotes"
        description="Superficie, cultivos y estado de cada lote. Las cosechas ingresan al stock como producción propia."
        actions={
          <>
            <Button icon={<Tractor className="size-4" />} onClick={() => setForm({ k: 'harvest' })}>Registrar cosecha</Button>
            <Button icon={<Plus className="size-4" />} onClick={() => setForm({ k: 'field' })}>Nuevo campo</Button>
            <Button variant="primary" icon={<Sprout className="size-4" />} onClick={() => setForm({ k: 'lot' })}>Nuevo lote</Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex flex-wrap gap-2">
          <Tabs value={campaign} onChange={setCampaign} items={[...db.campaigns.map((c) => ({ value: c.id, label: c.name })), { value: '', label: 'Todas' }]} />
          <Tabs value={mapView} onChange={setMapViewP} items={[{ value: 'mapa', label: 'Mapa satelital' }, { value: 'esquema', label: 'Esquema' }]} />
        </div>
        <div className="flex flex-wrap gap-3 text-[12px] text-muted">
          {Object.entries(CROP_COLORS).filter(([pid]) => db.lots.some((l) => l.productId === pid)).map(([pid, c]) => (
            <span key={pid} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-[3px]" style={{ background: c }} />{productLabel(idx.byId.product.get(pid))}</span>
          ))}
          <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] bg-[repeating-linear-gradient(45deg,#e2e2dc_0,#e2e2dc_2px,transparent_2px,transparent_5px)] border border-line" />Superficie libre</span>
        </div>
      </div>

      {mapView === 'mapa' && (
        <div className="mb-7">
          <Suspense fallback={<div className="skeleton h-[440px] rounded-2xl" />}>
            <FieldMap lots={db.lots.filter((l) => (!campaign || l.campaignId === campaign) && (!field || l.fieldId === field))} onLotClick={(id) => setHist(id)} height={440} />
          </Suspense>
          <p className="text-[12px] text-faint mt-2">Pasá el cursor por un lote para ver sus datos y hacé clic para editarlo. Los contornos de la demo son ficticios: dibujá los tuyos con “Dibujar contorno de…”.</p>
        </div>
      )}
      {/* Esquema de campos: cada campo dividido por sus lotes según superficie */}
      <div className={cn('grid grid-cols-1 lg:grid-cols-3 gap-4 mb-7 stagger', mapView === 'mapa' && 'hidden')}>
        {db.fields.map((f) => {
          const lots = db.lots.filter((l) => l.fieldId === f.id && (!campaign || l.campaignId === campaign))
          const used = lots.reduce((s, l) => s + l.hectares, 0)
          const free = Math.max(0, f.hectares - used)
          const selected = field === f.id
          return (
            <Card key={f.id} className={cn('overflow-hidden transition-shadow', selected && 'ring-2 ring-brand-400/50')}>
              <div className="px-5 pt-4 flex items-start justify-between gap-2">
                <button onClick={() => setField(selected ? '' : f.id)} className="text-left cursor-pointer min-w-0">
                  <div className="text-[15px] font-semibold text-ink">{f.name}</div>
                  <div className="text-[12.5px] text-muted flex items-center gap-1 mt-0.5"><MapPin className="size-3.5" />{f.location}</div>
                </button>
                <div className="flex items-center gap-1">
                  <Badge tone={f.tenure === 'Propio' ? 'brand' : 'info'}>{f.tenure}</Badge>
                  <Button variant="ghost" size="icon-sm" aria-label="Editar campo" onClick={() => setForm({ k: 'field', id: f.id })}><Pencil className="size-3.5" /></Button>
                </div>
              </div>
              <div className="mx-5 mt-4 h-[110px] rounded-xl overflow-hidden flex gap-[3px] bg-surface p-[3px] ring-1 ring-line">
                {lots.map((l) => {
                  const st = stats.find((x) => x.lot.id === l.id)
                  return (
                    <Tip key={l.id} style={{ flexGrow: l.hectares, flexBasis: 0, minWidth: 34 }} className="min-w-0"
                      content={<><b>{l.name}</b> · {productLabel(idx.byId.product.get(l.productId))}<br />{l.hectares} ha · {l.status}{st && st.cost > 0 && <><br />Costo {moneyShort(st.cost)}</>}</>}>
                      <button onClick={() => setHist(l.id)} className="relative w-full h-full rounded-lg text-left p-2 cursor-pointer transition-[filter] hover:brightness-95" style={{ background: `${crop(l.productId)}26`, boxShadow: `inset 0 0 0 1.5px ${crop(l.productId)}66` }}>
                        <span className="block text-[12px] font-semibold text-ink truncate">{l.name.replace('Lote ', 'L')}</span>
                        <span className="block text-[11px] text-ink-2/80 tabular">{l.hectares} ha</span>
                        <span className="absolute bottom-1.5 left-2 size-1.5 rounded-full" style={{ background: crop(l.productId) }} />
                      </button>
                    </Tip>
                  )
                })}
                {free > 0 && (
                  <button onClick={() => setForm({ k: 'lot', fieldId: f.id } as Form)} title="Superficie libre: crear un lote" style={{ flexGrow: free, flexBasis: 0, minWidth: 34 }}
                    className="rounded-lg grid place-items-center text-[11px] text-muted bg-[repeating-linear-gradient(45deg,#ececE6_0,#ececE6_3px,transparent_3px,transparent_8px)] hover:text-ink cursor-pointer">
                    <span className="bg-surface/90 rounded px-1.5 py-0.5">{number(free)} ha libres</span>
                  </button>
                )}
              </div>
              <div className="px-5 py-4 flex items-center justify-between text-[12.5px]">
                <span className="text-muted"><b className="text-ink tabular">{number(used)}</b> de {number(f.hectares)} ha en uso</span>
                <span className="text-muted">{lots.length} lote{lots.length === 1 ? '' : 's'}</span>
              </div>
            </Card>
          )
        })}
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
        <div>
          <h2 className="text-[17px] font-semibold text-ink tracking-[-0.01em]">Lotes</h2>
          <p className="text-[12.5px] text-muted mt-0.5">{rows.length} lotes · {number(rows.reduce((s, r) => s + r.lot.hectares, 0))} ha</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FilterSelect label="Campo" value={field} onChange={setField} options={db.fields.map((c) => ({ value: c.id, label: c.name }))} />
          <FilterSelect label="Estado" value={status} onChange={setStatus} options={LOT_STATUSES.map((s) => ({ value: s, label: s }))} />
          <SearchInput value={q} onChange={setQ} placeholder="Buscar lote o cultivo…" className="w-full sm:w-52" />
          <Tabs value={view} onChange={setView} items={[{ value: 'lista', label: 'Tarjetas' }, { value: 'tabla', label: 'Tabla' }]} />
        </div>
      </div>

      {view === 'tabla' ? (
        <Card className="overflow-hidden">
          <DataTable key={`${campaign}${field}${status}${q}`} rows={rows.map((r) => ({ ...r, id: r.lot.id }))} columns={cols} pageSize={15} defaultSort={{ key: 'lot', dir: 'asc' }}
            onRowClick={(s) => setHist(s.lot.id)}
            footer={<tr className="bg-subtle font-medium"><td className="px-4 py-3" colSpan={2}>Total {rows.length} lotes</td><td className="px-4 py-3 text-right tabular">{number(rows.reduce((s, r) => s + r.lot.hectares, 0))} ha</td><td colSpan={6} /></tr>} />
        </Card>
      ) : rows.length === 0 ? (
        <Card className="py-14"><EmptyState art="field" icon={<Sprout />} title="No hay lotes" description="No se encontraron lotes con estos filtros." action={<Button variant="primary" icon={<Sprout className="size-4" />} onClick={() => setForm({ k: 'lot' })}>Nuevo lote</Button>} /></Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4 stagger">
          {[...rows].sort((a, b) => (a.fieldName + a.lot.name).localeCompare(b.fieldName + b.lot.name)).map((s) => {
            const cyc = cycle(s)
            const yieldPct = s.harvestedKg ? (s.yieldKgHa / s.lot.expectedYieldKgHa) * 100 : null
            const canHarvest = !['En preparación', 'En descanso'].includes(s.lot.status)
            return (
              <Card key={s.lot.id} className="overflow-hidden lift">
                <div className="h-1" style={{ background: crop(s.lot.productId) }} />
                <MediaCover kind="lot" refId={s.lot.id} className="h-36">
                  <span className="absolute bottom-2 left-2 rounded-md bg-black/55 text-white text-[11px] px-1.5 py-0.5 backdrop-blur">Última foto</span>
                </MediaCover>
                <div className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <button className="text-left min-w-0 cursor-pointer" title="Ver historia del lote" onClick={() => setHist(s.lot.id)}>
                      <div className="text-[15px] font-semibold text-ink truncate">{s.fieldName} · {s.lot.name}</div>
                      <div className="text-[12.5px] text-muted">{s.productName} · {number(s.lot.hectares)} ha · {s.lot.irrigation}</div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <InlineSelect label="Estado del lote" value={s.lot.status} options={LOT_STATUSES} tone={lotTone(s.lot.status) === 'brand' ? 'positive' : (lotTone(s.lot.status) as 'neutral' | 'positive' | 'warning' | 'info')} onChange={(st) => { update('lots', s.lot.id, { status: st }); toast({ tone: 'success', title: `${s.fieldName} · ${s.lot.name}: ${st.toLowerCase()}` }) }} />
                      <LotMenu onEdit={() => setForm({ k: 'lot', id: s.lot.id })} onHarvest={() => setForm({ k: 'harvest', lotId: s.lot.id })} onDelete={() => delLot(s)} canHarvest={canHarvest} />
                    </div>
                  </div>
                  <div className="mt-4">
                    <div className="flex justify-between text-[11.5px] text-muted mb-1.5">
                      <span>{s.lot.sowingDate ? `Siembra ${date(s.lot.sowingDate)}` : 'Sin fecha de siembra'}</span>
                      <span>{cyc === null ? '—' : s.lot.status === 'Cosechado' ? 'Ciclo completo' : `${Math.round(cyc)}% de la campaña`}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-ink/[0.06] overflow-hidden"><div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${cyc ?? 0}%`, background: crop(s.lot.productId) }} /></div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 mt-4 text-[11.5px]">
                    <div><div className="text-muted">{s.harvestedKg ? 'Cosechado' : 'Esperado'}</div><div className="text-[14px] font-semibold tabular text-ink">{tons(s.harvestedKg || s.expectedKg)}</div></div>
                    <div><div className="text-muted">Rinde</div><div className={cn('text-[14px] font-semibold tabular', yieldPct !== null && (yieldPct >= 100 ? 'text-positive' : 'text-warning'))}>{s.harvestedKg ? `${number(s.yieldKgHa / 1000)} t/ha` : `${number(s.lot.expectedYieldKgHa / 1000)} t/ha`}</div><div className="text-faint">{yieldPct !== null ? `${number(yieldPct)}% de lo esperado` : 'esperado'}</div></div>
                    <div><div className="text-muted">Costo</div><div className="text-[14px] font-semibold tabular text-ink">{moneyShort(s.cost)}</div><div className="text-faint">{s.cost ? `${moneyShort(s.costPerHa)}/ha` : 'sin gastos'}</div></div>
                  </div>
                  {canHarvest && s.lot.status !== 'Cosechado' && (
                    <Button size="sm" className="w-full justify-center mt-4" icon={<Tractor className="size-3.5" />} onClick={() => setForm({ k: 'harvest', lotId: s.lot.id })}>Registrar cosecha</Button>
                  )}
                </div>
              </Card>
            )
          })}
        </div>
      )}
      {form?.k === 'field' && <FieldForm id={form.id} onClose={() => setForm(null)} />}
      {hist && <LotHistory id={hist} onClose={() => setHist(null)} onEdit={() => { setForm({ k: 'lot', id: hist }); setHist(null) }} />}
      {form?.k === 'lot' && <LotForm id={form.id} fieldId={form.fieldId ?? (field || undefined)} campaignId={campaign || undefined} onClose={() => setForm(null)} />}
      {form?.k === 'harvest' && <HarvestForm lotId={form.lotId} onClose={() => setForm(null)} />}
    </div>
  )
}

function LotMenu({ onEdit, onHarvest, onDelete, canHarvest }: { onEdit: () => void; onHarvest: () => void; onDelete: () => void; canHarvest: boolean }) {
  const [open, setOpen] = useState(false)
  const run = (f: () => void) => () => { setOpen(false); f() }
  return (
    <div onClick={(e) => e.stopPropagation()}>
      <Popover open={open} onClose={() => setOpen(false)} anchor={<Button variant="ghost" size="icon-sm" aria-label="Acciones" onClick={() => setOpen(!open)}><MoreHorizontal className="size-4" /></Button>}>
        <MenuItem icon={<Pencil />} onClick={run(onEdit)}>Editar lote</MenuItem>
        {canHarvest && <MenuItem icon={<Tractor />} onClick={run(onHarvest)}>Registrar cosecha</MenuItem>}
        <MenuItem danger icon={<Trash2 />} onClick={run(onDelete)}>Eliminar</MenuItem>
      </Popover>
    </div>
  )
}
