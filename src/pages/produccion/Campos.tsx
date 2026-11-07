import { useMemo, useState } from 'react'
import { MapPin, MoreHorizontal, Pencil, Plus, Sprout, Tractor, Trash2 } from 'lucide-react'
import { useStore } from '@/data/store'
import { lotStats, type LotStats } from '@/data/production'
import { LOT_STATUSES, type LotStatus } from '@/data/types'
import { Badge, Button, Card, DataTable, FilterSelect, MenuItem, PageHeader, Popover, Progress, SearchInput, Toolbar, useConfirm, useToast, type Column, type Tone } from '@/components/ui'
import { FieldForm, HarvestForm, LotForm } from '@/components/forms/production'
import { date, kg, number } from '@/lib/format'
import { cn, matches } from '@/lib/utils'

export const lotTone = (s: LotStatus): Tone => (s === 'Cosechado' ? 'neutral' : s === 'En crecimiento' ? 'positive' : s === 'En cosecha' ? 'warning' : s === 'Sembrado' ? 'brand' : 'info')

type Form = { k: 'field'; id?: string } | { k: 'lot'; id?: string; fieldId?: string } | { k: 'harvest'; lotId?: string } | null

export function Campos() {
  const { db, idx, remove } = useStore()
  const confirm = useConfirm()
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
      remove('lots', s.lot.id)
      toast({ tone: 'success', title: 'Lote eliminado' })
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

  return (
    <div>
      <PageHeader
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
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        {db.fields.map((f) => {
          const lots = db.lots.filter((l) => l.fieldId === f.id && (!campaign || l.campaignId === campaign))
          const used = lots.reduce((s, l) => s + l.hectares, 0)
          const crops = [...new Set(lots.map((l) => idx.byId.product.get(l.productId)?.variety))].filter(Boolean)
          return (
            <Card key={f.id} padded className={cn('cursor-pointer transition-shadow hover:shadow-pop', field === f.id && 'ring-2 ring-brand-400/50')}>
              <div onClick={() => setField(field === f.id ? '' : f.id)}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[15px] font-semibold text-ink">{f.name}</div>
                    <div className="text-[12.5px] text-muted flex items-center gap-1 mt-0.5"><MapPin className="size-3.5" />{f.location}</div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Badge tone={f.tenure === 'Propio' ? 'brand' : 'info'}>{f.tenure}</Badge>
                    <Button variant="ghost" size="icon-sm" aria-label="Editar campo" onClick={(e) => { e.stopPropagation(); setForm({ k: 'field', id: f.id }) }}><Pencil className="size-3.5" /></Button>
                  </div>
                </div>
                <div className="flex items-baseline gap-1.5 mt-4">
                  <span className="text-[22px] font-semibold tabular">{number(used)}</span>
                  <span className="text-[13px] text-muted">de {number(f.hectares)} ha en uso</span>
                </div>
                <Progress value={(used / f.hectares) * 100} className="mt-2" />
                <div className="flex items-center justify-between mt-3 text-[12.5px] text-muted">
                  <span>{lots.length} lotes</span>
                  <span className="truncate ml-2">{crops.join(' · ') || 'Sin cultivos'}</span>
                </div>
              </div>
            </Card>
          )
        })}
      </div>
      <Card className="overflow-hidden">
        <Toolbar>
          <FilterSelect label="Campaña" value={campaign} onChange={setCampaign} options={db.campaigns.map((c) => ({ value: c.id, label: c.name }))} />
          <FilterSelect label="Campo" value={field} onChange={setField} options={db.fields.map((c) => ({ value: c.id, label: c.name }))} />
          <FilterSelect label="Estado" value={status} onChange={setStatus} options={LOT_STATUSES.map((s) => ({ value: s, label: s }))} />
          <SearchInput value={q} onChange={setQ} placeholder="Buscar lote o cultivo…" className="w-full sm:w-56 sm:ml-auto" />
        </Toolbar>
        <DataTable key={`${campaign}${field}${status}${q}`} rows={rows.map((r) => ({ ...r, id: r.lot.id }))} columns={cols} pageSize={15} defaultSort={{ key: 'lot', dir: 'asc' }}
          onRowClick={(s) => setForm({ k: 'lot', id: s.lot.id })}
          footer={<tr className="bg-subtle font-medium"><td className="px-4 py-3" colSpan={2}>Total {rows.length} lotes</td><td className="px-4 py-3 text-right tabular">{number(rows.reduce((s, r) => s + r.lot.hectares, 0))} ha</td><td colSpan={6} /></tr>} />
      </Card>
      {form?.k === 'field' && <FieldForm id={form.id} onClose={() => setForm(null)} />}
      {form?.k === 'lot' && <LotForm id={form.id} fieldId={field || undefined} campaignId={campaign || undefined} onClose={() => setForm(null)} />}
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
