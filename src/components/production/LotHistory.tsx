import { useMemo } from 'react'
import { Camera, Pencil, Receipt, Sprout, Tractor, Users } from 'lucide-react'
import { useStore } from '@/data/store'
import { crewJobTotal } from '@/data/selectors'
import { lotStats } from '@/data/production'
import { useUI } from '@/components/layout/ui-state'
import { Badge, Button, Drawer, EmptyState, Ring, StackBar, StatStrip, Timeline, type TimelineItem } from '@/components/ui'
import { SERIES } from '@/components/charts'
import { useMedia, useObjectUrl, type Media } from '@/lib/media'
import { date, kg, money, moneyShort, number } from '@/lib/format'
import { cn } from '@/lib/utils'

function Thumb({ m }: { m: Media }) {
  const url = useObjectUrl(m.blob)
  return url ? <img src={url} alt={m.caption || m.name} className="h-20 w-28 shrink-0 rounded-lg object-cover ring-1 ring-line" /> : null
}

/**
 * Historia completa de un lote: siembra, gastos imputados, jornales, fotos y cosechas
 * en una sola línea de tiempo, con rinde real vs. esperado y composición del costo.
 */
export function LotHistory({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit?: () => void }) {
  const { db, idx } = useStore()
  const { open } = useUI()
  const photos = useMedia('lot', id)
  const st = useMemo(() => lotStats(db, idx).find((s) => s.lot.id === id), [db, idx, id])

  const items = useMemo<TimelineItem[]>(() => {
    if (!st) return []
    const out: TimelineItem[] = []
    const lot = st.lot
    if (lot.sowingDate) out.push({ id: 'sow', date: lot.sowingDate, icon: <Sprout />, tone: 'brand', title: `Siembra de ${st.productName}`, sub: `${number(lot.hectares)} ha · ${lot.irrigation || 'sin riego indicado'}` })
    for (const m of db.movements) {
      if (m.lotId !== id || m.type !== 'egreso' || m.link?.kind === 'crewJob') continue
      out.push({ id: m.id, date: m.date, icon: <Receipt />, tone: 'negative', title: m.description || idx.byId.category.get(m.categoryId)?.name || 'Gasto', sub: `${idx.byId.category.get(m.categoryId)?.name ?? ''} · ${m.number}`, amount: <span className="text-negative">-{money(m.amount)}</span>, onClick: () => open({ kind: 'view-movement', id: m.id }) })
    }
    for (const j of db.crewJobs) {
      if (j.lotId !== id) continue
      out.push({ id: j.id, date: j.date, icon: <Users />, tone: 'warning', title: `${j.task} · ${idx.byId.crew.get(j.crewId)?.name ?? 'Cuadrilla'}`, sub: `${j.workers} personas × ${j.days} días`, amount: <span className="text-negative">-{money(crewJobTotal(j))}</span> })
    }
    for (const h of db.harvests) {
      if (h.lotId !== id) continue
      out.push({ id: h.id, date: h.date, icon: <Tractor />, tone: 'positive', title: `Cosecha: ${kg(h.kg)}`, sub: `A ${idx.byId.location.get(h.locationId)?.name ?? 'depósito'}${h.notes ? ` · ${h.notes}` : ''}`, amount: <span className="text-positive">+{kg(h.kg)}</span> })
    }
    for (const p of photos) out.push({ id: p.id, date: p.date.slice(0, 10), icon: <Camera />, tone: 'info', title: p.caption || 'Foto del lote', sub: p.name })
    return out.sort((a, b) => b.date.localeCompare(a.date))
  }, [st, db, idx, id, photos, open])

  if (!st) return null
  const lot = st.lot
  const yieldPct = st.harvestedKg && st.expectedKg ? (st.harvestedKg / st.expectedKg) * 100 : null
  const segs = [...st.costByCategory.entries()].sort((a, b) => b[1] - a[1]).map(([label, value], i) => ({ label, value, color: SERIES[i % SERIES.length] }))
  // Costo/ha promedio de los otros lotes de la misma campaña, como referencia.
  const peers = lotStats(db, idx).filter((s) => s.lot.campaignId === lot.campaignId && s.lot.id !== id && s.cost > 0)
  const peerCha = peers.length ? peers.reduce((s, p) => s + p.costPerHa, 0) / peers.length : 0

  return (
    <Drawer open onClose={onClose} title={`${st.fieldName} · ${lot.name}`} subtitle={`${st.productName} · ${st.campaignName}`}
      actions={onEdit && <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={onEdit}>Editar lote</Button>}>
      <div className="flex flex-col gap-6">
        <div className="flex items-center gap-4">
          <Ring value={yieldPct ?? 0} size={76} stroke={8} color={yieldPct === null ? 'var(--color-faint)' : yieldPct >= 100 ? '#1f8a5b' : '#b86e14'}>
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

        {segs.length > 0 && (
          <div>
            <div className="text-[13px] font-semibold text-ink mb-2">¿En qué se gastó?</div>
            <StackBar segments={segs} format={money} height={12} />
          </div>
        )}

        {photos.length > 0 && (
          <div>
            <div className="text-[13px] font-semibold text-ink mb-2">Fotos ({photos.length})</div>
            <div className="flex gap-2 overflow-x-auto scrollbar-thin pb-1">{photos.map((p) => <Thumb key={p.id} m={p} />)}</div>
          </div>
        )}

        <div>
          <div className="text-[13px] font-semibold text-ink mb-2">Historia</div>
          {items.length ? <Timeline items={items} dayLabel={(d) => date(d)} /> : <EmptyState art="field" title="Sin novedades" description="Cuando registres gastos, jornales, fotos o cosechas de este lote aparecen acá." />}
        </div>
      </div>
    </Drawer>
  )
}
