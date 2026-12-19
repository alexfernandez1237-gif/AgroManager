import { FileCheck2, ArrowDownLeft, ArrowRight, ArrowUpRight, Check, FileText, HandCoins, Pencil, Scale, Store, Trash2, Truck, Warehouse } from 'lucide-react'
import { useStore } from '@/data/store'
import { MediaGallery } from '@/components/media'
import { CBTE, cbteNumber } from '@/lib/fiscal'
import { useUndoableRemove } from '@/lib/useUndo'
import { useUI } from '@/components/layout/ui-state'
import {
  Badge, Button, Card, DetailRow, Drawer, EmptyState, IconBox, Ring, useConfirm, useToast,
} from '@/components/ui'
import {
  payStatus, productLabel, purchaseBalance, purchaseGoods, purchaseTotal, saleBalance, saleTotal, balanceInOpCurrency, type Index, } from '@/data/selectors'
import type { DB, Movement, Purchase, Sale } from '@/data/types'
import { date, kg, money, money2, plural } from '@/lib/format'
import { formatMoney } from '@/lib/currency'
import { consignmentInfo, mvARS, pendingConsignment } from '@/data/selectors'
import { diffDays } from '@/lib/format'
import { unitInfo } from '@/lib/units'
import { MovementTypeBadge, PayBadge, SaleStatusBadge } from './StatusBadges'
import { cn } from '@/lib/utils'
import { FitValue } from '@/components/ui/FitValue'
import { NEGATIVE, POSITIVE } from '@/lib/palette'
import { PurchasePackRuns, SaleTrace } from '@/components/forms/packing'
import { SaleLoadCard } from '@/components/forms/logistics'
import { SaleRefCard } from '@/components/forms/prices'

function linkedMovements(db: DB, id: string) {
  return db.movements.filter((m) => m.link?.id === id).sort((a, b) => b.date.localeCompare(a.date))
}

function PaymentsList({ items, idx }: { items: Movement[]; idx: Index }) {
  const { open } = useUI()
  if (!items.length) return <div className="rounded-xl border border-dashed border-line py-6"><EmptyState title="Sin movimientos registrados" /></div>
  return (
    <div className="rounded-xl border border-line bg-surface divide-y divide-line">
      {items.map((m) => (
        <button key={m.id} onClick={() => open({ kind: 'view-movement', id: m.id })} className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-subtle cursor-pointer">
          <span className={cn('size-7 rounded-full grid place-items-center', m.type === 'ingreso' ? 'bg-positive-soft text-positive' : 'bg-warning-soft text-warning')}>
            {m.type === 'ingreso' ? <ArrowDownLeft className="size-3.5" /> : <ArrowUpRight className="size-3.5" />}
          </span>
          <div className="flex-1 min-w-0">
            <div className="text-[13px] text-ink truncate">{m.description}</div>
            <div className="text-[12px] text-muted">{date(m.date)} · {m.method} · {idx.byId.account.get(m.accountId)?.name}</div>
          </div>
          <div className="text-[13.5px] font-medium tabular text-ink">{formatMoney(m.amount, m.currency)}</div>
        </button>
      ))}
    </div>
  )
}

