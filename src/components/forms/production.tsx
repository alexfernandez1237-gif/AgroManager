import { Map as MapIcon, Sprout, Tractor, UserCog, CalendarRange, Hammer, HandCoins, Trash2 } from 'lucide-react'
import { useStore } from '@/data/store'
import { CROP_GROUPS, HARVEST_QUALITIES, LABOR_TYPES, LOT_STATUSES, ZONE_CROPS, type BedType, type Campaign, type CampaignStatus, type HarvestQuality, type LaborType, type LotStatus, type SowingCycle, type UnitKey } from '@/data/types'
import { crewJobBalance, crewJobTotal, productLabel } from '@/data/selectors'
import { useUI } from '@/components/layout/ui-state'
import { useUndoableRemove } from '@/lib/useUndo'
import { Button, Checkbox, Field, Input, Modal, NumberInput, Select, Textarea, useConfirm, useToast } from '@/components/ui'
import { useForm, num, positive, required } from '@/lib/useForm'
import { kg, money } from '@/lib/format'
import { uid } from '@/lib/utils'
import { setTenancy, tenancyOf } from '@/lib/land'
import { SummaryBox } from './shared'
import { MediaGallery, SinglePhoto } from '@/components/media'
import { useState } from 'react'
import { ProductForm } from './ProductForm'
import { FieldLocationForm } from './fieldwork'
import { QtyField, unitWeight } from './trade-inputs'
import { formatQty } from '@/lib/units'

const footer = (onClose: () => void, save: () => void, label: string) => (
  <><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save}>{label}</Button></>
)

export function FieldForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const { db, insert, update } = useStore()
  const toast = useToast()
  const ex = db.fields.find((f) => f.id === id)
  const f = useForm({ name: ex?.name ?? '', location: ex?.location ?? '', hectares: (ex?.hectares ?? '') as number | '', tenure: ex?.tenure ?? 'Propio', notes: ex?.notes ?? '', renspa: ex?.renspa ?? '', irrigableHa: (ex?.irrigableHa ?? '') as number | '' })
  const v = f.values
  const save = () => {
    if (!f.validate({ name: required('El nombre'), hectares: positive('La superficie'), irrigableHa: (x) => (x !== '' && num(x) > num(v.hectares) ? 'No puede superar la superficie total' : undefined), renspa: (x) => (x && !/^[\d./-]{6,}$/.test(String(x).trim()) ? 'Revisá el formato del RENSPA (números, puntos y barra)' : undefined) })) return
    const data = { name: v.name.trim(), location: v.location.trim(), hectares: num(v.hectares), tenure: v.tenure as 'Propio' | 'Arrendado', notes: v.notes, renspa: v.renspa.trim() || undefined, irrigableHa: v.irrigableHa === '' ? undefined : num(v.irrigableHa) }
    if (ex) update('fields', ex.id, data)
    else insert('fields', { ...data, id: uid('f-') })
    toast({ tone: 'success', title: ex ? 'Campo actualizado' : 'Campo creado', description: data.name })
    onClose()
  }
  return (
    <Modal open onClose={onClose} icon={<MapIcon className="size-4.5" />} title={ex ? 'Editar campo' : 'Nuevo campo'} footer={footer(onClose, save, ex ? 'Guardar' : 'Crear campo')}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Nombre" required error={f.errors.name}><Input value={v.name} onChange={(e) => f.set('name', e.target.value)} invalid={!!f.errors.name} autoFocus /></Field>
        <Field label="Ubicación"><Input value={v.location} onChange={(e) => f.set('location', e.target.value)} placeholder="Localidad, partido" /></Field>
        <Field label="Superficie total" required error={f.errors.hectares}><NumberInput value={v.hectares} onChange={(x) => f.set('hectares', x)} suffix="ha" invalid={!!f.errors.hectares} /></Field>
        <Field label="Superficie regable" error={f.errors.irrigableHa}><NumberInput value={v.irrigableHa} onChange={(x) => f.set('irrigableHa', x)} suffix="ha" invalid={!!f.errors.irrigableHa} /></Field>
        <Field label="N° de RENSPA" error={f.errors.renspa} hint="Registro de SENASA del establecimiento."><Input value={v.renspa} onChange={(e) => f.set('renspa', e.target.value)} placeholder="06.876.0.00412/00" invalid={!!f.errors.renspa} /></Field>
        <Field label="Tenencia general" hint="La tenencia de cada lote se fija por campaña."><Select value={v.tenure} onChange={(e) => f.set('tenure', e.target.value as 'Propio' | 'Arrendado')}><option>Propio</option><option>Arrendado</option></Select></Field>
        <Field label="Observaciones" className="sm:col-span-2"><Textarea rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} /></Field>
      </div>
    </Modal>
  )
}

