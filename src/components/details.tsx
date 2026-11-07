import { useMemo, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, FileText, HandCoins, Mail, MapPin, Pencil, Phone, Plus, Trash2 } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import {
  Badge, Button, Card, DataTable, DetailRow, Drawer, EmptyState, Metric, Progress, Tabs, useConfirm, useToast, type Column,
} from '@/components/ui'
import {
  payStatus, productLabel, purchaseBalance, purchaseGoods, purchaseTotal, saleBalance, saleTotal, type Index,
} from '@/data/selectors'
import type { DB, Movement, Purchase, Sale } from '@/data/types'
import { date, kg, money, money2 } from '@/lib/format'
import { MovementTypeBadge, PayBadge, SaleStatusBadge } from './StatusBadges'
import { cn } from '@/lib/utils'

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
          <span className={cn('size-7 rounded-md grid place-items-center', m.type === 'ingreso' ? 'bg-positive-soft text-positive' : 'bg-warning-soft text-warning')}>
            {m.type === 'ingreso' ? <ArrowDownLeft className="size-3.5" /> : <ArrowUpRight className="size-3.5" />}
          </span>
          <div className="flex-1 min-w-0">
            <div className="text-[13px] text-ink truncate">{m.description}</div>
            <div className="text-[12px] text-muted">{date(m.date)} · {m.method} · {idx.byId.account.get(m.accountId)?.name}</div>
          </div>
          <div className="text-[13.5px] font-medium tabular text-ink">{money(m.amount)}</div>
        </button>
      ))}
    </div>
  )
}

export function MovementDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { db, idx, remove } = useStore()
  const { open } = useUI()
  const confirm = useConfirm()
  const toast = useToast()
  const m = db.movements.find((x) => x.id === id)
  if (!m) return null
  const link = m.link
  const linkTarget = link?.kind === 'purchase' ? db.purchases.find((p) => p.id === link.id) : link?.kind === 'sale' ? db.sales.find((s) => s.id === link.id) : undefined
  const lot = m.lotId ? idx.byId.lot.get(m.lotId) : undefined
  const party = m.partyId ? idx.byId.client.get(m.partyId) ?? idx.byId.supplier.get(m.partyId) : undefined
  const del = async () => {
    if (await confirm({ title: 'Eliminar movimiento', description: <>Se eliminará <b>{m.number}</b> por <b>{money(m.amount)}</b>.{link && ' El saldo de la operación vinculada volverá a quedar pendiente.'} Esta acción no se puede deshacer.</>, danger: true, confirmLabel: 'Eliminar' })) {
      remove('movements', m.id)
      toast({ tone: 'success', title: 'Movimiento eliminado' })
      onClose()
    }
  }
  return (
    <Drawer
      open
      onClose={onClose}
      width="max-w-lg"
      title={<span className="flex items-center gap-2">{m.number} <MovementTypeBadge type={m.type} /></span>}
      subtitle={m.description}
      actions={
        <>
          <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => open({ kind: 'movement', id: m.id })}>Editar</Button>
          <Button size="icon-sm" variant="ghost" aria-label="Eliminar" onClick={del}><Trash2 className="size-4 text-negative" /></Button>
        </>
      }
    >
      <Card padded className="mb-4">
        <div className="text-[12.5px] text-muted">Importe</div>
        <div className={cn('text-[28px] font-semibold tabular tracking-tight', m.type === 'ingreso' ? 'text-positive' : 'text-ink')}>
          {m.type === 'ingreso' ? '+' : '−'} {money(m.amount)}
        </div>
      </Card>
      <Card className="px-5 py-1">
        <dl>
          <DetailRow label="Fecha">{date(m.date)}</DetailRow>
          <DetailRow label="Categoría">{idx.byId.category.get(m.categoryId)?.name}</DetailRow>
          <DetailRow label="Actividad">{m.activity}</DetailRow>
          <DetailRow label="Cuenta">{idx.byId.account.get(m.accountId)?.name}</DetailRow>
          <DetailRow label="Medio de pago">{m.method}</DetailRow>
          {party && <DetailRow label={m.type === 'ingreso' ? 'Cliente' : 'Proveedor'}>{party.name}</DetailRow>}
          {lot && <DetailRow label="Lote">{idx.byId.field.get(lot.fieldId)?.name} · {lot.name}</DetailRow>}
          <DetailRow label="Comprobante">
            {m.receipt ? <span className="inline-flex items-center gap-1.5"><FileText className="size-3.5 text-muted" />{m.receipt}</span> : <Badge tone="warning">Sin comprobante</Badge>}
          </DetailRow>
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
    </Drawer>
  )
}

