import { useMemo } from 'react'
import { Camera, ClipboardList, Package, Pencil, Receipt, Sprout, Tractor, Users } from 'lucide-react'
import { useStore } from '@/data/store'
import { crewJobTotal, settlementSalaryPart, workerName } from '@/data/selectors'
import { jobDetail } from '@/components/forms/labor'
import { fullLotStats } from '@/lib/analysis'
import { useUI } from '@/components/layout/ui-state'
import { Badge, Button, Drawer, EmptyState, Ring, StackBar, StatStrip, Timeline, type TimelineItem } from '@/components/ui'
import { SERIES } from '@/components/charts'
import { useMedia } from '@/lib/media'
import { MediaGallery } from '@/components/media'
import { date, kg, money, moneyShort, number, toISO } from '@/lib/format'
import { formatMoney } from '@/lib/currency'
import { cn } from '@/lib/utils'
import { INPUT_UNIT_SHORT, taskCost } from '@/lib/fieldwork'
import { plotRotation } from '@/lib/land'
import { productLabel } from '@/data/selectors'
import { POSITIVE, WARNING } from '@/lib/palette'
import { packedKg, packYield } from '@/lib/packing'

/**
 * Historia completa de un lote: siembra, gastos imputados, jornales, fotos y cosechas
 * en una sola línea de tiempo, con rinde real vs. esperado y composición del costo.
 */