export function LotForm({ id, fieldId, campaignId, onClose }: { id?: string; fieldId?: string; campaignId?: string; onClose: () => void }) {
  const { db, transact } = useStore()
  const toast = useToast()
  const ex = db.lots.find((l) => l.id === id)
  const active = db.campaigns.find((c) => c.status === 'En curso') ?? db.campaigns[0]
  const f = useForm({
    name: ex?.name ?? '', fieldId: ex?.fieldId ?? fieldId ?? db.fields[0]?.id ?? '', campaignId: ex?.campaignId ?? campaignId ?? active?.id ?? '',
    hectares: (ex?.hectares ?? '') as number | '', productId: ex?.productId ?? 'p-val', sowingDate: ex?.sowingDate ?? '', status: (ex?.status ?? 'En preparación') as LotStatus,
    expectedYieldKgHa: (ex?.expectedYieldKgHa ?? 45000) as number | '', irrigation: ex?.irrigation ?? 'Gravitacional',
    plotId: ex?.plotId ?? '', newPlot: false,
    cycle: (ex?.cycle ?? '') as SowingCycle | '', bed: (ex?.bed ?? '') as BedType | '', rowsPerBed: (ex?.rowsPerBed ?? '') as number | '', seedKgHa: (ex?.seedKgHa ?? '') as number | '',
    plantsHa: (ex?.plantsHa ?? '') as number | '', seedLot: ex?.seedLot ?? '', contract: ex?.contract ?? '',
  })
  const [newProduct, setNewProduct] = useState(false)
  const [showContract, setShowContract] = useState(!!ex?.contract)
  const v = f.values
  const field = db.fields.find((x) => x.id === v.fieldId)
  const plots = db.plots.filter((p) => p.fieldId === v.fieldId)
  const plot = plots.find((p) => p.id === v.plotId)
  // Al elegir un lote físico se proponen su nombre y superficie.
  const onPlot = (id: string) => {
    if (id === '__new') { f.set('newPlot', true); f.set('plotId', ''); return }
    f.set('newPlot', false); f.set('plotId', id)
    const p = plots.find((x) => x.id === id)
    if (p) { f.set('name', p.name); if (v.hectares === '') f.set('hectares', p.hectares) }
  }
  // Al elegir el cultivo se propone su rinde habitual en la zona y si es bajo contrato.
  const onProduct = (pid: string) => {
    f.set('productId', pid)
    const p = db.products.find((x) => x.id === pid)
    const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
    const z = p && (ZONE_CROPS.find((c) => same(c.name, p.name) && same(c.variety, p.variety)) ?? ZONE_CROPS.find((c) => same(c.name, p.name)))
    if (z && !ex && z.yieldKgHa) f.set('expectedYieldKgHa', z.yieldKgHa)
    if (p && /contrato/i.test(p.variety)) setShowContract(true)
  }
  const used = db.lots.filter((l) => l.fieldId === v.fieldId && l.campaignId === v.campaignId && l.id !== ex?.id).reduce((s, l) => s + l.hectares, 0)
  const free = (field?.hectares ?? 0) - used
  const save = () => {
    const ok = f.validate({
      name: required('El nombre'), fieldId: required('El campo'), campaignId: required('La campaña'),
      plotId: (x) => (!x && !v.newPlot ? 'Elegí el lote físico o creá uno nuevo' : undefined),
      hectares: (x) => positive('La superficie')(x) || (num(x) > free ? `Supera la superficie libre del campo (${free} ha)` : undefined),
    })
    if (!ok) return
    const { newPlot, cycle, bed, rowsPerBed, seedKgHa, plantsHa, seedLot, contract, ...rest } = v
    const plotId = newPlot ? uid('pl-') : v.plotId
    const data = {
      ...rest, plotId, name: v.name.trim(), hectares: num(v.hectares), expectedYieldKgHa: num(v.expectedYieldKgHa),
      cycle: cycle || undefined, bed: bed || undefined, rowsPerBed: rowsPerBed === '' ? undefined : num(rowsPerBed), seedKgHa: seedKgHa === '' ? undefined : num(seedKgHa),
      plantsHa: plantsHa === '' ? undefined : num(plantsHa), seedLot: seedLot.trim() || undefined, contract: contract.trim() || undefined,
    }
    transact((d) => {
      if (newPlot) d.plots.push({ id: plotId, fieldId: v.fieldId, name: data.name, hectares: data.hectares, soilType: '', irrigable: !/secano/i.test(v.irrigation), notes: '' })
      if (ex) Object.assign(d.lots.find((l) => l.id === ex.id)!, data)
      else d.lots.push({ ...data, id: uid('lt-') })
      // Tenencia por campaña: si no está cargada, se toma la general del campo.
      if (!tenancyOf(d, plotId, data.campaignId)) setTenancy(d, plotId, data.campaignId, field?.tenure === 'Arrendado' ? 'arrendado' : 'propio')
    })
    toast({ tone: 'success', title: ex ? 'Lote actualizado' : 'Lote creado', description: `${field?.name} · ${data.name}` })
    onClose()
  }
  return (
    <Modal open onClose={onClose} icon={<Sprout className="size-4.5" />} title={ex ? `Editar ${ex.name}` : 'Nuevo lote'} footer={footer(onClose, save, ex ? 'Guardar' : 'Crear lote')}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Campo" required><Select value={v.fieldId} onChange={(e) => f.set('fieldId', e.target.value)}>{db.fields.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.hectares} ha)</option>)}</Select></Field>
        <Field label="Campaña" required><Select value={v.campaignId} onChange={(e) => f.set('campaignId', e.target.value)}>{db.campaigns.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
        <Field label="Lote físico" required error={f.errors.plotId} hint={plot ? `${plot.hectares} ha · ${plot.soilType || 'suelo sin cargar'}` : v.newPlot ? 'Se crea un lote físico nuevo con este nombre y superficie.' : 'La parcela, que se repite de campaña en campaña.'}>
          <Select value={v.newPlot ? '__new' : v.plotId} onChange={(e) => onPlot(e.target.value)} placeholder="Elegí un lote" invalid={!!f.errors.plotId}>
            {plots.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.hectares} ha)</option>)}
            <option value="__new">+ Nuevo lote físico…</option>
          </Select>
        </Field>
        <Field label="Nombre del lote" required error={f.errors.name}><Input value={v.name} onChange={(e) => f.set('name', e.target.value)} placeholder="Ej.: Lote 3" invalid={!!f.errors.name} /></Field>
        <Field label="Superficie" required error={f.errors.hectares} hint={`Libre en el campo: ${free} ha`}><NumberInput value={v.hectares} onChange={(x) => f.set('hectares', x)} suffix="ha" invalid={!!f.errors.hectares} /></Field>
        <Field label="Cultivo">
          <Select value={v.productId} onChange={(e) => { if (e.target.value === '__new') { setNewProduct(true); return } onProduct(e.target.value) }}>
            {CROP_GROUPS.map((g) => { const l = db.products.filter((p) => p.own && (p.crop ?? 'Otro') === g); return l.length ? <optgroup key={g} label={g}>{l.map((p) => <option key={p.id} value={p.id}>{productLabel(p)}</option>)}</optgroup> : null })}
            <option value="__new">+ Nuevo cultivo…</option>
          </Select>
        </Field>
        <Field label="Rinde esperado"><NumberInput value={v.expectedYieldKgHa} onChange={(x) => f.set('expectedYieldKgHa', x)} suffix="kg/ha" /></Field>
        <Field label="Fecha de siembra"><Input type="date" value={v.sowingDate} onChange={(e) => f.set('sowingDate', e.target.value)} /></Field>
        <Field label="Estado"><Select value={v.status} onChange={(e) => f.set('status', e.target.value as LotStatus)}>{LOT_STATUSES.map((s) => <option key={s}>{s}</option>)}</Select></Field>
        <Field label="Riego" className="sm:col-span-2"><Select value={v.irrigation} onChange={(e) => f.set('irrigation', e.target.value)}><option>Gravitacional</option><option>Pivote</option><option>Goteo</option><option>Secano</option></Select></Field>
        <div className="sm:col-span-2 rounded-lg border border-line p-3 grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="col-span-2 sm:col-span-3 text-[13px] font-medium text-ink-2">Datos de siembra <span className="text-muted font-normal">· opcionales</span></div>
          <Field label="Ciclo"><Select value={v.cycle} onChange={(e) => f.set('cycle', e.target.value as SowingCycle | '')}><option value="">—</option><option>Temprana</option><option>Intermedia</option><option>Tardía</option></Select></Field>
          <Field label="Sistema"><Select value={v.bed} onChange={(e) => f.set('bed', e.target.value as BedType | '')}><option value="">—</option><option>Tablón</option><option>Surco</option><option>Plano</option></Select></Field>
          <Field label={v.bed === 'Tablón' ? 'Líneas por tablón' : 'Líneas por surco'}><NumberInput value={v.rowsPerBed} onChange={(x) => f.set('rowsPerBed', x)} /></Field>
          <Field label="Semilla"><NumberInput value={v.seedKgHa} onChange={(x) => f.set('seedKgHa', x)} suffix="kg/ha" /></Field>
          <Field label="Densidad"><NumberInput value={v.plantsHa} onChange={(x) => f.set('plantsHa', x)} suffix="pl/ha" /></Field>
          <Field label="Lote de semilla"><Input value={v.seedLot} onChange={(e) => f.set('seedLot', e.target.value)} placeholder="Partida, rótulo" /></Field>
          {showContract ? (
            <Field label="Contrato" className="col-span-2 sm:col-span-3" hint="Empresa, precio y condiciones (p. ej. girasol semilla, cebolla a fasón)."><Textarea rows={2} value={v.contract} onChange={(e) => f.set('contract', e.target.value)} /></Field>
          ) : (
            <button type="button" className="col-span-2 sm:col-span-3 text-left text-[12.5px] text-brand-700 hover:underline cursor-pointer" onClick={() => setShowContract(true)}>+ Siembra bajo contrato</button>
          )}
        </div>
        {newProduct && <ProductForm onClose={() => setNewProduct(false)} onCreated={(pid) => onProduct(pid)} />}
        {ex && (
          <div className="sm:col-span-2 rounded-xl border border-line bg-subtle/60 p-3">
            <MediaGallery kind="lot" refId={ex.id} title="Fotos del lote" hint="Estado del cultivo, plagas, daños, avance de cosecha. La más reciente se usa como portada." emptyText="Todavía no hay fotos de este lote." />
          </div>
        )}
      </div>
    </Modal>
  )
}