function OperationDetail({ op, kind, onClose }: { op: Purchase | Sale; kind: 'purchase' | 'sale'; onClose: () => void }) {
  const { db, idx, today, remove, transact } = useStore()
  const { open } = useUI()
  const confirm = useConfirm()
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

  const del = async () => {
    const ok = await confirm({
      title: `Eliminar ${isP ? 'compra' : 'venta'} ${op.number}`,
      description: <>Se eliminará la operación, {movs.length > 0 ? <>sus <b>{movs.length} movimientos</b> de {isP ? 'pago' : 'cobro'} vinculados</> : 'sin movimientos vinculados'} y se {isP ? 'descontarán' : 'devolverán'} <b>{kg(op.kg)}</b> {isP ? 'del' : 'al'} stock.</>,
      danger: true,
      confirmLabel: 'Eliminar',
    })
    if (ok) {
      remove(isP ? 'purchases' : 'sales', op.id)
      toast({ tone: 'success', title: `${isP ? 'Compra' : 'Venta'} ${op.number} eliminada`, description: 'Stock y saldos recalculados.' })
      onClose()
    }
  }
  const voidSale = async () => {
    if (await confirm({ title: `Anular venta ${s.number}`, description: 'La mercadería vuelve al stock y el saldo del cliente se cancela. Los cobros registrados se mantienen.', confirmLabel: 'Anular venta', danger: true })) {
      transact((d) => { d.sales.find((x) => x.id === s.id)!.status = 'Anulada' })
      toast({ tone: 'success', title: `Venta ${s.number} anulada` })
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
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
        <Metric label="Total" value={money(total)} />
        <Metric label={isP ? 'Pagado' : 'Cobrado'} value={money(settled)} tone="positive" />
        <Metric label="Saldo" value={money(balance)} tone={balance > 0 ? 'warning' : undefined} sub={<PayBadge status={status} />} />
      </div>
      <Card padded className="mb-4">
        <div className="flex items-center justify-between text-[12.5px] text-muted mb-2">
          <span>{isP ? 'Pagado' : 'Cobrado'} {total ? Math.round((settled / total) * 100) : 0}%</span>
          <span>Vence {date(op.dueDate)}</span>
        </div>
        <Progress value={total ? (settled / total) * 100 : 0} tone={status === 'Vencido' ? 'negative' : 'brand'} />
        {balance > 0 && (!('status' in op) || s.status !== 'Anulada') && (
          <Button className="mt-4 w-full justify-center" variant="primary" icon={<HandCoins className="size-4" />} onClick={() => open({ kind: 'payment', mode: isP ? 'pago' : 'cobro', linkId: op.id })}>
            {isP ? 'Registrar pago' : 'Registrar cobro'} · {money(balance)}
          </Button>
        )}
      </Card>
      <Card className="px-5 py-1 mb-4">
        <dl>
          <DetailRow label={isP ? 'Proveedor' : 'Cliente'}>
            <button className="text-brand-700 hover:underline cursor-pointer" onClick={() => open({ kind: isP ? 'view-supplier' : 'view-client', id: party!.id })}>{party?.name}</button>
          </DetailRow>
          <DetailRow label="Producto">{productLabel(product)}</DetailRow>
          <DetailRow label={isP ? 'Destino' : 'Origen'}>{idx.byId.location.get(op.locationId)?.name}</DetailRow>
          <DetailRow label="Cantidad">{kg(op.kg)}</DetailRow>
          <DetailRow label="Precio por kg">{money2(op.pricePerKg)}</DetailRow>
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
      <div className="flex items-center justify-between mb-2">
        <h4 className="text-[13px] font-semibold text-ink">Movimientos vinculados</h4>
        {!isP && s.status !== 'Anulada' && <Button size="sm" variant="ghost" onClick={voidSale}>Anular venta</Button>}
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

export function PartyDetail({ id, kind, onClose }: { id: string; kind: 'client' | 'supplier'; onClose: () => void }) {
  const { db, idx, today, remove } = useStore()
  const { open } = useUI()
  const confirm = useConfirm()
  const toast = useToast()
  const [tab, setTab] = useState<'ops' | 'movs'>('ops')
  const isC = kind === 'client'
  const party = (isC ? db.clients : db.suppliers).find((x) => x.id === id)

  const ops = useMemo(() => {
    if (!party) return []
    if (isC) return db.sales.filter((s) => s.clientId === party.id).map((s) => ({ id: s.id, number: s.number, date: s.date, product: productLabel(idx.byId.product.get(s.productId)), kg: s.kg, total: saleTotal(s), balance: saleBalance(s, idx), status: payStatus(saleTotal(s), idx.collected.get(s.id) ?? 0, s.dueDate, today), anulada: s.status === 'Anulada' }))
    return db.purchases.filter((p) => p.supplierId === party.id).map((p) => ({ id: p.id, number: p.number, date: p.date, product: productLabel(idx.byId.product.get(p.productId)), kg: p.kg, total: purchaseTotal(p), balance: purchaseBalance(p, idx), status: payStatus(purchaseTotal(p), idx.paid.get(p.id) ?? 0, p.dueDate, today), anulada: false }))
  }, [db, idx, party, isC, today])
  const movs = useMemo(() => (party ? db.movements.filter((m) => m.partyId === party.id).sort((a, b) => b.date.localeCompare(a.date)) : []), [db.movements, party])
  if (!party) return null

  const valid = ops.filter((o) => !o.anulada)
  const totalOps = valid.reduce((s, o) => s + o.total, 0)
  const balance = valid.reduce((s, o) => s + o.balance, 0)
  const overdue = valid.filter((o) => o.status === 'Vencido').reduce((s, o) => s + o.balance, 0)
  const kgs = valid.reduce((s, o) => s + o.kg, 0)

  const cols: Column<(typeof ops)[number]>[] = [
    { key: 'number', header: 'N°', cell: (r) => <span className="font-medium text-ink">{r.number}</span>, sort: (r) => r.number },
    { key: 'date', header: 'Fecha', cell: (r) => date(r.date), sort: (r) => r.date },
    { key: 'product', header: 'Producto', cell: (r) => <span>{r.product}<span className="text-muted"> · {kg(r.kg)}</span></span>, hideBelow: 'sm' },
    { key: 'total', header: 'Total', align: 'right', cell: (r) => money(r.total), sort: (r) => r.total },
    { key: 'balance', header: 'Saldo', align: 'right', cell: (r) => (r.balance > 0 ? <span className="text-ink font-medium">{money(r.balance)}</span> : <span className="text-faint">—</span>), sort: (r) => r.balance },
    { key: 'status', header: 'Estado', cell: (r) => (r.anulada ? <Badge>Anulada</Badge> : <PayBadge status={r.status} />) },
  ]

  const del = async () => {
    if (ops.length) {
      toast({ tone: 'error', title: 'No se puede eliminar', description: `Tiene ${ops.length} operaciones registradas. Eliminá primero las operaciones.` })
      return
    }
    if (await confirm({ title: `Eliminar ${isC ? 'cliente' : 'proveedor'}`, description: <>Se eliminará <b>{party.name}</b>.</>, danger: true, confirmLabel: 'Eliminar' })) {
      remove(isC ? 'clients' : 'suppliers', party.id)
      toast({ tone: 'success', title: `${isC ? 'Cliente' : 'Proveedor'} eliminado` })
      onClose()
    }
  }

  return (
    <Drawer
      open
      onClose={onClose}
      width="max-w-3xl"
      title={party.name}
      subtitle={<span className="flex items-center gap-2 flex-wrap"><Badge tone="brand">{party.type}</Badge><span>CUIT {party.cuit || '—'}</span></span>}
      actions={
        <>
          <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => open({ kind, id: party.id })}>Editar</Button>
          <Button size="icon-sm" variant="ghost" aria-label="Eliminar" onClick={del}><Trash2 className="size-4 text-negative" /></Button>
        </>
      }
    >
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Metric label={isC ? 'Total vendido' : 'Total comprado'} value={money(totalOps)} sub={`${valid.length} operaciones`} />
        <Metric label="Kilogramos" value={kg(kgs)} />
        <Metric label={isC ? 'Saldo a cobrar' : 'Saldo a pagar'} value={money(balance)} tone={balance > 0 ? 'warning' : undefined} />
        <Metric label="Vencido" value={money(overdue)} tone={overdue > 0 ? 'negative' : undefined} />
      </div>
      <Card className="px-5 py-3 mb-4 flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-ink-2">
        <span className="inline-flex items-center gap-1.5"><MapPin className="size-3.5 text-faint" />{party.city || '—'}</span>
        <span className="inline-flex items-center gap-1.5"><Phone className="size-3.5 text-faint" />{party.phone || '—'}</span>
        <span className="inline-flex items-center gap-1.5"><Mail className="size-3.5 text-faint" />{party.email || '—'}</span>
        {party.notes && <span className="w-full text-muted">{party.notes}</span>}
      </Card>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <Tabs value={tab} onChange={setTab} items={[{ value: 'ops', label: isC ? 'Ventas' : 'Compras', count: ops.length }, { value: 'movs', label: isC ? 'Cobros y movimientos' : 'Pagos y movimientos', count: movs.length }]} />
        <div className="flex gap-2">
          {balance > 0 && <Button size="sm" icon={<HandCoins className="size-3.5" />} onClick={() => open({ kind: 'payment', mode: isC ? 'cobro' : 'pago', partyId: party.id })}>{isC ? 'Registrar cobro' : 'Registrar pago'}</Button>}
          <Button size="sm" variant="primary" icon={<Plus className="size-3.5" />} onClick={() => open(isC ? { kind: 'sale', clientId: party.id } : { kind: 'purchase', supplierId: party.id })}>{isC ? 'Nueva venta' : 'Nueva compra'}</Button>
        </div>
      </div>
      {tab === 'ops' ? (
        <Card>
          <DataTable dense rows={ops} columns={cols} pageSize={8} defaultSort={{ key: 'date', dir: 'desc' }} onRowClick={(r) => open({ kind: isC ? 'view-sale' : 'view-purchase', id: r.id })}
            empty={<EmptyState title={isC ? 'Sin ventas registradas' : 'Sin compras registradas'} description="Las operaciones con este registro aparecerán acá." />} />
        </Card>
      ) : (
        <PaymentsList items={movs} idx={idx} />
      )}
    </Drawer>
  )
}
