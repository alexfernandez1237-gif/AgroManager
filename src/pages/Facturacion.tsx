import { useEffect, useMemo, useState } from 'react'
import { FileCheck2, FilePlus2, Plug, Receipt, Settings2 } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { inRange, periodRange, productLabel, saleTotal } from '@/data/selectors'
import { Badge, Button, ButtonLink, Card, EmptyState, PageHeader, SearchInput, StatStrip, Tabs, Toolbar } from '@/components/ui'
import { CBTE, cbteNumber } from '@/lib/fiscal'
import { arcaStatus, ENV_LABEL, IS_ONLINE_DEMO, type ArcaStatus } from '@/lib/arca'
import { date, kg, money, plural } from '@/lib/format'
import { cn, matches } from '@/lib/utils'

export function Facturacion() {
  const { db, idx, today } = useStore()
  const { period, open } = useUI()
  const { current, label } = periodRange(period, today)
  const [tab, setTab] = useState<'comprobantes' | 'pendientes'>('comprobantes')
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<ArcaStatus | null>(null)
  const [statusErr, setStatusErr] = useState('')
  useEffect(() => { arcaStatus().then(setStatus).catch((e: Error) => setStatusErr(e.message)) }, [])

  const invoices = useMemo(() => [...db.invoices].sort((a, b) => (a.fecha === b.fecha ? b.createdAt.localeCompare(a.createdAt) : b.fecha.localeCompare(a.fecha))), [db.invoices])
  const sign = (t: number) => (CBTE[t]?.kind === 'Nota de crédito' ? -1 : 1)
  const inPer = invoices.filter((i) => inRange(i.fecha, current))
  const billed = inPer.reduce((s, i) => s + sign(i.cbteTipo) * i.total, 0)
  const ivaDebito = inPer.reduce((s, i) => s + sign(i.cbteTipo) * i.iva.reduce((t, x) => t + x.importe, 0), 0)
  const invoicedSales = new Set(db.invoices.filter((i) => i.saleId && CBTE[i.cbteTipo]?.kind === 'Factura').map((i) => i.saleId))
  const pending = db.sales.filter((s) => s.status !== 'Anulada' && !invoicedSales.has(s.id) && inRange(s.date, current)).sort((a, b) => b.date.localeCompare(a.date))
  const shown = invoices.filter((i) => matches(q, idx.byId.client.get(i.clientId)?.name, cbteNumber(i.ptoVta, i.numero), i.cae))

  const envBadge = status ? (
    <Badge tone={status.env === 'produccion' ? 'positive' : status.ready ? 'info' : 'warning'} dot>{ENV_LABEL[status.env]}{!status.ready && ' · sin configurar'}</Badge>
  ) : statusErr ? <Badge tone="negative" dot>Servidor no disponible</Badge> : <Badge>Verificando…</Badge>

  return (
    <div>
      <PageHeader
        eyebrow={<><Receipt className="size-3.5" /> Gestión</>}
        title="Facturación electrónica"
        description="Comprobantes A, B y C con CAE de ARCA, a partir de tus ventas o en forma manual. Se pueden imprimir, guardar en PDF y enviar por WhatsApp."
        actions={<>
          {!IS_ONLINE_DEMO && <ButtonLink to="/config/general#facturacion" icon={<Settings2 className="size-4" />}>Configurar ARCA</ButtonLink>}
          <Button variant="primary" icon={<FilePlus2 className="size-4" />} onClick={() => open({ kind: 'invoice' })}>Nueva factura</Button>
        </>}
      />

      <div className={cn('mb-5 flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3', status?.env === 'produccion' && status.ready ? 'border-positive/30 bg-positive-soft/40' : 'border-line bg-surface')}>
        <Plug className="size-4 text-muted" />
        <span className="text-[13px] text-ink-2">Conexión con ARCA:</span>
        {envBadge}
        {status?.cuit && <span className="text-[12.5px] text-muted">CUIT {status.cuit}</span>}
        {status?.cert && <span className="text-[12.5px] text-muted">Certificado vigente hasta {date(status.cert.validTo)}</span>}
        <span className="text-[12.5px] text-muted flex-1 min-w-[200px]">
          {statusErr ? statusErr : IS_ONLINE_DEMO ? 'Modo prueba: podés hacer todo el circuito, pero los comprobantes no tienen validez fiscal. Para facturar de verdad hace falta el servidor de AgroManager con tu certificado de ARCA.' : status?.env === 'simulacion' ? 'Los comprobantes son de prueba y no tienen validez fiscal. Para facturar de verdad, configurá el certificado.' : status && !status.ready ? status.problems.join(' ') : ''}
        </span>
      </div>

      <Card padded className="mb-6">
        <StatStrip items={[
          { label: `Facturado · ${label.toLowerCase()}`, value: money(billed), sub: `${plural(inPer.length, 'comprobante', 'comprobantes')}` },
          { label: 'IVA débito fiscal', value: money(ivaDebito), sub: 'Facturas menos notas de crédito' },
          { label: 'Ventas sin facturar', value: pending.length, tone: pending.length ? 'warning' : undefined, sub: pending.length ? money(pending.reduce((s, x) => s + saleTotal(x), 0)) : 'Todo facturado' },
          { label: 'Punto de venta', value: String(db.settings.fiscal?.ptoVta ?? 1).padStart(5, '0'), sub: db.settings.fiscal?.ivaCondition ?? '' },
        ]} />
      </Card>

      <Card className="overflow-hidden">
        <Toolbar>
          <Tabs value={tab} onChange={setTab} items={[{ value: 'comprobantes', label: 'Comprobantes emitidos', count: invoices.length }, { value: 'pendientes', label: 'Ventas sin facturar', count: pending.length }]} />
          {tab === 'comprobantes' && <SearchInput value={q} onChange={setQ} placeholder="Buscar cliente, número o CAE…" className="w-full sm:w-64 sm:ml-auto" />}
        </Toolbar>
        {tab === 'comprobantes' ? (
          shown.length ? (
            <div className="divide-y divide-line/70">
              {shown.map((i) => {
                const c = CBTE[i.cbteTipo]
                const nc = c.kind === 'Nota de crédito'
                return (
                  <button key={i.id} onClick={() => open({ kind: 'view-invoice', id: i.id })} className="w-full flex items-center gap-4 px-4 py-3 text-left hover:bg-ink/[0.025] cursor-pointer">
                    <span className={cn('size-10 shrink-0 rounded-xl border-2 grid place-items-center text-[17px] font-bold', nc ? 'border-warning text-warning' : 'border-ink text-ink')}>{c.letra}</span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-[13.5px] font-medium text-ink truncate">{idx.byId.client.get(i.clientId)?.name ?? '—'}</span>
                      <span className="block text-[12px] text-muted truncate">{c.kind} {cbteNumber(i.ptoVta, i.numero)} · {date(i.fecha)} · CAE {i.cae}</span>
                    </span>
                    {i.env !== 'produccion' && <Badge tone="warning">{i.env === 'simulacion' ? 'Simulación' : 'Homologación'}</Badge>}
                    <span className={cn('text-[14px] font-semibold tabular whitespace-nowrap', nc ? 'text-warning' : 'text-ink')}>{nc ? '−' : ''} {money(i.total)}</span>
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="py-14"><EmptyState art="receipt" title="Todavía no hay comprobantes" description="Emití tu primera factura desde una venta o en forma manual." action={<Button variant="primary" icon={<FilePlus2 className="size-4" />} onClick={() => open({ kind: 'invoice' })}>Nueva factura</Button>} /></div>
          )
        ) : pending.length ? (
          <div className="divide-y divide-line/70">
            {pending.map((s) => (
              <div key={s.id} className="flex items-center gap-4 px-4 py-3">
                <span className="size-10 shrink-0 rounded-xl bg-brand-50 text-brand-700 grid place-items-center"><Receipt className="size-4" /></span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[13.5px] font-medium text-ink truncate">{idx.byId.client.get(s.clientId)?.name} <span className="text-faint font-normal">{s.number}</span></span>
                  <span className="block text-[12px] text-muted truncate">{date(s.date)} · {kg(s.kg)} de {productLabel(idx.byId.product.get(s.productId))} · {idx.byId.client.get(s.clientId)?.ivaCondition ?? 'condición IVA sin cargar'}</span>
                </span>
                <span className="text-[14px] font-semibold tabular whitespace-nowrap">{money(saleTotal(s))}</span>
                <Button size="sm" variant="primary" icon={<FileCheck2 className="size-3.5" />} onClick={() => open({ kind: 'invoice', saleId: s.id })}>Facturar</Button>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-14"><EmptyState art="done" title="No hay ventas pendientes de facturar" description={`Todas las ventas de ${label.toLowerCase()} tienen comprobante.`} /></div>
        )}
      </Card>
    </div>
  )
}
