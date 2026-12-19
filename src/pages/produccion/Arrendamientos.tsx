import { useMemo, useState } from 'react'
import { FileSignature, HandCoins, PackageMinus, Pencil, Plus, Trash2, Wallet } from 'lucide-react'
import { useStore } from '@/data/store'
import { productLabel } from '@/data/selectors'
import type { Lease } from '@/data/types'
import { Badge, Button, Card, Drawer, EmptyState, FilterSelect, Metric, PageHeader, Progress, Tabs, useConfirm } from '@/components/ui'
import { LeaseDeliveryForm, LeaseForm } from '@/components/forms/land'
import { QuickPayment } from '@/components/forms/QuickPayment'
import { useParamOnce } from '@/lib/useParamOnce'
import { MediaGallery } from '@/components/media'
import { inCurrency, leaseSummary, type LeaseSummary } from '@/lib/land'
import { formatMoney } from '@/lib/currency'
import { formatQty } from '@/lib/units'
import { date } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useUndoableTransact } from '@/lib/useUndo'
import { releaseLinks } from '@/lib/onaccount'

const PRICE_LABEL: Record<Lease['priceType'], string> = { fijo: 'Monto fijo', especie: 'En especie', porcentaje: '% de la cosecha' }

/** Arrendamientos: contratos de tierra tomada o cedida, cuotas, pagos en plata o en especie. */
export function Arrendamientos() {
  const { db, today } = useStore()
  const undoTransact = useUndoableTransact()
  const confirm = useConfirm()
  const current = db.campaigns.find((c) => c.status === 'En curso')
  const campana = useParamOnce('campana')
  const [campaignId, setCampaignId] = useState<string | null>(() => (campana && db.campaigns.some((c) => c.id === campana) ? campana : current?.id ?? null))
  const [dir, setDir] = useState<'todos' | Lease['direction']>('todos')
  const [form, setForm] = useState<{ id?: string } | null>(null)
  const pagar = useParamOnce('pagar')
  const [pay, setPay] = useState<{ lease: Lease; s: LeaseSummary } | null>(() => {
    const l = pagar ? db.leases.find((x) => x.id === pagar) : undefined
    const s = l && leaseSummary(db, l, today)
    return l && s && s.unit === 'money' && s.balance > 0.5 ? { lease: l, s } : null
  })
  const [deliver, setDeliver] = useState<{ lease: Lease; s: LeaseSummary } | null>(null)
  const [detail, setDetail] = useState<string | null>(null)

  const rows = useMemo(() => db.leases
    .filter((l) => (!campaignId || l.campaignId === campaignId) && (dir === 'todos' || l.direction === dir))
    .map((l) => ({ l, s: leaseSummary(db, l, today) }))
    .sort((a, b) => (b.s.overdue > 0 ? 1 : 0) - (a.s.overdue > 0 ? 1 : 0) || (a.s.nextDue?.date ?? '9').localeCompare(b.s.nextDue?.date ?? '9')), [db, campaignId, dir, today])
  const fmt = (l: Lease, s: LeaseSummary, x: number) => (s.unit === 'money' ? formatMoney(x, l.currency) : formatQty(x, l.kindUnit ?? 'kg', db.settings.units))
  const owed = (cur: 'ARS' | 'USD') => rows.filter((r) => r.l.direction === 'tomado' && r.s.unit === 'money' && r.l.currency === cur).reduce((s, r) => s + r.s.balance, 0)
  const next = rows.filter((r) => r.l.direction === 'tomado' && r.s.nextDue).sort((a, b) => a.s.nextDue!.date.localeCompare(b.s.nextDue!.date))[0]
  const haTaken = rows.filter((r) => r.l.direction === 'tomado').reduce((s, r) => s + r.s.hectares, 0)
  const haCeded = rows.filter((r) => r.l.direction === 'cedido').reduce((s, r) => s + r.s.hectares, 0)
  const overdue = rows.filter((r) => r.s.overdue > 0.5)

  const remove = async (l: Lease) => {
    if (!(await confirm({ title: `Eliminar ${l.number}`, description: <>Se elimina el contrato con <b>{l.partyName}</b>. Las entregas ya registradas quedan en Stock. Los pagos quedan {l.partyId ? <>a cuenta de <b>{l.partyName}</b></> : 'en Finanzas, sin vínculo al contrato'}.</>, danger: true, confirmLabel: 'Eliminar' }))) return
    setDetail(null)
    undoTransact((d) => {
      d.leases = d.leases.filter((x) => x.id !== l.id)
      releaseLinks(d, 'lease', l.id, l.partyId)
      for (const a of d.adjustments) if (a.ref?.id === l.id) a.ref = undefined
      for (const t of d.tenancies) if (t.leaseId === l.id) t.leaseId = undefined
    }, 'Contrato eliminado')
  }
  const act = (l: Lease, s: LeaseSummary) => (s.unit === 'money' ? setPay({ lease: l, s }) : setDeliver({ lease: l, s }))
  const actLabel = (l: Lease, s: LeaseSummary) => (s.unit === 'money' ? (l.direction === 'tomado' ? 'Pagar' : 'Cobrar') : (l.direction === 'tomado' ? 'Entregar' : 'Recibir'))
  const open = detail ? rows.find((r) => r.l.id === detail) ?? (() => { const l = db.leases.find((x) => x.id === detail); return l ? { l, s: leaseSummary(db, l, today) } : undefined })() : undefined

  return (
    <div>
      <PageHeader eyebrow={<><FileSignature className="size-3.5" /> Producción</>} title="Arrendamientos"
        description="Tierra que tomás o cedés por campaña: cuotas, vencimientos y pagos en pesos, dólares o en especie."
        actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setForm({})}>Nuevo contrato</Button>} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <Metric label="Saldo a pagar ($)" value={formatMoney(owed('ARS'), 'ARS')} />
        {/* Sin contratos en dólares, el lugar lo ocupa la próxima cuota a pagar en lugar de un "US$ 0,00". */}
        {rows.some((r) => r.l.currency === 'USD' && r.s.unit === 'money')
          ? <Metric label="Saldo a pagar (US$)" value={formatMoney(owed('USD'), 'USD')} />
          : <Metric label="Próxima cuota a pagar" value={next ? date(next.s.nextDue!.date) : '—'} sub={next ? fmt(next.l, next.s, next.s.nextDue!.amount) : 'Nada pendiente'} />}
        <Metric label="Hectáreas tomadas / cedidas" value={`${haTaken} / ${haCeded} ha`} />
        <Metric label="Contratos con cuotas vencidas" value={overdue.length} tone={overdue.length ? 'negative' : undefined} />
      </div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <FilterSelect label="Campaña" value={campaignId ?? ''} onChange={(v) => setCampaignId(v || null)} options={[{ value: '', label: 'Todas las campañas' }, ...db.campaigns.map((c) => ({ value: c.id, label: c.name }))]} />
        <Tabs value={dir} onChange={setDir} items={[{ value: 'todos', label: 'Todos' }, { value: 'tomado', label: 'Tomo' }, { value: 'cedido', label: 'Cedo' }]} />
      </div>

      {rows.length === 0 ? (
        <Card className="py-14"><EmptyState icon={<FileSignature />} title="No hay contratos" description="Cargá los arrendamientos para controlar cuotas y vencimientos." action={<Button variant="primary" onClick={() => setForm({})}>Nuevo contrato</Button>} /></Card>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {rows.map(({ l, s }) => {
            const camp = db.campaigns.find((c) => c.id === l.campaignId)
            const pct = s.due > 0 ? Math.min(100, (s.paid / s.due) * 100) : 0
            return (
              <Card key={l.id} padded className="flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <button className="text-left min-w-0 cursor-pointer" onClick={() => setDetail(l.id)}>
                    <div className="flex items-center gap-2 flex-wrap"><span className="text-[12px] tabular text-muted">{l.number}</span><Badge tone={l.direction === 'tomado' ? 'warning' : 'info'}>{l.direction === 'tomado' ? 'Tomo' : 'Cedo'}</Badge>{s.overdue > 0.5 && <Badge tone="negative" dot>Vencido</Badge>}</div>
                    <div className="text-[15px] font-semibold text-ink mt-1 line-clamp-2 leading-snug">{l.partyName}</div>
                    <div className="text-[12.5px] text-muted">{camp?.name} · {s.hectares} ha · {PRICE_LABEL[l.priceType]}{l.priceType === 'porcentaje' ? ` (${l.percent}%)` : ''}</div>
                  </button>
                  <Button size="sm" variant={s.overdue > 0.5 ? 'primary' : 'secondary'} icon={s.unit === 'money' ? (l.direction === 'tomado' ? <Wallet className="size-3.5" /> : <HandCoins className="size-3.5" />) : <PackageMinus className="size-3.5" />} onClick={() => act(l, s)} disabled={s.balance <= 0.5}>{actLabel(l, s)}</Button>
                </div>
                <div>
                  <div className="flex justify-between text-[12.5px] mb-1"><span className="text-muted">{l.direction === 'tomado' ? 'Pagado' : 'Cobrado'} {fmt(l, s, s.paid)} de {fmt(l, s, s.due)}</span><span className="tabular text-ink-2">{Math.round(pct)}%</span></div>
                  <Progress value={pct} tone={s.overdue > 0.5 ? 'negative' : 'brand'} />
                </div>
                <div className="grid grid-cols-3 gap-2 text-[12.5px]">
                  <div><div className="text-muted">Saldo</div><div className="font-semibold tabular text-ink">{fmt(l, s, s.balance)}</div></div>
                  <div><div className="text-muted">Vencido</div><div className={cn('font-semibold tabular', s.overdue > 0.5 ? 'text-negative' : 'text-ink')}>{fmt(l, s, s.overdue)}</div></div>
                  <div><div className="text-muted">Próxima cuota</div><div className="font-semibold tabular text-ink">{s.nextDue ? date(s.nextDue.date) : '—'}</div></div>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      {open && (
        <Drawer open onClose={() => setDetail(null)} title={`${open.l.number} · ${open.l.partyName}`} subtitle={`${open.l.direction === 'tomado' ? 'Tierra que tomo' : 'Tierra que cedo'} · ${db.campaigns.find((c) => c.id === open.l.campaignId)?.name} · ${date(open.l.startDate)} al ${date(open.l.endDate)}`}
          actions={<><Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => setForm({ id: open.l.id })}>Editar</Button><Button size="icon-sm" variant="ghost" aria-label="Eliminar contrato" onClick={() => remove(open.l)}><Trash2 className="size-3.5" /></Button></>}>
          <LeaseDetail lease={open.l} s={open.s} fmt={(x) => fmt(open.l, open.s, x)} onAct={() => act(open.l, open.s)} actLabel={actLabel(open.l, open.s)} />
        </Drawer>
      )}
      {form && <LeaseForm id={form.id} onClose={() => setForm(null)} />}
      {pay && (
        <QuickPayment title={pay.lease.direction === 'tomado' ? 'Pagar arrendamiento' : 'Cobrar arrendamiento'} type={pay.lease.direction === 'tomado' ? 'egreso' : 'ingreso'}
          currency={pay.lease.currency} suggested={pay.s.overdue > 0.5 ? pay.s.overdue : pay.s.nextDue?.amount ?? pay.s.balance} link={{ kind: 'lease', id: pay.lease.id }}
          description={`Arrendamiento ${pay.lease.number} · ${pay.lease.partyName}`}
          category={pay.lease.direction === 'tomado' ? { match: /arrend/i, name: 'Arrendamientos' } : { match: /arrend/i, name: 'Arrendamientos cobrados' }}
          activity={pay.lease.direction === 'tomado' ? 'Producción propia' : 'Otros productos'} onClose={() => setPay(null)} />
      )}
      {deliver && <LeaseDeliveryForm lease={deliver.lease} suggestedKg={deliver.s.overdue > 0.5 ? deliver.s.overdue : deliver.s.nextDue?.amount ?? deliver.s.balance} onClose={() => setDeliver(null)} />}
    </div>
  )
}

function LeaseDetail({ lease, s, fmt, onAct, actLabel }: { lease: Lease; s: LeaseSummary; fmt: (x: number) => string; onAct: () => void; actLabel: string }) {
  const { db, today } = useStore()
  const plots = db.plots.filter((p) => lease.plotIds.includes(p.id))
  const payments = db.movements.filter((m) => m.link?.kind === 'lease' && m.link.id === lease.id).sort((a, b) => a.date.localeCompare(b.date))
  const deliveries = db.adjustments.filter((a) => a.ref?.kind === 'lease' && a.ref.id === lease.id).sort((a, b) => a.date.localeCompare(b.date))
  const perUnit = s.unit === 'kg' ? lease.kindUnitKg || 1 : 1
  let acc = 0
  return (
    <div className="flex flex-col gap-5">
      <div className={cn('grid grid-cols-2 gap-3', s.unit === 'money' && 'sm:grid-cols-4')}>
        <Metric label="Total" value={fmt(s.due)} />
        <Metric label={lease.direction === 'tomado' ? 'Pagado' : 'Cobrado'} value={fmt(s.paid)} />
        <Metric label="Saldo" value={fmt(s.balance)} />
        <Metric label="Vencido" value={fmt(s.overdue)} tone={s.overdue > 0.5 ? 'negative' : undefined} />
      </div>
      {s.balance > 0.5 && <Button variant="primary" className="self-start" onClick={onAct}>{actLabel}</Button>}
      <Card padded>
        <div className="text-[13px] font-semibold text-ink mb-2">Lotes ({s.hectares} ha)</div>
        <ul className="text-[13px] text-ink-2 grid sm:grid-cols-2 gap-1">{plots.map((p) => <li key={p.id}>{db.fields.find((f) => f.id === p.fieldId)?.name} · {p.name} · {p.hectares} ha</li>)}</ul>
        {lease.priceType !== 'fijo' && <div className="text-[12.5px] text-muted mt-2">Se paga con {productLabel(db.products.find((p) => p.id === lease.kindProductId))}{lease.priceType === 'porcentaje' ? `: ${lease.percent}% de lo cosechado en estos lotes` : ''}.</div>}
        {lease.notes && <p className="text-[12.5px] text-muted mt-2 whitespace-pre-line">{lease.notes}</p>}
      </Card>
      {lease.priceType !== 'porcentaje' && (
        <Card padded>
          <div className="text-[13px] font-semibold text-ink mb-2">Cuotas</div>
          <table className="w-full text-[13px]"><tbody>
            {lease.installments.map((c) => {
              acc += c.amount * perUnit
              const st = acc <= s.paid + 0.5 ? 'Pagada' : c.dueDate < today ? 'Vencida' : acc - c.amount * perUnit < s.paid ? 'Parcial' : 'Pendiente'
              return (
                <tr key={c.id} className="border-t border-line/60 first:border-0">
                  <td className="py-2 pr-2 tabular">{date(c.dueDate)}</td>
                  <td className="py-2 pr-2 text-muted">{c.note}</td>
                  <td className="py-2 pr-2 text-right tabular">{fmt(c.amount * perUnit)}</td>
                  <td className="py-2 text-right"><Badge tone={st === 'Pagada' ? 'positive' : st === 'Vencida' ? 'negative' : st === 'Parcial' ? 'warning' : 'neutral'}>{st}</Badge></td>
                </tr>
              )
            })}
          </tbody></table>
        </Card>
      )}
      <Card padded>
        <div className="text-[13px] font-semibold text-ink mb-2">{s.unit === 'money' ? (lease.direction === 'tomado' ? 'Pagos' : 'Cobros') : (lease.direction === 'tomado' ? 'Entregas de mercadería' : 'Mercadería recibida')}</div>
        {s.unit === 'money' ? (payments.length === 0 ? <p className="text-[13px] text-muted">Todavía no hay movimientos.</p> : (
          <ul className="text-[13px] divide-y divide-line/60">{payments.map((m) => <li key={m.id} className="py-2 flex justify-between gap-3"><span><span className="tabular">{date(m.date)}</span> · <span className="text-muted">{m.number} · {db.accounts.find((a) => a.id === m.accountId)?.name}</span></span><span className="tabular">{formatMoney(m.amount, m.currency)}{m.currency !== lease.currency && <span className="text-muted"> = {formatMoney(inCurrency(m, lease.currency), lease.currency)}</span>}</span></li>)}</ul>
        )) : (deliveries.length === 0 ? <p className="text-[13px] text-muted">Todavía no hay entregas.</p> : (
          <ul className="text-[13px] divide-y divide-line/60">{deliveries.map((a) => <li key={a.id} className="py-2 flex justify-between gap-3"><span><span className="tabular">{date(a.date)}</span> · <span className="text-muted">{db.locations.find((x) => x.id === a.locationId)?.name}</span></span><span className="tabular">{formatQty(Math.abs(a.kg), lease.kindUnit ?? 'kg', db.settings.units)}</span></li>)}</ul>
        ))}
      </Card>
      <MediaGallery kind="lease" refId={lease.id} title="Contrato y comprobantes" hint="Foto o PDF del contrato firmado, sellado, recibos." accept="image/*,application/pdf" cols={3} emptyText="Todavía no hay archivos." />
    </div>
  )
}