export function HarvestForm({ lotId, onClose }: { lotId?: string; onClose: () => void }) {
  const { db, idx, transact, today } = useStore()
  const toast = useToast()
  // Primero los lotes de la campaña en curso.
  const cur = db.campaigns.find((c) => c.status === 'En curso')?.id
  const lots = db.lots.filter((l) => l.status !== 'En preparación' && l.status !== 'En descanso').sort((a, b) => Number(b.campaignId === cur) - Number(a.campaignId === cur))
  const first = db.lots.find((l) => l.id === lotId) ?? lots.find((l) => l.status === 'En cosecha') ?? lots[0]
  const isOnion = (pid?: string) => db.products.find((p) => p.id === pid)?.crop === 'Cebolla'
  const defUnit = (pid: string | undefined, method: 'Manual' | 'Mecánica'): UnitKey => (isOnion(pid) ? (method === 'Manual' ? 'bolsa25' : 'bigbag') : 't')
  const defLoc = db.locations.find((l) => l.kind === 'Galpón')?.id ?? db.locations[0]?.id ?? ''
  const f = useForm({
    lotId: first?.id ?? '', date: today, qty: '' as number | '', unit: defUnit(first?.productId, 'Manual'), method: 'Manual' as 'Manual' | 'Mecánica',
    quality: 'Primera' as HarvestQuality, crewId: db.crews[0]?.id ?? '', locationId: defLoc, notes: '', markHarvested: false,
  })
  const v = f.values
  const [newLoc, setNewLoc] = useState(false)
  const lot = db.lots.find((l) => l.id === v.lotId)
  const cfg = db.settings.units
  const kgs = num(v.qty) * unitWeight(v.unit, cfg)
  const prev = db.harvests.filter((h) => h.lotId === v.lotId).reduce((s, h) => s + h.kg, 0)
  const showIn: UnitKey = isOnion(lot?.productId) ? 'bolsa25' : 't'
  const onLot = (id: string) => { f.set('lotId', id); f.set('unit', defUnit(db.lots.find((l) => l.id === id)?.productId, v.method)) }
  const onMethod = (m: 'Manual' | 'Mecánica') => { f.set('method', m); f.set('unit', defUnit(lot?.productId, m)) }
  const save = () => {
    if (!f.validate({ lotId: required('El lote'), qty: positive('La cantidad'), locationId: required('El destino') }) || !lot) return
    transact((d) => {
      d.harvests.push({
        id: uid('h-'), date: v.date, lotId: lot.id, productId: lot.productId, locationId: v.locationId, kg: Math.round(kgs * 100) / 100, notes: v.notes.trim(),
        method: v.method, unit: v.unit, unitKg: unitWeight(v.unit, cfg), quality: v.quality, crewId: v.method === 'Manual' && v.crewId ? v.crewId : undefined,
      })
      const l = d.lots.find((x) => x.id === lot.id)!
      l.status = v.markHarvested ? 'Cosechado' : 'En cosecha'
    })
    toast({ tone: 'success', title: 'Cosecha registrada', description: `${formatQty(kgs, v.unit, cfg)}${v.unit !== 'kg' ? ` (${kg(kgs)})` : ''} a ${idx.byId.location.get(v.locationId)?.name}` })
    onClose()
  }
  const field = db.locations.filter((l) => l.kind === 'Campo')
  const shed = db.locations.filter((l) => l.kind !== 'Campo')
  return (
    <Modal open onClose={onClose} icon={<Tractor className="size-4.5" />} title="Registrar cosecha" description="Lo cosechado entra al stock: a una pila o big bags en el campo, o directo al galpón." footer={footer(onClose, save, 'Registrar cosecha')}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Lote" required className="sm:col-span-2" error={f.errors.lotId}>
          <Select value={v.lotId} onChange={(e) => onLot(e.target.value)} placeholder="Seleccioná un lote">
            {lots.map((l) => <option key={l.id} value={l.id}>{idx.byId.field.get(l.fieldId)?.name} · {l.name} — {productLabel(idx.byId.product.get(l.productId))} ({idx.byId.campaign.get(l.campaignId)?.name})</option>)}
          </Select>
        </Field>
        <Field label="Cosecha"><Select value={v.method} onChange={(e) => onMethod(e.target.value as 'Manual' | 'Mecánica')}><option value="Manual">Manual (cuadrilla)</option><option value="Mecánica">Mecánica</option></Select></Field>
        <Field label="Fecha"><Input type="date" value={v.date} max={today} onChange={(e) => f.set('date', e.target.value)} /></Field>
        <QtyField label="Cantidad cosechada" qty={v.qty} unit={v.unit} cfg={cfg} onQty={(x) => f.set('qty', x)} onUnit={(u) => f.set('unit', u)} error={f.errors.qty} />
        <Field label="Calidad"><Select value={v.quality} onChange={(e) => f.set('quality', e.target.value as HarvestQuality)}>{HARVEST_QUALITIES.map((q) => <option key={q}>{q}</option>)}</Select></Field>
        {v.method === 'Manual' ? (
          <Field label="Cuadrilla"><Select value={v.crewId} onChange={(e) => f.set('crewId', e.target.value)}><option value="">Personal propio</option>{db.crews.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        ) : <div className="hidden sm:block" />}
        <Field label="Destino" className="sm:col-span-2" error={f.errors.locationId} hint={field.length === 0 ? 'Para dejarla en el campo, creá una pila o big bags.' : undefined}>
          <Select value={v.locationId} onChange={(e) => { if (e.target.value === '__new') { setNewLoc(true); return } f.set('locationId', e.target.value) }}>
            {field.length > 0 && <optgroup label="En el campo">{field.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</optgroup>}
            <optgroup label="Galpones y cámaras">{shed.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</optgroup>
            <option value="__new">+ Nueva pila o big bags en el campo…</option>
          </Select>
        </Field>
        {lot && (
          <div className="sm:col-span-2">
            <SummaryBox rows={[
              { label: 'Cosechado anteriormente', value: formatQty(prev, showIn, cfg) },
              { label: 'Total con esta carga', value: `${formatQty(prev + kgs, showIn, cfg)} · ${kg(prev + kgs)}`, strong: true },
              { label: 'Rinde resultante', value: `${kg((prev + kgs) / lot.hectares)}/ha · ${formatQty((prev + kgs) / lot.hectares, showIn, cfg)}/ha`, tone: lot.expectedYieldKgHa && (prev + kgs) / lot.hectares >= lot.expectedYieldKgHa ? 'positive' : undefined },
              { label: 'Rinde esperado', value: `${kg(lot.expectedYieldKgHa)}/ha`, tone: 'muted' },
            ]} />
          </div>
        )}
        <Field label="Observaciones" className="sm:col-span-2"><Input value={v.notes} onChange={(e) => f.set('notes', e.target.value)} placeholder="Humedad, calibre, daños…" /></Field>
        <div className="sm:col-span-2"><Checkbox checked={v.markHarvested} onChange={(x) => f.set('markHarvested', x)} label="Cosecha finalizada" description="Marca el lote como cosechado." /></div>
      </div>
      {newLoc && <FieldLocationForm fieldId={lot?.fieldId} onClose={() => setNewLoc(false)} onCreated={(id) => f.set('locationId', id)} />}
    </Modal>
  )
}

export function CampaignForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const { db, insert, update, today } = useStore()
  const toast = useToast()
  const ex = db.campaigns.find((c) => c.id === id)
  const f = useForm({ name: ex?.name ?? '', startDate: ex?.startDate ?? today, endDate: ex?.endDate ?? '', status: (ex?.status ?? 'Planificada') as CampaignStatus })
  const v = f.values
  const save = () => {
    if (!f.validate({ name: required('El nombre'), startDate: required('La fecha de inicio'), endDate: (x) => (x && String(x) < v.startDate ? 'Debe ser posterior al inicio' : undefined) })) return
    if (ex) update('campaigns', ex.id, v)
    else insert('campaigns', { ...v, id: uid('cp-') } as Campaign)
    toast({ tone: 'success', title: ex ? 'Campaña actualizada' : 'Campaña creada', description: v.name })
    onClose()
  }
  return (
    <Modal open onClose={onClose} size="sm" icon={<CalendarRange className="size-4.5" />} title={ex ? 'Editar campaña' : 'Nueva campaña'} footer={footer(onClose, save, ex ? 'Guardar' : 'Crear campaña')}>
      <div className="grid grid-cols-1 gap-4">
        <Field label="Nombre" required error={f.errors.name}><Input value={v.name} onChange={(e) => f.set('name', e.target.value)} placeholder="Ej.: Campaña 2027/28" invalid={!!f.errors.name} /></Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Inicio" required><Input type="date" value={v.startDate} onChange={(e) => f.set('startDate', e.target.value)} /></Field>
          <Field label="Fin estimado" error={f.errors.endDate}><Input type="date" value={v.endDate} onChange={(e) => f.set('endDate', e.target.value)} /></Field>
        </div>
        <Field label="Estado"><Select value={v.status} onChange={(e) => f.set('status', e.target.value as CampaignStatus)}><option>Planificada</option><option>En curso</option><option>Finalizada</option></Select></Field>
      </div>
    </Modal>
  )
}

export function CrewForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const { db, insert, update } = useStore()
  const toast = useToast()
  const ex = db.crews.find((c) => c.id === id)
  const f = useForm({ name: ex?.name ?? '', leader: ex?.leader ?? '', phone: ex?.phone ?? '', members: (ex?.members ?? '') as number | '', dailyRate: (ex?.dailyRate ?? '') as number | '', specialty: ex?.specialty ?? '', active: ex?.active ?? true, laborType: (ex?.laborType ?? '') as LaborType | '' })
  const v = f.values
  const save = () => {
    if (!f.validate({ name: required('El nombre'), leader: required('El encargado'), members: positive('La cantidad'), dailyRate: positive('El valor del jornal') })) return
    const data = { ...v, members: num(v.members), dailyRate: num(v.dailyRate), laborType: v.laborType || undefined }
    if (ex) update('crews', ex.id, data)
    else insert('crews', { ...data, id: uid('cr-') })
    toast({ tone: 'success', title: ex ? 'Cuadrilla actualizada' : 'Cuadrilla creada', description: data.name })
    onClose()
  }
  return (
    <Modal open onClose={onClose} icon={<UserCog className="size-4.5" />} title={ex ? 'Editar cuadrilla' : 'Nueva cuadrilla'} footer={footer(onClose, save, ex ? 'Guardar' : 'Crear cuadrilla')}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Nombre" required error={f.errors.name}><Input value={v.name} onChange={(e) => f.set('name', e.target.value)} invalid={!!f.errors.name} /></Field>
        <Field label="Especialidad"><Input value={v.specialty} onChange={(e) => f.set('specialty', e.target.value)} placeholder="Cosecha, carpida, embolsado…" /></Field>
        <Field label="Tipo de personal" className="sm:col-span-2" hint="Registrá cómo trabaja este grupo con la empresa. Si no lo sabés, dejalo sin especificar.">
          <Select value={v.laborType} onChange={(e) => f.set('laborType', e.target.value as LaborType | '')}>
            <option value="">Sin especificar</option>
            {LABOR_TYPES.map((t) => <option key={t}>{t}</option>)}
          </Select>
        </Field>
        <Field label="Encargado" required error={f.errors.leader}><Input value={v.leader} onChange={(e) => f.set('leader', e.target.value)} invalid={!!f.errors.leader} /></Field>
        <Field label="Teléfono"><Input value={v.phone} onChange={(e) => f.set('phone', e.target.value)} /></Field>
        <Field label="Integrantes" required error={f.errors.members}><NumberInput value={v.members} onChange={(x) => f.set('members', x)} suffix="pers." invalid={!!f.errors.members} /></Field>
        <Field label="Valor del jornal" required error={f.errors.dailyRate} hint="Por persona por día"><NumberInput value={v.dailyRate} onChange={(x) => f.set('dailyRate', x)} prefix="$" invalid={!!f.errors.dailyRate} /></Field>
        <div className="sm:col-span-2"><Checkbox checked={v.active} onChange={(x) => f.set('active', x)} label="Cuadrilla activa" /></div>
        {ex && <div className="sm:col-span-2"><Field label="Foto"><SinglePhoto kind="crew" refId={ex.id} name={ex.name.replace('Cuadrilla ', '')} /></Field></div>}
      </div>
    </Modal>
  )
}

export function CrewJobForm({ id, crewId, onClose }: { id?: string; crewId?: string; onClose: () => void }) {
  const { db, idx, insert, update, today } = useStore()
  const toast = useToast()
  const ex = db.crewJobs.find((j) => j.id === id)
  const { open } = useUI()
  const confirm = useConfirm()
  const undoRemove = useUndoableRemove()
  const balance = ex ? crewJobBalance(ex, idx) : 0
  const del = async () => {
    if (!ex) return
    if (await confirm({ title: 'Eliminar trabajo', description: <>Se eliminará el trabajo y sus pagos vinculados ({money(crewJobTotal(ex) - balance)}).</>, danger: true, confirmLabel: 'Eliminar' })) { undoRemove('crewJobs', ex.id, 'Trabajo eliminado'); onClose() }
  }
  const firstCrew = db.crews.find((c) => c.id === crewId) ?? db.crews.find((c) => c.active)
  const f = useForm({
    crewId: ex?.crewId ?? firstCrew?.id ?? '', lotId: ex?.lotId ?? '', task: ex?.task ?? '', date: ex?.date ?? today,
    workers: (ex?.workers ?? firstCrew?.members ?? '') as number | '', days: (ex?.days ?? 1) as number | '', rate: (ex?.rate ?? firstCrew?.dailyRate ?? '') as number | '', notes: ex?.notes ?? '',
  })
  const v = f.values
  const total = crewJobTotal({ workers: num(v.workers), days: num(v.days), rate: num(v.rate) } as never)
  const onCrew = (cid: string) => {
    const c = db.crews.find((x) => x.id === cid)
    f.set('crewId', cid)
    if (c) { f.set('rate', c.dailyRate); f.set('workers', c.members) }
  }
  const save = () => {
    if (!f.validate({ crewId: required('La cuadrilla'), task: required('La tarea'), workers: positive('La cantidad de personas'), days: positive('Los días'), rate: positive('El jornal') })) return
    const data = { ...v, task: v.task.trim(), workers: num(v.workers), days: num(v.days), rate: num(v.rate) }
    if (ex) update('crewJobs', ex.id, data)
    else insert('crewJobs', { ...data, id: uid('cj-') })
    toast({ tone: 'success', title: ex ? 'Trabajo actualizado' : 'Trabajo registrado', description: `${money(total)} pendiente de pago` })
    onClose()
  }
  return (
    <Modal open onClose={onClose} icon={<Hammer className="size-4.5" />} title={ex ? 'Editar trabajo de cuadrilla' : 'Registrar trabajo de cuadrilla'} description="Los jornales quedan pendientes hasta que registres el pago." footer={ex ? (
      <>
        <Button variant="ghost" className="mr-auto text-negative" icon={<Trash2 className="size-4" />} onClick={del}>Eliminar</Button>
        {balance > 0 && <Button icon={<HandCoins className="size-4" />} onClick={() => { onClose(); open({ kind: 'payment', mode: 'pago', crewJobId: ex.id }) }}>Pagar {money(balance)}</Button>}
        <Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save}>Guardar</Button>
      </>
    ) : footer(onClose, save, 'Registrar trabajo')}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Cuadrilla" required><Select value={v.crewId} onChange={(e) => onCrew(e.target.value)}>{db.crews.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Fecha"><Input type="date" value={v.date} max={today} onChange={(e) => f.set('date', e.target.value)} /></Field>
        <Field label="Tarea" required error={f.errors.task}><Input value={v.task} onChange={(e) => f.set('task', e.target.value)} placeholder="Ej.: Carpida manual" invalid={!!f.errors.task} list="tareas" />
          <datalist id="tareas">{['Carpida manual', 'Desmalezado', 'Cosecha y carga', 'Arrancado y descolado', 'Embolsado y clasificación en galpón', 'Trasplante'].map((t) => <option key={t} value={t} />)}</datalist>
        </Field>
        <Field label="Lote (opcional)" hint="Imputa el costo al lote"><Select value={v.lotId} onChange={(e) => f.set('lotId', e.target.value)} placeholder="Galpón / general">{db.lots.map((l) => <option key={l.id} value={l.id}>{idx.byId.field.get(l.fieldId)?.name} · {l.name} ({idx.byId.campaign.get(l.campaignId)?.name.replace('Campaña ', '')})</option>)}</Select></Field>
        <Field label="Personas" required error={f.errors.workers}><NumberInput value={v.workers} onChange={(x) => f.set('workers', x)} invalid={!!f.errors.workers} /></Field>
        <Field label="Días" required error={f.errors.days}><NumberInput value={v.days} onChange={(x) => f.set('days', x)} step="0.5" invalid={!!f.errors.days} /></Field>
        <Field label="Jornal (persona/día)" required error={f.errors.rate}><NumberInput value={v.rate} onChange={(x) => f.set('rate', x)} prefix="$" invalid={!!f.errors.rate} /></Field>
        <div className="self-end"><SummaryBox rows={[{ label: `${num(v.workers)} × ${num(v.days)} días`, value: money(total), strong: false }]} /></div>
        <Field label="Observaciones" className="sm:col-span-2"><Textarea rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} /></Field>
      </div>
    </Modal>
  )
}

