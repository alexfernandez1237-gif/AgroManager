import { useEffect, useMemo, useState } from 'react'
import { useParamOnce } from '@/lib/useParamOnce'
import { ExportButtons } from '@/components/ExportButtons'
import { loadsDoc } from '@/lib/exports'
import { AlertTriangle, Check, Plus, Truck } from 'lucide-react'
import { useStore } from '@/data/store'
import { arsOf, inRange, latestRate, periodRange } from '@/data/selectors'
import type { Load } from '@/data/types'
import { Badge, Button, Card, CardHeader, EmptyState, Metric, PageHeader, Tabs } from '@/components/ui'
import { useUI } from '@/components/layout/ui-state'
import { LOAD_TONE } from '@/components/forms/logistics'
import { docLabel, freightDue, isExportLoad, loadStats, missingDocs, requiredDocs } from '@/lib/logistics'
import { formatMoney } from '@/lib/currency'
import { date, kg, money, number } from '@/lib/format'
import { cn } from '@/lib/utils'

type View = 'activas' | 'Programada' | 'Despachada' | 'Entregada' | 'todas'
const tn = (x: number) => `${number(Math.round(x / 100) / 10)} t`

/** Logística: cargas con camión, chofer, flete y papeles. Avisa lo que falta antes de despachar. */
export function Logistica() {
  const { db, idx, today } = useStore()
  const { open } = useUI()
  // La Agenda o una notificación pueden pedir abrir una carga (p. ej. para pagar el flete).
  const carga = useParamOnce('carga')
  useEffect(() => { if (carga && db.loads.some((l) => l.id === carga)) open({ kind: 'view-load', id: carga }) }, [carga]) // eslint-disable-line react-hooks/exhaustive-deps
  const [view, setView] = useState<View>('activas')
  const [all, setAll] = useState(false)
  const month = periodRange('month', today).current
  const st = loadStats(db, db.loads.filter((l) => inRange(l.dispatchedAt ?? l.date, month) && l.status !== 'Programada'))
  const pending = db.loads.filter((l) => l.status !== 'Anulada' && missingDocs(db, l).length)
  const rate = latestRate(db, today)
  const ars = (l: Load) => arsOf(freightDue(db, l), l.freight.currency, l.freight.fxRate || rate)
  const owed = db.loads.filter((l) => l.status !== 'Programada' && freightDue(db, l) > 0.5)
  const due = owed.reduce((t, l) => t + ars(l), 0)
  const planned = db.loads.filter((l) => l.status === 'Programada').reduce((t, l) => t + ars(l), 0)
  const order = (a: Load, b: Load) => (view === 'activas' || view === 'Programada' ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)) || b.number.localeCompare(a.number)
  const list = useMemo(() => db.loads.filter((l) => view === 'todas' || (view === 'activas' ? l.status === 'Programada' || l.status === 'Despachada' : l.status === view)).sort(order), [db.loads, view]) // eslint-disable-line
  const count = (s: Load['status']) => db.loads.filter((l) => l.status === s).length
  const carrier = (l: Load) => (l.carrierId ? idx.byId.supplier.get(l.carrierId)?.name : l.carrier) ?? '—'
  const clients = (l: Load) => [...new Set(l.saleIds.map((id) => idx.byId.client.get(db.sales.find((s) => s.id === id)?.clientId ?? '')?.name).filter(Boolean))].join(', ')
  const Docs = ({ l }: { l: Load }) => {
    const miss = missingDocs(db, l)
    return (
      <span className="inline-flex flex-wrap gap-1">
        {requiredDocs(db, l).map((k) => <span key={k} className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium', miss.includes(k) ? l.status === 'Programada' ? 'bg-warning-soft text-warning' : 'bg-negative-soft text-negative' : 'bg-positive-soft text-positive')}>{miss.includes(k) ? <AlertTriangle className="size-3" /> : <Check className="size-3" />}{docLabel(k).replace('Certificado ', 'Cert. ')}</span>)}
      </span>
    )
  }
  const newLoad = <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind: 'load' })}>Nueva carga</Button>
  const shown = all ? list : list.slice(0, 20)

  return (
    <div>
      <PageHeader eyebrow={<><Truck className="size-3.5" /> Gestión</>} title="Logística"
        description="Cargas y viajes: camión, chofer, transportista, flete y papeles (remito, DTV-e y, para exportar, certificado de origen y fitosanitario)." actions={<><ExportButtons size="md" build={() => loadsDoc(db, today, list, 'Cargas')} />{newLoad}</>} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <Metric label="Despachado este mes" value={tn(st.kg)} sub={`${st.count} carga${st.count === 1 ? '' : 's'}${st.exports ? ` · ${st.exports} de exportación` : ''}`} />
        <Metric label="Fletes a nuestro cargo" value={money(st.freightARS)} sub={st.perKg ? `${formatMoney(st.perKg, 'ARS')}/kg en las cargas que pagamos` : 'este mes'} />
        <Metric label="Papeles faltantes" value={String(pending.length)} sub={pending.length ? `${pending.filter((l) => l.status !== 'Programada').length} ya salieron` : 'todo en regla'} tone={pending.some((l) => l.status !== 'Programada') ? 'negative' : pending.length ? 'warning' : undefined} />
        <Metric label="Fletes a pagar" value={money(due)} sub={[due ? `${owed.length === 1 ? '1 carga' : `${owed.length} cargas`} ya salidas` : 'nada pendiente', planned > 0.5 ? `+\u00a0${money(planned)} de programadas` : ''].filter(Boolean).join(' · ')} tone={due ? 'warning' : undefined} />
      </div>
      <Tabs className="mb-4" value={view} onChange={(x) => setView(x as View)} items={[
        { value: 'activas', label: `Activas (${count('Programada') + count('Despachada')})` },
        { value: 'Programada', label: 'Programadas' }, { value: 'Despachada', label: 'En viaje' }, { value: 'Entregada', label: 'Entregadas' }, { value: 'todas', label: 'Todas' },
      ]} />
      {db.loads.length === 0 ? (
        <Card><div className="py-8"><EmptyState icon={<Truck />} title="Todavía no hay cargas" description="Armá una carga desde una venta o desde acá: camión, chofer, flete y papeles. Antes de despachar te avisa qué falta." action={newLoad} /></div></Card>
      ) : (
        <Card>
          <CardHeader title="Cargas" subtitle={list.length ? `${list.length} carga${list.length === 1 ? '' : 's'}` : 'No hay cargas en esta vista'} />
          {list.length > 0 && (
            <>
              <ul className="md:hidden divide-y divide-line/60 border-t border-line">
                {shown.map((l) => (
                  <li key={l.id}>
                    <button type="button" className="w-full text-left px-4 py-3 hover:bg-subtle cursor-pointer" onClick={() => open({ kind: 'view-load', id: l.id })}>
                      <div className="flex items-center justify-between gap-2"><span className="text-[13.5px] font-medium text-ink">{l.number} · {date(l.date)}</span><Badge tone={LOAD_TONE[l.status]}>{l.status}</Badge></div>
                      <div className="text-[12.5px] text-ink-2 truncate">{l.origin} → {l.destination}</div>
                      <div className="text-[12px] text-muted truncate">{kg(l.kg)} · {clients(l) || 'Sin venta'} · {l.truck || 'sin camión'}</div>
                      <div className="mt-1.5"><Docs l={l} /></div>
                    </button>
                  </li>
                ))}
              </ul>
              <div className="hidden md:block overflow-x-auto border-t border-line">
                <table className="w-full text-[13px]">
                  <thead><tr className="bg-subtle text-[12px] text-muted"><th className="text-left font-medium px-4 py-2.5">Carga</th><th className="text-left font-medium px-4 py-2.5">Ruta</th><th className="text-left font-medium px-4 py-2.5">Camión</th><th className="text-right font-medium px-4 py-2.5">Kilos</th><th className="text-left font-medium px-4 py-2.5">Papeles</th><th className="text-right font-medium px-4 py-2.5">Flete</th><th className="text-left font-medium px-4 py-2.5">Estado</th></tr></thead>
                  <tbody>
                    {shown.map((l) => {
                      const d = freightDue(db, l)
                      return (
                        <tr key={l.id} className="border-t border-line/60 hover:bg-subtle cursor-pointer" onClick={() => open({ kind: 'view-load', id: l.id })}>
                          <td className="px-4 py-2"><span className="font-medium text-ink">{l.number}</span>{isExportLoad(db, l) && <Badge tone="info" className="ml-1.5">Exp.</Badge>}<div className="text-[11.5px] text-muted">{date(l.date)}</div></td>
                          <td className="px-4 py-2 max-w-[260px]"><div className="truncate">{l.origin} → {l.destination}</div><div className="text-[11.5px] text-muted truncate">{clients(l) || 'Sin venta'}</div></td>
                          <td className="px-4 py-2"><div className="tabular">{l.truck || <span className="text-warning">Falta</span>}</div><div className="text-[11.5px] text-muted truncate max-w-[170px]">{l.driver || 'sin chofer'} · {carrier(l)}</div></td>
                          <td className="px-4 py-2 text-right tabular whitespace-nowrap">{kg(l.kg)}</td>
                          <td className="px-4 py-2"><Docs l={l} /></td>
                          <td className="px-4 py-2 text-right whitespace-nowrap"><div className="tabular">{l.freight.amount ? formatMoney(l.freight.amount, l.freight.currency) : '—'}</div><div className={cn('text-[11.5px]', d > 0.5 ? 'text-warning' : 'text-muted')}>{d > 0.5 ? 'a pagar' : l.freight.payer === 'Nosotros' ? (l.freight.inSale ? 'en la venta' : 'pagado') : `paga ${l.freight.payer.toLowerCase()}`}</div></td>
                          <td className="px-4 py-2"><Badge tone={LOAD_TONE[l.status]}>{l.status}</Badge></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              {list.length > 20 && <div className="border-t border-line px-4 py-2"><Button size="sm" variant="ghost" onClick={() => setAll((x) => !x)}>{all ? 'Ver menos' : `Ver todas (${list.length})`}</Button></div>}
            </>
          )}
        </Card>
      )}
      <p className="text-[11.5px] text-faint mt-3">Los papeles se cargan a mano (número, fecha y archivo): no hay conexión con SENASA. Remito y DTV-e se piden siempre; certificado de origen y fitosanitario, en exportación.</p>
    </div>
  )
}