export function MovementDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { db, idx } = useStore()
  const { open } = useUI()
  const confirm = useConfirm()
  const undoRemove = useUndoableRemove()

  const m = db.movements.find((x) => x.id === id)
  if (!m) return null
  const link = m.link
  const linkTarget = link?.kind === 'purchase' ? db.purchases.find((p) => p.id === link.id) : link?.kind === 'sale' ? db.sales.find((s) => s.id === link.id) : undefined
  const lot = m.lotId ? idx.byId.lot.get(m.lotId) : undefined
  const party = m.partyId ? idx.byId.client.get(m.partyId) ?? idx.byId.supplier.get(m.partyId) : undefined
  const cheque = db.cheques.find((c) => c.movementId === m.id)
  const del = async () => {
    if (cheque && cheque.status !== 'En cartera' && cheque.status !== 'Emitido') {
      await confirm({ title: 'No se puede eliminar el movimiento', description: <>Su cheque <b>N° {cheque.number}</b> ya está <b>{cheque.status.toLowerCase()}</b>. Si hubo un error, registrá un movimiento que lo corrija.</>, confirmLabel: 'Entendido', notice: true })
      return
    }
    if (await confirm({ title: 'Eliminar movimiento', description: <>Se eliminará <b>{m.number}</b> por <b>{formatMoney(m.amount, m.currency)}</b>{cheque && <> y el cheque <b>N° {cheque.number}</b></>}.{link && ' El saldo de la operación vinculada volverá a quedar pendiente.'}</>, danger: true, confirmLabel: 'Eliminar' })) {
      undoRemove('movements', m.id, 'Movimiento eliminado')
      onClose()
    }
  }
  return (
    <Drawer
      open
      onClose={onClose}
      width="max-w-lg"
      title={<span className="flex items-center gap-2">{m.number} <MovementTypeBadge type={m.type} transfer={!!m.transferId} /></span>}
      subtitle={m.description}
      actions={
        <>
          {m.type === 'ingreso' && !m.transferId && <Button size="sm" icon={<FileText className="size-3.5" />} onClick={() => open({ kind: 'doc', doc: 'recibo', id: m.id })}>Recibo</Button>}
          <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => open({ kind: 'movement', id: m.id })}>Editar</Button>
          <Button size="icon-sm" variant="ghost" aria-label="Eliminar" onClick={del}><Trash2 className="size-4 text-negative" /></Button>
        </>
      }
    >
      <Card padded className="mb-4">
        <div className="text-[12.5px] text-muted">Importe</div>
        {m.transferId && <div className="text-[12px] text-transfer mb-1">Transferencia interna: no afecta ingresos ni egresos.</div>}
        <div className={cn('text-[28px] font-semibold tabular tracking-tight', m.transferId ? 'text-transfer' : m.type === 'ingreso' ? 'text-positive' : 'text-ink')}>
          {m.type === 'ingreso' ? '+' : '−'} {formatMoney(m.amount, m.currency)}
        </div>
      </Card>
      <Card className="px-5 py-1">
        <dl>
          <DetailRow label="Fecha">{date(m.date)}</DetailRow>
          {m.transferId ? (
            <DetailRow label={m.type === 'egreso' ? 'Hacia' : 'Desde'}>{idx.byId.account.get(db.movements.find((x) => x.transferId === m.transferId && x.id !== m.id)?.accountId ?? '')?.name ?? '—'}</DetailRow>
          ) : (
            <DetailRow label="Categoría">{idx.byId.category.get(m.categoryId)?.name}</DetailRow>
          )}
          <DetailRow label="Actividad">{m.activity}</DetailRow>
          <DetailRow label="Cuenta">{idx.byId.account.get(m.accountId)?.name}</DetailRow>
          <DetailRow label="Medio de pago">{m.method}</DetailRow>
          {party && <DetailRow label={m.type === 'ingreso' ? 'Cliente' : 'Proveedor'}>{party.name}</DetailRow>}
          {lot && <DetailRow label="Lote">{idx.byId.field.get(lot.fieldId)?.name} · {lot.name}</DetailRow>}
          {!m.transferId && <DetailRow label="Comprobante">
            {m.receipt ? <span className="inline-flex items-center gap-1.5"><FileText className="size-3.5 text-muted" />{m.receipt}</span> : <Badge tone="warning">Sin comprobante</Badge>}
          </DetailRow>}
          {link?.kind === 'herd' && db.herdMoves.some((h) => h.id === link.id) && (
            <DetailRow label="Vinculado a">
              <button className="text-brand-700 hover:underline cursor-pointer" onClick={() => open({ kind: 'herd', id: link.id })}>{(() => { const h = db.herdMoves.find((x) => x.id === link.id)!; return `${h.kind} de hacienda ${h.number}` })()}</button>
            </DetailRow>
          )}
          {link?.kind === 'load' && db.loads.some((l) => l.id === link.id) && (
            <DetailRow label="Vinculado a">
              <button className="text-brand-700 hover:underline cursor-pointer" onClick={() => open({ kind: 'view-load', id: link.id })}>Flete de la carga {db.loads.find((l) => l.id === link.id)!.number}</button>
            </DetailRow>
          )}
          {linkTarget && (
            <DetailRow label="Vinculado a">
              <button className="text-brand-700 hover:underline cursor-pointer" onClick={() => open({ kind: link!.kind === 'purchase' ? 'view-purchase' : 'view-sale', id: linkTarget.id })}>
                {link!.kind === 'purchase' ? 'Compra' : 'Venta'} {linkTarget.number}
              </button>
            </DetailRow>
          )}
          {m.notes && <DetailRow label="Observaciones">{m.notes}</DetailRow>}
          <DetailRow label="Registrado">{new Date(m.createdAt).toLocaleString('es-AR')}</DetailRow>
        </dl>
      </Card>
      <Card padded className="mt-4">
        <MediaGallery kind="movement" refId={m.id} title="Comprobantes adjuntos" accept="image/*,application/pdf" emptyText="Sin archivos. Subí la foto o el PDF del comprobante." />
      </Card>
    </Drawer>
  )
}