/** Lote físico (parcela): superficie, suelo y riego. Se repite en cada campaña. */
export function PlotForm({ id, fieldId, onClose }: { id?: string; fieldId?: string; onClose: () => void }) {
  const { db, insert, update } = useStore()
  const toast = useToast()
  const ex = db.plots.find((p) => p.id === id)
  const f = useForm({ fieldId: ex?.fieldId ?? fieldId ?? db.fields[0]?.id ?? '', name: ex?.name ?? '', hectares: (ex?.hectares ?? '') as number | '', soilType: ex?.soilType ?? '', irrigable: ex?.irrigable ?? true, notes: ex?.notes ?? '' })
  const v = f.values
  const field = db.fields.find((x) => x.id === v.fieldId)
  const used = db.plots.filter((p) => p.fieldId === v.fieldId && p.id !== ex?.id).reduce((s, p) => s + p.hectares, 0)
  const free = Math.max(0, (field?.hectares ?? 0) - used)
  const save = () => {
    if (!f.validate({ name: required('El nombre'), fieldId: required('El establecimiento'), hectares: (x) => positive('La superficie')(x) || (num(x) > free + 0.001 ? `Supera la superficie libre del establecimiento (${free} ha)` : undefined) })) return
    const data = { fieldId: v.fieldId, name: v.name.trim(), hectares: num(v.hectares), soilType: v.soilType.trim(), irrigable: v.irrigable, notes: v.notes }
    if (ex) update('plots', ex.id, data)
    else insert('plots', { ...data, id: uid('pl-') })
    toast({ tone: 'success', title: ex ? 'Lote actualizado' : 'Lote físico creado', description: `${field?.name} · ${data.name}` })
    onClose()
  }
  return (
    <Modal open onClose={onClose} icon={<MapIcon className="size-4.5" />} title={ex ? `Editar ${ex.name}` : 'Nuevo lote físico'} description="La parcela de tierra. Lo que se siembra en cada campaña se carga como siembra." footer={footer(onClose, save, ex ? 'Guardar' : 'Crear lote')}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Establecimiento" required><Select value={v.fieldId} onChange={(e) => f.set('fieldId', e.target.value)}>{db.fields.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
        <Field label="Nombre" required error={f.errors.name}><Input value={v.name} onChange={(e) => f.set('name', e.target.value)} placeholder="Ej.: Lote 4" invalid={!!f.errors.name} autoFocus /></Field>
        <Field label="Superficie" required error={f.errors.hectares} hint={`Libre en el establecimiento: ${free} ha`}><NumberInput value={v.hectares} onChange={(x) => f.set('hectares', x)} suffix="ha" invalid={!!f.errors.hectares} /></Field>
        <Field label="Tipo de suelo"><Input value={v.soilType} onChange={(e) => f.set('soilType', e.target.value)} placeholder="Franco arenoso, arcilloso…" list="soils" /><datalist id="soils"><option value="Franco" /><option value="Franco arenoso" /><option value="Arenoso franco" /><option value="Franco arcilloso" /><option value="Arcilloso" /></datalist></Field>
        <div className="sm:col-span-2"><Checkbox checked={v.irrigable} onChange={(x) => f.set('irrigable', x)} label="Lote regable" description="Tiene acceso al riego (canal o perforación)." /></div>
        <Field label="Observaciones" className="sm:col-span-2"><Textarea rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} /></Field>
      </div>
    </Modal>
  )
}