export function LotHistory({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit?: () => void }) {
  const { db, idx, today } = useStore()
  const { open } = useUI()
  const photos = useMedia('lot', id)
  const all = useMemo(() => fullLotStats(db, idx, today), [db, idx, today])
  const st = all.find((s) => s.lot.id === id)

  const items = useMemo<TimelineItem[]>(() => {
    if (!st) return []
    const out: TimelineItem[] = []
    const lot = st.lot
    const sowing = [lot.cycle && `ciclo ${lot.cycle.toLowerCase()}`, lot.bed && `${lot.bed.toLowerCase()}${lot.rowsPerBed ? ` de ${lot.rowsPerBed} líneas` : ''}`, lot.seedKgHa && `${number(lot.seedKgHa)} kg/ha de semilla`, lot.plantsHa && `${number(lot.plantsHa)} pl/ha`, lot.seedLot && `semilla ${lot.seedLot}`].filter(Boolean).join(' · ')
    if (lot.sowingDate) out.push({ id: 'sow', date: lot.sowingDate, icon: <Sprout />, tone: 'brand', title: `Siembra de ${st.productName}`, sub: `${number(lot.hectares)} ha · ${lot.irrigation || 'sin riego indicado'}${sowing ? ` · ${sowing}` : ''}` })
    for (const t of db.fieldTasks) {
      if (t.lotId !== id) continue
      const c = taskCost(db, t)
      const uses = db.inputMoves.filter((m) => m.taskId === t.id).map((m) => { const i = db.inputs.find((x) => x.id === m.inputId); return `${i?.name ?? 'insumo'} ${number(Math.round(-m.qty * 100) / 100)} ${INPUT_UNIT_SHORT[i?.unit ?? 'kg']}` })
      const who = t.mode === 'contratista' ? db.suppliers.find((x) => x.id === t.contractorId)?.name ?? 'contratista' : 'propio'
      out.push({ id: t.id, date: t.date, icon: <ClipboardList />, tone: 'info', title: `${t.kind} · ${who}`, sub: [uses.join(', '), t.notes].filter(Boolean).join(' · ') || `${number(t.hectares)} ha`, amount: c.total ? <span className="text-negative">-{money(c.total)}</span> : undefined })
    }
    for (const m of db.movements) {
      if (m.lotId !== id || m.type !== 'egreso' || m.link?.kind === 'crewJob' || m.link?.kind === 'settlement' || m.link?.kind === 'advance') continue
      out.push({ id: m.id, date: m.date, icon: <Receipt />, tone: 'negative', title: m.description || idx.byId.category.get(m.categoryId)?.name || 'Gasto', sub: `${idx.byId.category.get(m.categoryId)?.name ?? ''} · ${m.number}`, amount: <span className="text-negative">-{formatMoney(m.amount, m.currency)}</span>, onClick: () => open({ kind: 'view-movement', id: m.id }) })
    }
    for (const j of db.crewJobs) {
      if (j.lotId !== id) continue
      out.push({ id: j.id, date: j.date, icon: <Users />, tone: 'warning', title: `${j.task} · ${workerName(j, idx)}`, sub: jobDetail(j), amount: <span className="text-negative">-{money(crewJobTotal(j))}</span> })
    }
    for (const s of db.settlements) {
      if (s.lotId !== id) continue
      out.push({ id: s.id, date: s.date, icon: <Users />, tone: 'warning', title: `Sueldo · ${workerName(s, idx)}`, sub: `Liquidación ${s.number}`, amount: <span className="text-negative">-{money(settlementSalaryPart(s))}</span> })
    }
    for (const h of db.harvests) {
      if (h.lotId !== id) continue
      out.push({ id: h.id, date: h.date, icon: <Tractor />, tone: 'positive', title: `Cosecha${h.method ? ` ${h.method.toLowerCase()}` : ''}: ${kg(h.kg)}`, sub: `A ${idx.byId.location.get(h.locationId)?.name ?? 'depósito'}${h.quality ? ` · ${h.quality}` : ''}${h.notes ? ` · ${h.notes}` : ''}`, amount: <span className="text-positive">+{kg(h.kg)}</span> })
    }
    for (const r of db.packRuns) {
      if (r.origin.kind !== 'lot' || r.origin.lotId !== id) continue
      out.push({ id: r.id, date: r.date, icon: <Package />, tone: 'info', title: `Empaque · partida ${r.number}`, sub: `Entraron ${kg(r.kgIn)}, se empacaron ${kg(packedKg(r))} (${Math.round(packYield(r) * 100)} %)`, onClick: () => open({ kind: 'view-packRun', id: r.id }) })
    }
    for (const p of photos) out.push({ id: p.id, date: toISO(new Date(p.date)), icon: <Camera />, tone: 'info', title: p.caption || 'Foto del lote', sub: p.name })
    return out.sort((a, b) => b.date.localeCompare(a.date))
  }, [st, db, idx, id, photos, open])

  if (!st) return null
  const lot = st.lot
  const yieldPct = st.harvestedKg && st.expectedKg ? (st.harvestedKg / st.expectedKg) * 100 : null
  const segs = [...st.costByCategory.entries()].sort((a, b) => b[1] - a[1]).map(([label, value], i) => ({ label, value, color: SERIES[i % SERIES.length] }))
  // Costo/ha promedio de los otros lotes de la misma campaña, como referencia.
  const peers = all.filter((s) => s.lot.campaignId === lot.campaignId && s.lot.id !== id && s.cost > 0)
  const peerCha = peers.length ? peers.reduce((s, p) => s + p.costPerHa, 0) / peers.length : 0
  const rotation = lot.plotId ? plotRotation(db, lot.plotId) : []

  return (
    <Drawer open onClose={onClose} title={`${st.fieldName} · ${lot.name}`} subtitle={`${st.productName} · ${st.campaignName}`}
      actions={onEdit && <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={onEdit}>Editar lote</Button>}>
      <div className="flex flex-col gap-6">
        <div className="flex items-center gap-4">
          <Ring value={yieldPct ?? 0} size={76} stroke={8} color={yieldPct === null ? 'var(--color-faint)' : yieldPct >= 100 ? POSITIVE : WARNING}>
            <span className="text-[13px] font-semibold tabular">{yieldPct === null ? '—' : `${Math.round(yieldPct)}%`}</span>
          </Ring>
          <div className="min-w-0">
            <div className="text-[13px] text-muted">Rinde {yieldPct === null ? 'esperado' : 'real vs. esperado'}</div>
            <div className="text-[18px] font-semibold text-ink tabular">{st.harvestedKg ? `${number(st.yieldKgHa)} kg/ha` : `${number(lot.expectedYieldKgHa)} kg/ha`}</div>
            <div className="text-[12px] text-faint">{st.harvestedKg ? `${kg(st.harvestedKg)} cosechados de ${kg(st.expectedKg)} esperados` : 'Todavía sin cosecha registrada'}</div>
          </div>
          <Badge className="ml-auto" tone={lot.status === 'Cosechado' ? 'neutral' : 'positive'} dot>{lot.status}</Badge>
        </div>

        <StatStrip items={[
          { label: 'Costo total', value: money(st.cost) },
          { label: 'Costo por ha', value: money(st.costPerHa), sub: peerCha ? <span className={cn(st.costPerHa > peerCha * 1.1 ? 'text-warning' : 'text-muted')}>prom. campaña {moneyShort(peerCha)}</span> : undefined, tone: peerCha && st.costPerHa > peerCha * 1.1 ? 'warning' : undefined },
          { label: 'Costo por kg', value: st.costPerKg ? money(st.costPerKg) : '—', sub: st.harvestedKg ? 'sobre lo cosechado' : 'sobre lo esperado' },
          { label: 'Resultado est.', value: money(st.margin), tone: st.margin >= 0 ? 'positive' : 'negative' },
        ]} />

        {(lot.contract || rotation.length > 1) && (
          <div className="rounded-xl border border-line p-3 text-[12.5px] flex flex-col gap-1.5">
            {lot.contract && <div><span className="font-medium text-ink">Contrato:</span> <span className="text-ink-2">{lot.contract}</span></div>}
            {rotation.length > 1 && <div><span className="font-medium text-ink">Rotación del lote:</span> <span className="text-ink-2">{rotation.map((r) => `${idx.byId.campaign.get(r.campaignId)?.name.replace('Campaña ', '') ?? ''} ${productLabel(idx.byId.product.get(r.productId))}`).join(' → ')}</span></div>}
          </div>
        )}

        {segs.length > 0 && (
          <div>
            <div className="text-[13px] font-semibold text-ink mb-2">¿En qué se gastó?</div>
            <StackBar segments={segs} format={money} height={12} />
          </div>
        )}

        <MediaGallery kind="lot" refId={id} title="Fotos del lote" hint="Estado del cultivo, plagas, daños, avance de cosecha." emptyText="Todavía no hay fotos de este lote." cols={4} />

        <div>
          <div className="text-[13px] font-semibold text-ink mb-2">Historia</div>
          {items.length ? <Timeline items={items} dayLabel={(d) => date(d)} /> : <EmptyState art="field" title="Sin novedades" description="Cuando registres labores, gastos, jornales, fotos o cosechas de este lote aparecen acá." />}
        </div>
      </div>
    </Drawer>
  )
}