function OperationDetail({ op, kind, onClose }: { op: Purchase | Sale; kind: 'purchase' | 'sale'; onClose: () => void }) {
  const { db, idx, today, transact } = useStore()
  const { open } = useUI()
  const confirm = useConfirm()
  const undoRemove = useUndoableRemove()
  const toast = useToast()
  const isP = kind === 'purchase'
  const p = op as Purchase
  const s = op as Sale
  const total = isP ? purchaseTotal(p) : saleTotal(s)
  const settled = isP ? idx.paid.get(op.id) ?? 0 : idx.collected.get(op.id) ?? 0
  const balance = isP ? purchaseBalance(p, idx) : saleBalance(s, idx)
  const party = isP ? idx.byId.supplier.get(p.supplierId) : idx.byId.client.get(s.clientId)
  const product = idx.byId.product.get(op.productId)
  const movs = linkedMovements(db, op.id)
  const status = payStatus(total, settled, op.dueDate, today)
  // Importes en la moneda de la operación (las de dólares se siguen en dólares).
  const usd = op.currency === 'USD'
  const fm = (ars: number) => formatMoney(balanceInOpCurrency(ars, op), op.currency)
  const qty = op.unit !== 'kg' ? `${(op.kg / (op.unitKg || 1)).toLocaleString('es-AR', { maximumFractionDigits: 1 })} ${unitInfo(op.unit).plural}` : kg(op.kg)
  const ppk = usd ? `US$\u00a0${op.pricePerKg.toLocaleString('es-AR', { maximumFractionDigits: 3 })}` : money2(op.pricePerKg)
  const voided = !isP && s.status === 'Anulada'
  const consig = !isP ? consignmentInfo(s) : { settled: false, kgSold: 0, gross: 0, commission: 0, charges: 0, net: 0 }
  const pendingC = !isP && pendingConsignment(s)
  const pendingLate = pendingC && diffDays(today, s.date) > 15
  const saleInvoice = !isP ? db.invoices.find((i) => i.saleId === op.id && CBTE[i.cbteTipo]?.kind === 'Factura') : undefined
  const lifecycle = isP
    ? [
        { label: 'Registrada', sub: date(op.date), done: true },
        { label: 'En stock', sub: 'Ingresó al depósito', done: true },
        { label: 'Pagada', sub: settled >= total - 1 ? 'Completo' : status === 'Vencido' ? 'Vencida' : `Saldo ${fm(balance)}`, done: settled >= total - 1, warn: status === 'Vencido' },
      ]
    : [
        { label: 'Registrada', sub: date(op.date), done: true },
        { label: voided ? 'Anulada' : 'Entregada', sub: voided ? 'Stock devuelto' : s.status === 'Pendiente de entrega' ? 'Pendiente' : 'Salió del depósito', done: !voided && s.status !== 'Pendiente de entrega', warn: voided },
        ...(s.saleType === 'Consignación' ? [{ label: 'Liquidada', sub: consig.settled ? date(s.consignment!.settledDate!) : voided ? '—' : `Hace ${plural(diffDays(today, s.date), 'día', 'días')}`, done: consig.settled, warn: pendingLate }] : []),
        { label: 'Cobrada', sub: voided ? '—' : balance <= 0 ? 'Completo' : status === 'Vencido' && !pendingC ? 'Vencida' : `Saldo ${fm(balance)}`, done: !voided && balance <= 0, warn: !voided && status === 'Vencido' && !pendingC },
      ]

  const del = async () => {
    // Lo que no se puede deshacer borrando: una factura electrónica emitida o un cheque que ya se movió.
    const inv = !isP ? db.invoices.find((x) => x.saleId === op.id && x.env !== 'simulacion') : undefined
    const movIds = new Set(movs.map((m) => m.id))
    const usedCheque = db.cheques.find((c) => c.movementId && movIds.has(c.movementId) && c.status !== 'En cartera' && c.status !== 'Emitido')
    // Una compra que es el origen de una partida de empaque: borrarla deja la partida sin trazabilidad.
    const packed = isP ? db.packRuns.find((r) => r.origin.kind === 'purchase' && r.origin.purchaseId === op.id) : undefined
    if (packed) {
      await confirm({ title: `No se puede eliminar la compra ${op.number}`, description: <>Es el origen de la partida de empaque <b>{packed.number}</b>. Eliminá primero la partida desde Empaque, o corregí la compra editándola.</>, confirmLabel: 'Entendido', notice: true })
      return
    }
    if (inv || usedCheque) {
      await confirm({
        title: `No se puede eliminar la ${isP ? 'compra' : 'venta'} ${op.number}`,
        description: inv
          ? <>Tiene la factura <b>{String(inv.ptoVta).padStart(5, '0')}-{String(inv.numero).padStart(8, '0')}</b> emitida en ARCA. Anulá la venta y emití una nota de crédito desde Facturación.</>
          : <>El cheque <b>N° {usedCheque!.number}</b> de un {isP ? 'pago' : 'cobro'} ya está <b>{usedCheque!.status.toLowerCase()}</b>. {isP ? 'Corregí la compra editándola.' : 'Si la venta no va, anulala: los cobros se mantienen.'}</>,
        confirmLabel: 'Entendido',
        notice: true,
      })
      return
    }
    const chq = db.cheques.filter((c) => c.movementId && movIds.has(c.movementId)).length
    const inLoad = !isP ? db.loads.find((l) => l.saleIds.includes(op.id)) : undefined
    const ok = await confirm({
      title: `Eliminar ${isP ? 'compra' : 'venta'} ${op.number}`,
      description: <>Se eliminará la operación{movs.length > 0 ? <> junto con <b>{[plural(movs.length, `${isP ? 'pago' : 'cobro'} vinculado`, `${isP ? 'pagos' : 'cobros'} vinculados`), chq > 0 ? plural(chq, 'cheque', 'cheques') : ''].filter(Boolean).join(' y ')}</b></> : null}. Se {isP ? 'descontarán' : 'devolverán'} <b>{kg(op.kg)}</b> {isP ? 'del' : 'al'} stock.{inLoad && <> También sale de la carga <b>{inLoad.number}</b>.</>}</>,
      danger: true,
      confirmLabel: 'Eliminar',
    })
    if (ok) {
      undoRemove(isP ? 'purchases' : 'sales', op.id, `${isP ? 'Compra' : 'Venta'} ${op.number} eliminada`, 'Stock y saldos recalculados.')
      onClose()
    }
  }
  const voidSale = async () => {
    // Lo ya cobrado no se pierde: queda a cuenta del cliente (saldo a favor), para imputarlo a otra venta o devolverlo.
    const paid = db.movements.filter((m) => m.type === 'ingreso' && m.link?.kind === 'sale' && m.link.id === s.id)
    const paidTotal = paid.reduce((t, m) => t + mvARS(m), 0)
    if (await confirm({ title: `Anular venta ${s.number}`, description: paid.length ? <>La mercadería vuelve al stock y el saldo del cliente se cancela. Lo ya cobrado (<b>{money(paidTotal)}</b>) queda a cuenta de {party?.name ?? 'el cliente'}, como saldo a favor.</> : 'La mercadería vuelve al stock y el saldo del cliente se cancela.', confirmLabel: 'Anular venta', danger: true })) {
      transact((d) => {
        d.sales.find((x) => x.id === s.id)!.status = 'Anulada'
        for (const m of d.movements) if (m.type === 'ingreso' && m.link?.kind === 'sale' && m.link.id === s.id) { m.link = { kind: 'onAccount', id: s.clientId }; m.partyId = s.clientId }
      })
      toast({ tone: 'success', title: `Venta ${s.number} anulada`, description: paid.length ? `${money(paidTotal)} quedan a cuenta de ${party?.name ?? 'el cliente'}.` : undefined })
      // Si estaba facturada, la factura sigue vigente en ARCA hasta que se emita la nota de crédito.
      const billed = db.invoices.find((x) => x.saleId === s.id && !x.asoc && !db.invoices.some((y) => y.asoc?.invoiceId === x.id))
      if (billed) toast({ tone: 'info', sticky: true, title: 'Falta la nota de crédito', description: `La venta tenía la factura ${String(billed.ptoVta).padStart(5, '0')}-${String(billed.numero).padStart(8, '0')}: sigue vigente en ARCA hasta que la anules con una nota de crédito.`, action: { label: 'Emitir nota de crédito', run: () => { onClose(); setTimeout(() => open({ kind: 'invoice', creditFor: billed.id }), 50) } } })
    }
  }

  return (
    <Drawer
      open
      onClose={onClose}
      title={<span className="flex items-center gap-2 flex-wrap">{isP ? 'Compra' : 'Venta'} {op.number} {!isP && <SaleStatusBadge status={s.status} />}</span>}
      subtitle={`${party?.name ?? ''} · ${date(op.date)}`}
      actions={
        <>
          <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => open({ kind, id: op.id })}>Editar</Button>
          <Button size="icon-sm" variant="ghost" aria-label="Eliminar" onClick={del}><Trash2 className="size-4 text-negative" /></Button>
        </>
      }
    >
      {/* Flujo de la mercadería */}
      <Card padded className="mb-4">
        <div className="flex items-center gap-3">
          <div className="flex-1 min-w-0 text-center">
            <IconBox tone={isP ? 'info' : 'brand'} size="lg" className="mx-auto">{isP ? <Truck /> : <Warehouse />}</IconBox>
            <div className="text-[12.5px] font-medium text-ink mt-2 leading-snug line-clamp-2 hyphens-auto">{isP ? party?.name : idx.byId.location.get(op.locationId)?.name}</div>
            <div className="text-[11.5px] text-muted">{isP ? 'Proveedor' : 'Depósito de origen'}</div>
          </div>
          <div className="flex-1 min-w-0 flex flex-col items-center">
            <div className="text-[15px] min-[400px]:text-[18px] leading-tight text-center text-balance font-semibold tabular text-ink">{qty}</div>
            <div className="w-full flex items-center gap-1 my-1"><span className="h-px flex-1 bg-line-strong" /><ArrowRight className="size-4 text-faint" /></div>
            <div className="text-[11.5px] text-muted truncate max-w-full">{productLabel(product)} · {ppk}/kg{op.unit !== 'kg' ? ` · ${kg(op.kg)}` : ''}</div>
          </div>
          <div className="flex-1 min-w-0 text-center">
            <IconBox tone={isP ? 'brand' : 'positive'} size="lg" className="mx-auto">{isP ? <Warehouse /> : <Store />}</IconBox>
            <div className="text-[12.5px] font-medium text-ink mt-2 leading-snug line-clamp-2 hyphens-auto">{isP ? idx.byId.location.get(op.locationId)?.name : party?.name}</div>
            <div className="text-[11.5px] text-muted">{isP ? 'Depósito de destino' : 'Cliente'}</div>
          </div>
        </div>
      </Card>

      {/* Ciclo de vida */}
      <Card padded className="mb-4">
        <ol className="flex items-start">
          {lifecycle.map((st, i) => (
            <li key={st.label} className="flex-1 flex flex-col items-center text-center relative">
              {i > 0 && <span className={cn('absolute top-3 right-1/2 w-full h-0.5 -z-0', st.done ? 'bg-brand-500' : 'bg-line')} />}
              <span className={cn('relative z-[1] size-6 rounded-full grid place-items-center text-[11px] font-semibold ring-4 ring-surface', st.done ? 'bg-brand-600 text-on-brand' : st.warn ? 'bg-negative-soft text-negative' : 'bg-ink/[0.06] text-faint')}>{st.done ? <Check className="size-3.5" /> : i + 1}</span>
              <span className={cn('text-[11.5px] min-[400px]:text-[12px] mt-1.5 px-0.5 leading-tight', st.done ? 'text-ink font-medium' : st.warn ? 'text-negative' : 'text-muted')}>{st.label}</span>
              <span className="text-[11px] text-faint">{st.sub}</span>
            </li>
          ))}
        </ol>
      </Card>

      {/* Consignación: liquidación del consignatario */}
      {!isP && s.saleType === 'Consignación' && !voided && (
        <Card padded className="mb-4">
          <div className="flex items-start gap-3">
            <IconBox tone={consig.settled ? 'positive' : pendingLate ? 'warning' : 'info'}><Scale /></IconBox>
            <div className="flex-1 min-w-0">
              <div className="text-[13.5px] font-semibold text-ink">{consig.settled ? `Liquidación ${s.consignment!.number ?? ''} del ${date(s.consignment!.settledDate!)}` : 'En consignación, a liquidar'}</div>
              {consig.settled ? (
                <dl className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2 text-[12px]">
                  <div><dt className="text-muted">Vendido</dt><dd className="font-medium text-ink tabular">{kg(consig.kgSold)}{s.kg - consig.kgSold > 0.5 && <span className="text-warning"> · merma {kg(s.kg - consig.kgSold)}</span>}</dd></div>
                  <div><dt className="text-muted">Venta bruta</dt><dd className="font-medium text-ink tabular">{formatMoney(consig.gross, op.currency)}</dd></div>
                  <div><dt className="text-muted">Comisión {s.consignment!.commissionPct} % y gastos</dt><dd className="font-medium text-ink tabular">− {formatMoney(consig.commission + consig.charges, op.currency)}</dd></div>
                  <div><dt className="text-muted">Neto</dt><dd className="font-semibold text-ink tabular">{formatMoney(consig.net, op.currency)}</dd></div>
                </dl>
              ) : (
                <p className="text-[12.5px] text-muted mt-0.5">Salió hace {diffDays(today, s.date)} días con un precio estimado de {ppk}/kg. Cuando el consignatario venda, cargá su liquidación: kilos vendidos, precio, comisión y gastos.</p>
              )}
            </div>
          </div>
          <Button className="mt-3 w-full justify-center" variant={consig.settled ? 'secondary' : 'primary'} icon={<Scale className="size-4" />} onClick={() => open({ kind: 'consignment', id: s.id })}>
            {consig.settled ? 'Corregir liquidación' : 'Cargar liquidación del consignatario'}
          </Button>
        </Card>
      )}

      {/* Trazabilidad del galpón: de qué partidas salió la carga, o adónde fue lo comprado */}
      {!isP && !voided && <SaleLoadCard sale={s} />}
      {!isP && !voided && <SaleTrace sale={s} />}
      {!isP && !voided && <SaleRefCard sale={s as Sale} />}
      {isP && <PurchasePackRuns purchaseId={p.id} />}

      {/* Cobro / pago */}
      <Card padded className="mb-4">
        <div className="flex items-center gap-4 sm:gap-5">
          <Ring value={voided ? 0 : total ? (settled / total) * 100 : 0} size={84} stroke={8} color={status === 'Vencido' && !voided ? NEGATIVE : POSITIVE}>
            <div className="text-[16px] font-semibold tabular">{voided ? '—' : `${total ? Math.round((settled / total) * 100) : 0}%`}</div>
          </Ring>
          {/* Angosto (celular chico): filas etiqueta–importe; si no, tres columnas. */}
          <div className="flex-1 min-w-0 grid grid-cols-1 gap-1.5 min-[420px]:grid-cols-3 min-[420px]:gap-3 text-[12px]">
            {([
              ['Total', fm(total), 'text-ink', usd ? `${money(total)} a $\u00a0${op.fxRate}` : undefined],
              [isP ? 'Pagado' : 'Cobrado', fm(settled), 'text-positive', undefined],
              ['Saldo', fm(balance), balance > 0 ? 'text-warning' : 'text-ink', undefined],
            ] as const).map(([label, value, tone, note]) => (
              <div key={label} className="min-w-0 flex items-baseline justify-between gap-2 min-[420px]:block">
                <div className="text-muted">{label}</div>
                <div className="min-w-0 text-right min-[420px]:text-left">
                  <div className={cn('text-[15px] font-semibold tabular', tone)}><FitValue value={value} /></div>
                  {note && <div className="text-[11px] text-muted">{note}</div>}
                </div>
              </div>
            ))}
            <div className="min-[420px]:col-span-3 flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 min-[420px]:mt-0">{voided ? <span className="text-muted">Venta anulada: no se cobra</span> : pendingC ? <span className="text-muted">Importe estimado: se confirma con la liquidación</span> : <><PayBadge status={status} /><span className="text-muted">Vence {date(op.dueDate)}</span></>}</div>
          </div>
        </div>
        {balance > 0 && (!('status' in op) || s.status !== 'Anulada') && (
          <Button className="mt-4 w-full justify-center" variant="primary" icon={<HandCoins className="size-4" />} onClick={() => open({ kind: 'payment', mode: isP ? 'pago' : 'cobro', linkId: op.id })}>
            {isP ? 'Registrar pago' : 'Registrar cobro'} · {fm(balance)}
          </Button>
        )}
      </Card>
      <Card className="px-5 py-1 mb-4">
        <dl>
          <DetailRow label={isP ? 'Proveedor' : 'Cliente'}>
            <button className="text-brand-700 hover:underline cursor-pointer" onClick={() => open({ kind: isP ? 'view-supplier' : 'view-client', id: party!.id })}>{party?.name}</button>
          </DetailRow>
          {!isP && s.saleType && <DetailRow label="Tipo de venta">{s.saleType}{s.destination ? ` · ${s.destination}` : ''}</DetailRow>}
          {isP && p.condition && <DetailRow label="Cómo se compró">{p.condition}</DetailRow>}
          {isP && p.terms && <DetailRow label="Condiciones de pago">{p.terms}</DetailRow>}
          {isP && p.origin && <DetailRow label="Origen">{[p.origin.place, p.origin.renspa ? `RENSPA ${p.origin.renspa}` : ''].filter(Boolean).join(' · ')}</DetailRow>}
          <DetailRow label="Producto">{productLabel(product)}</DetailRow>
          <DetailRow label={isP ? 'Destino' : 'Origen'}>{idx.byId.location.get(op.locationId)?.name}</DetailRow>
          <DetailRow label="Cantidad">{qty}{op.unit !== 'kg' && ` (${kg(op.kg)})`}</DetailRow>
          <DetailRow label={pendingC ? 'Precio estimado por kg' : 'Precio por kg'}>{ppk}</DetailRow>
          <DetailRow label="Moneda">{usd ? `Dólares · tipo de cambio $\u00a0${op.fxRate?.toLocaleString('es-AR')}` : 'Pesos'}</DetailRow>
          {isP ? (
            <>
              <DetailRow label="Mercadería">{money(purchaseGoods(p))}</DetailRow>
              <DetailRow label="Flete">{money(p.freight)}</DetailRow>
              <DetailRow label="Gastos adicionales">{money(p.extraCosts)}</DetailRow>
              <DetailRow label="Costo final por kg">{money2(total / p.kg)}</DetailRow>
            </>
          ) : (
            <>
              <DetailRow label="Gastos asociados">{money(s.expenses)}</DetailRow>
              <DetailRow label="Ingreso neto">{money(total - s.expenses)}</DetailRow>
              <DetailRow label="Actividad">{s.activity}</DetailRow>
            </>
          )}
          {op.notes && <DetailRow label="Observaciones">{op.notes}</DetailRow>}
        </dl>
      </Card>
      <Card padded className="mb-4">
        <MediaGallery kind={kind} refId={op.id} title={isP ? 'Remitos y facturas' : 'Remitos y comprobantes'} hint="Foto del remito firmado, factura o carta de porte." accept="image/*,application/pdf" emptyText="Sin archivos adjuntos." />
      </Card>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mb-2">
        <h4 className="text-[13px] font-semibold text-ink">Movimientos vinculados</h4>
        <div className="flex flex-wrap justify-end gap-1">
          {!isP && s.status !== 'Anulada' && (saleInvoice
            ? <Button size="sm" variant="ghost" icon={<FileCheck2 className="size-3.5" />} onClick={() => open({ kind: 'view-invoice', id: saleInvoice.id })}>Ver factura {CBTE[saleInvoice.cbteTipo].letra} {cbteNumber(saleInvoice.ptoVta, saleInvoice.numero)}</Button>
            : <Button size="sm" variant="ghost" icon={<FileCheck2 className="size-3.5" />} onClick={() => open({ kind: 'invoice', saleId: s.id })}>Facturar</Button>)}
          {!isP && s.status !== 'Anulada' && <Button size="sm" variant="ghost" icon={<Truck className="size-3.5" />} onClick={() => open({ kind: 'doc', doc: 'remito', id: s.id })}>Remito</Button>}
          {!isP && s.status !== 'Anulada' && <Button size="sm" variant="ghost" onClick={voidSale}>Anular venta</Button>}
        </div>
      </div>
      <PaymentsList items={movs} idx={idx} />
    </Drawer>
  )
}

export function PurchaseDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { db } = useStore()
  const p = db.purchases.find((x) => x.id === id)
  return p ? <OperationDetail op={p} kind="purchase" onClose={onClose} /> : null
}
export function SaleDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { db } = useStore()
  const s = db.sales.find((x) => x.id === id)
  return s ? <OperationDetail op={s} kind="sale" onClose={onClose} /> : null
}
