import { useMemo, useState } from 'react'
import { ExportButtons } from '@/components/ExportButtons'
import { ledgerDoc } from '@/lib/exports'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { herdTotalARS } from '@/lib/herd'
import { freightARS } from '@/lib/logistics'
import { extraLabel, partyExtraDues } from '@/lib/dues'
import {
  AlertCircle, FileText, ArrowDownLeft, ArrowLeft, ArrowUpRight, CheckCircle2, Clock, HandCoins, Mail, MapPin, MoreHorizontal, Pencil, Phone, Plus, Receipt,
  ShoppingCart, Trash2, UserX, Wallet,
} from 'lucide-react'
import { useStore } from '@/data/store'
import { useUndoableRemove } from '@/lib/useUndo'
import { useUI } from '@/components/layout/ui-state'
import { arsOf, latestRate, monthlyBy, mvARS, payStatus, pendingConsignment, productLabel, purchaseBalance, purchaseTotal, saleBalance, saleTotal, type PayStatus } from '@/data/selectors'
import { onAccountOf, partyLedger, partyUsage } from '@/lib/commercial'
import { ApplyOnAccountForm } from '@/components/forms/commercial'
import { Avatar, Badge, Button, ButtonLink, buttonClass, Card, EmptyState, MenuItem, Popover, StackBar, StatStrip, Tabs, Timeline, useConfirm, useToast, type TimelineItem } from '@/components/ui'
import { BarsChart, Legend, SERIES } from '@/components/charts'
import { OperationRow } from '@/components/operations'
import { MediaGallery } from '@/components/media'
import { date, dayLabel, diffDays, kg, money, monthLabel, moneyShort, parseDate, tons, plural } from '@/lib/format'
import { formatMoney } from '@/lib/currency'
import { cn } from '@/lib/utils'

interface Op { id: string; number: string; date: string; dueDate: string; productId: string; product: string; kg: number; price: number; total: number; settled: number; balance: number; status: PayStatus; voided: boolean; pendingDelivery: boolean; consignment?: boolean; tag?: string }

function ProfilePage({ kind }: { kind: 'client' | 'supplier' }) {
  const { id = '' } = useParams()
  const { db, idx, today } = useStore()
  const { open } = useUI()
  const navigate = useNavigate()
  const confirm = useConfirm()
  const undoRemove = useUndoableRemove()
  const toast = useToast()
  const [tab, setTab] = useState<'ops' | 'cc' | 'movs'>('ops')
  const [applying, setApplying] = useState<string | null>(null)
  const [ccAll, setCcAll] = useState(false)
  const [menu, setMenu] = useState(false)
  const [limit, setLimit] = useState(12)
  const isC = kind === 'client'
  const party = (isC ? db.clients : db.suppliers).find((x) => x.id === id)
  const listPath = isC ? '/clientes' : '/proveedores'

  const ops = useMemo<Op[]>(() => {
    if (!party) return []
    if (isC) return db.sales.filter((s) => s.clientId === party.id).map((s) => ({ id: s.id, number: s.number, date: s.date, dueDate: s.dueDate, productId: s.productId, product: productLabel(idx.byId.product.get(s.productId)), kg: s.kg, price: s.pricePerKg, total: saleTotal(s), settled: idx.collected.get(s.id) ?? 0, balance: saleBalance(s, idx),
      // Una consignación sin liquidar no vence: su importe es estimado.
      status: pendingConsignment(s) ? 'Pendiente' : payStatus(saleTotal(s), idx.collected.get(s.id) ?? 0, s.dueDate, today), voided: s.status === 'Anulada', pendingDelivery: s.status === 'Pendiente de entrega', consignment: pendingConsignment(s), tag: s.saleType && s.saleType !== 'Cuenta corriente' ? s.saleType : undefined }))
    return db.purchases.filter((p) => p.supplierId === party.id).map((p) => ({ id: p.id, number: p.number, date: p.date, dueDate: p.dueDate, productId: p.productId, product: productLabel(idx.byId.product.get(p.productId)), kg: p.kg, price: p.pricePerKg, total: purchaseTotal(p), settled: idx.paid.get(p.id) ?? 0, balance: purchaseBalance(p, idx), status: payStatus(purchaseTotal(p), idx.paid.get(p.id) ?? 0, p.dueDate, today), voided: false, pendingDelivery: false, tag: p.condition }))
  }, [db, idx, party, isC, today])
  const movs = useMemo(() => (party ? db.movements.filter((m) => m.partyId === party.id).sort((a, b) => b.date.localeCompare(a.date)) : []), [db.movements, party])
  const ledger = useMemo(() => (party ? partyLedger(db, party.id, kind) : { lines: [], balance: 0, onAccount: 0 }), [db, party, kind])
  const onAcc = useMemo(() => (party ? onAccountOf(db, party.id).filter((m) => (isC ? m.type === 'ingreso' : m.type === 'egreso')) : []), [db, party, isC])

  if (!party) {
    return (
      <div className="py-24">
        <EmptyState art="search" icon={<UserX />} title={isC ? 'Cliente no encontrado' : 'Proveedor no encontrado'} description="Puede haber sido eliminado." action={<ButtonLink to={listPath} variant="primary">Volver al listado</ButtonLink>} />
      </div>
    )
  }

  const valid = ops.filter((o) => !o.voided).sort((a, b) => b.date.localeCompare(a.date))
  const total = valid.reduce((s, o) => s + o.total, 0)
  // Hacienda y fletes con saldo con esta persona: se suman al saldo y se cobran o pagan en su pantalla.
  const extras = partyExtraDues(db, idx, today, isC).filter((d) => d.partyId === party.id)
  const herdBal = extras.reduce((s, d) => s + d.balance, 0)
  const herdOps = db.herdMoves.filter((h) => h.partyId === party.id && h.kind === (isC ? 'Venta' : 'Compra'))
  const herdSum = herdOps.reduce((s, h) => s + herdTotalARS(h), 0)
  // Fletes a nuestro cargo con este transportista: cuentan como lo que se le compró.
  const freightOps = isC ? [] : db.loads.filter((l) => l.carrierId === party.id && l.status !== 'Anulada' && l.status !== 'Programada' && l.freight.payer === 'Nosotros' && !l.freight.inSale)
  const freightSum = freightOps.reduce((s, l) => s + freightARS(l), 0)
  // Insumos que nos vendió y labores que nos hizo como contratista.
  const rate = latestRate(db, today)
  const ctrTasks = isC ? [] : db.fieldTasks.filter((t) => t.contractorId === party.id && t.mode === 'contratista')
  const supplyOps = isC ? [] : [
    ...db.inputMoves.filter((m) => m.supplierId === party.id && m.qty > 0 && m.unitCost).map((m) => ({ date: m.date, v: arsOf(m.qty * m.unitCost!, m.currency, m.fxRate || rate) })),
    ...ctrTasks.map((t) => ({ date: t.date, v: arsOf(t.hectares * t.costPerHa, t.currency, t.fxRate || rate) })),
  ]
  const supplySum = supplyOps.reduce((s, o) => s + o.v, 0)
  // Un contratista sin compras de mercadería: lo habitual es cargarle una labor, no una compra.
  const laborFirst = !isC && !valid.length && (ctrTasks.length > 0 || /contrat/i.test(party.type))
  const opBalance = valid.reduce((s, o) => s + o.balance, 0)
  const balance = opBalance + herdBal
  const overdue = valid.filter((o) => o.status === 'Vencido').reduce((s, o) => s + o.balance, 0) + extras.filter((d) => d.overdue).reduce((s, d) => s + d.balance, 0)
  // Kilos comprados o vendidos (con la hacienda); a un transportista sin compras, los kilos que llevó.
  const onlyFreight = !valid.length && !herdOps.length && freightOps.length > 0
  const kgOps = onlyFreight ? freightOps.length : valid.length + herdOps.filter((h) => h.kg).length
  const kgs = onlyFreight ? freightOps.reduce((s, l) => s + l.kg, 0) : valid.reduce((s, o) => s + o.kg, 0) + herdOps.reduce((s, h) => s + (h.kg ?? 0), 0)
  const last = valid[0]?.date
  const otherSpend = !isC ? movs.filter((m) => !m.link && m.type === 'egreso').reduce((s, m) => s + mvARS(m), 0) : 0
  const situation = overdue > 0
    ? { tone: 'negative' as const, icon: <AlertCircle className="size-4" />, text: `Tiene ${money(overdue)} vencido${isC ? ' de cobro' : ' a pagar'}` }
    : balance > 0
      ? { tone: 'warning' as const, icon: <Clock className="size-4" />, text: `Saldo ${isC ? 'a cobrar' : 'a pagar'} de ${money(balance)}, sin vencimientos` }
      : { tone: 'positive' as const, icon: <CheckCircle2 className="size-4" />, text: 'Cuenta al día' }

  const monthsOps = monthlyBy([...valid.map((o) => ({ date: o.date, v: o.total })), ...herdOps.map((h) => ({ date: h.date, v: herdTotalARS(h) })), ...freightOps.map((l) => ({ date: l.date, v: freightARS(l) })), ...supplyOps], 12, today, (o) => o.v)
  const monthsPay = monthlyBy(movs.filter((m) => (isC ? m.type === 'ingreso' : m.type === 'egreso')), 12, today, (m) => mvARS(m))
  const t = parseDate(today)
  const chart = monthsOps.map((v, i) => {
    const d = new Date(t.getFullYear(), t.getMonth() - 11 + i, 1)
    return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, ops: v, pay: monthsPay[i] }
  })
  const byProduct = new Map<string, number>()
  for (const o of valid) byProduct.set(o.product, (byProduct.get(o.product) ?? 0) + o.kg)
  const aging = [0, 0, 0, 0]
  for (const o of valid) {
    if (o.balance <= 0) continue
    const d = o.consignment ? 0 : diffDays(today, o.dueDate)
    aging[d <= 0 ? 0 : d <= 30 ? 1 : d <= 60 ? 2 : 3] += o.balance
  }
  for (const x of extras) {
    const d = diffDays(today, x.dueDate)
    aging[d <= 0 ? 0 : d <= 30 ? 1 : d <= 60 ? 2 : 3] += x.balance
  }

  const timeline: TimelineItem[] = movs.slice(0, 40).map((m) => ({
    id: m.id, date: m.date, icon: m.type === 'ingreso' ? <ArrowDownLeft /> : <ArrowUpRight />, tone: m.type === 'ingreso' ? 'positive' : 'warning',
    title: m.description, sub: `${idx.byId.account.get(m.accountId)?.name} · ${m.method}${m.receipt ? ` · ${m.receipt}` : ''}`,
    amount: <span className={m.type === 'ingreso' ? 'text-positive' : 'text-ink'}>{m.type === 'ingreso' ? '+' : '−'} {formatMoney(m.amount, m.currency)}</span>,
    onClick: () => open({ kind: 'view-movement', id: m.id }),
  }))

  const del = async () => {
    const uses = partyUsage(db, party.id)
    if (uses.length) {
      toast({ tone: 'error', title: 'No se puede eliminar', description: `Tiene ${uses.length > 1 ? `${uses.slice(0, -1).join(', ')} y ${uses.at(-1)}` : uses[0]} registrados.` })
      return
    }
    if (await confirm({ title: `Eliminar ${isC ? 'cliente' : 'proveedor'}`, description: <>Se eliminará <b>{party.name}</b>.</>, danger: true, confirmLabel: 'Eliminar' })) {
      undoRemove(isC ? 'clients' : 'suppliers', party.id, `${isC ? 'Cliente' : 'Proveedor'} eliminado`)
      navigate(listPath)
    }
  }

  return (
    <div>
      <Link to={listPath} className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-ink mb-4"><ArrowLeft className="size-4" /> {isC ? 'Clientes' : 'Proveedores'}</Link>

      {/* Cabecera del perfil */}
      <div className="flex flex-col 2xl:flex-row 2xl:items-center gap-5 mb-6 animate-slide-up">
        <div className="flex items-start gap-4 sm:gap-5 flex-1 min-w-0">
        <Avatar name={party.name} className="size-14 sm:size-16 text-[18px] sm:text-[20px]" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-[26px] sm:text-[30px] font-semibold tracking-[-0.035em] text-ink leading-tight">{party.name}</h1>
            <Badge tone="brand">{party.type}</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1.5 text-[13px] text-muted">
            <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" />{party.city || 'Sin localidad'}</span>
            <span>CUIT {party.cuit || '—'}</span>
            {last && <span>Última operación {date(last)}</span>}
          </div>
          <div className={cn('inline-flex items-center gap-1.5 mt-3 rounded-full px-3 py-1 text-[12.5px] font-medium', situation.tone === 'negative' ? 'bg-negative-soft text-negative' : situation.tone === 'warning' ? 'bg-warning-soft text-warning' : 'bg-positive-soft text-positive')}>
            {situation.icon}{situation.text}
          </div>
        </div>
        </div>
        {/* Celular: la acción principal arriba a todo el ancho y el resto en dos columnas parejas. */}
        <div className="grid grid-cols-2 gap-2 max-sm:[&_a]:w-full max-sm:[&_button]:w-full max-sm:[&_a]:justify-center max-sm:[&_button]:justify-center sm:flex sm:flex-wrap sm:items-center">
          {party.phone && <a href={`tel:${party.phone.replace(/[^\d+]/g, '')}`} className={buttonClass()}><Phone className="size-4" />Llamar</a>}
          {party.email && <a href={`mailto:${party.email}`} className={buttonClass()}><Mail className="size-4" />Email</a>}
          {opBalance > 0 && <Button icon={isC ? <HandCoins className="size-4" /> : <Wallet className="size-4" />} onClick={() => open({ kind: 'payment', mode: isC ? 'cobro' : 'pago', partyId: party.id })}><span className="sm:hidden">{isC ? 'Cobrar' : 'Pagar'}</span><span className="max-sm:hidden">{isC ? 'Registrar cobro' : 'Registrar pago'}</span></Button>}
          <Button variant="primary" className="max-sm:order-first max-sm:col-span-2" icon={<Plus className="size-4" />} onClick={() => open(isC ? { kind: 'sale', clientId: party.id } : laborFirst ? { kind: 'task', contractorId: party.id } : { kind: 'purchase', supplierId: party.id })}>{isC ? 'Nueva venta' : laborFirst ? 'Registrar labor' : 'Nueva compra'}</Button>
          <Button icon={<FileText className="size-4" />} onClick={() => open({ kind: 'doc', doc: isC ? 'estado-cliente' : 'estado-proveedor', id: party.id })}><span className="sm:hidden">Resumen</span><span className="max-sm:hidden">Estado de cuenta</span></Button>
          <ExportButtons size="md" only="excel" build={() => ledgerDoc(db, party.id, isC ? 'client' : 'supplier', today)} />
          <Popover open={menu} onClose={() => setMenu(false)} anchor={<Button size="icon" aria-label="Más acciones" onClick={() => setMenu(!menu)}><MoreHorizontal className="size-4" /></Button>}>
            <MenuItem icon={<Wallet />} onClick={() => { setMenu(false); open({ kind: 'payment', mode: isC ? 'cobro' : 'pago', partyId: party.id, onAccount: true }) }}>{isC ? 'Cobro a cuenta' : 'Anticipo a cuenta'}</MenuItem>
            {laborFirst && <MenuItem icon={<ShoppingCart />} onClick={() => { setMenu(false); open({ kind: 'purchase', supplierId: party.id }) }}>Nueva compra</MenuItem>}
            <MenuItem icon={<Pencil />} onClick={() => { setMenu(false); open({ kind, id: party.id }) }}>Editar datos</MenuItem>
            <MenuItem danger icon={<Trash2 />} onClick={() => { setMenu(false); del() }}>Eliminar</MenuItem>
          </Popover>
        </div>
      </div>

      <Card padded className="mb-5">
        <StatStrip items={[
          { label: isC ? 'Total vendido' : 'Total comprado', value: money(total + herdSum + freightSum + supplySum), sub: `${plural(valid.length + herdOps.length + freightOps.length + supplyOps.length, 'operación', 'operaciones')}${herdSum && total ? ` · ${moneyShort(herdSum)} de hacienda` : herdSum ? ' de hacienda' : ''}${freightSum && (total || herdSum) ? ` · ${moneyShort(freightSum)} de fletes` : freightSum ? ' de flete' : ''}${supplySum && (total || herdSum || freightSum) ? ` · ${moneyShort(supplySum)} en insumos y labores` : supplySum ? ' en insumos y labores' : ''}${otherSpend ? ` · + ${moneyShort(otherSpend)} en otros gastos` : ''}` },
          // A un contratista sin compras de mercadería, lo que importa son las hectáreas que trabajó.
          !kgOps && ctrTasks.length
            ? { label: 'Hectáreas trabajadas', value: `${ctrTasks.reduce((s, t) => s + t.hectares, 0).toLocaleString('es-AR')} ha`, sub: plural(ctrTasks.length, 'labor', 'labores') }
            : { label: onlyFreight ? 'Kilos transportados' : 'Kilos', value: tons(kgs), sub: kgOps ? `${kg(kgs / kgOps)} por ${onlyFreight ? 'carga' : 'operación'}` : '—' },
          { label: isC ? 'Saldo a cobrar' : 'Saldo a pagar', value: money(balance), tone: balance > 0 ? 'warning' : undefined, sub: herdBal > 0 ? `${opBalance > 0.5 ? `incluye ${moneyShort(herdBal)} ${extraLabel(extras)}` : extraLabel(extras)}${ledger.onAccount > 0 ? ` · menos ${moneyShort(ledger.onAccount)} a cuenta` : ''}` : ledger.onAccount > 0 ? `menos ${moneyShort(ledger.onAccount)} a cuenta` : balance ? `${plural(valid.filter((o) => o.balance > 0).length, 'operación', 'operaciones')} abiertas` : 'Sin saldo' },
          { label: 'Vencido', value: money(overdue), tone: overdue > 0 ? 'negative' : undefined, sub: overdue ? 'Requiere seguimiento' : 'Nada vencido' },
        ]} />
        {extras.length > 0 && (
          <div className="mt-4 flex flex-col gap-2">
            {extras.map((d) => (
              <div key={d.id} className="flex flex-col sm:flex-row sm:items-center gap-x-3 gap-y-2 rounded-xl bg-subtle px-3.5 py-2.5 text-[12.5px] text-muted">
                <span className="min-w-0 flex-1">{d.what} {d.number} · <b className="font-medium text-ink tabular">{money(d.balance)}</b> · vence {date(d.dueDate)}{d.overdue ? ' (vencido)' : ''}</span>
                {d.to && <ButtonLink to={d.to} size="sm">{isC ? 'Cobrar' : 'Pagar'}</ButtonLink>}
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 flex flex-col gap-5 min-w-0">
          <Card>
            <div className="px-5 pt-5 flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-semibold text-ink">Actividad de los últimos 12 meses</h2>
                <p className="text-[12.5px] text-muted mt-0.5">{isC ? 'Ventas facturadas y cobros recibidos' : 'Compras y pagos realizados'}</p>
              </div>
              <Legend items={[{ label: isC ? 'Ventas' : 'Compras', color: isC ? SERIES[0] : SERIES[1] }, { label: isC ? 'Cobros' : 'Pagos', color: SERIES[4] }]} />
            </div>
            <div className="px-2 pb-3 pt-2">
              <BarsChart data={chart} xKey="key" xFormat={(v) => monthLabel(v)} series={[{ key: 'ops', label: isC ? 'Ventas' : 'Compras', color: isC ? SERIES[0] : SERIES[1] }, { key: 'pay', label: isC ? 'Cobros' : 'Pagos', color: SERIES[4] }]} height={220} />
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2 border-b border-line/70">
              <Tabs value={tab} onChange={setTab} items={[{ value: 'ops', label: isC ? 'Ventas' : 'Compras', count: ops.length }, { value: 'cc', label: 'Cuenta corriente' }, { value: 'movs', label: isC ? 'Cobros y movimientos' : 'Pagos y movimientos', count: movs.length }]} />
            </div>
            {tab === 'ops' ? (
              ops.length ? (
                <div className="divide-y divide-line/70">
                  {[...ops].sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit).map((o) => (
                    <OperationRow key={o.id} number={o.number} date={o.date} party={o.product} product={`vence ${date(o.dueDate)}`} kgs={o.kg} price={o.price} total={o.total} settled={o.settled} balance={o.balance}
                      status={o.status} hideStatus={o.consignment} settledLabel={isC ? 'Cobrado' : 'Pagado'} icon={isC ? <Receipt /> : <ShoppingCart />} tone={isC ? 'brand' : 'info'} voided={o.voided}
                      extra={o.pendingDelivery || o.tag ? <>{o.pendingDelivery && <Badge tone="info">Sin entregar</Badge>}{o.consignment ? <Badge tone="warning">A liquidar</Badge> : o.tag && <Badge tone="neutral">{o.tag}</Badge>}</> : undefined}
                      onClick={() => open({ kind: isC ? 'view-sale' : 'view-purchase', id: o.id })} />
                  ))}
                  {ops.length > limit && <div className="flex justify-center py-3"><Button onClick={() => setLimit((n) => n + 20)}>Mostrar más ({ops.length - limit} restantes)</Button></div>}
                </div>
              ) : <div className="py-12"><EmptyState art="receipt" icon={isC ? <Receipt /> : <ShoppingCart />} title={isC ? 'Todavía no hay ventas' : 'Todavía no hay compras'} description={isC ? 'Registrá la primera venta a este cliente.' : supplyOps.length ? 'Sus labores e insumos, con los pagos, están en la cuenta corriente.' : 'Los pagos de insumos y servicios aparecen en la otra pestaña.'} action={<Button variant="primary" className="max-sm:order-first max-sm:col-span-2" icon={<Plus className="size-4" />} onClick={() => open(isC ? { kind: 'sale', clientId: party.id } : { kind: 'purchase', supplierId: party.id })}>{isC ? 'Nueva venta' : 'Nueva compra'}</Button>} /></div>
            ) : tab === 'cc' ? (
              <LedgerTable lines={ccAll ? ledger.lines : ledger.lines.slice(-30)} hidden={ccAll ? 0 : Math.max(0, ledger.lines.length - 30)} onAll={() => setCcAll(true)} isC={isC} balance={ledger.balance}
                onOpen={(l) => l.to ? navigate(l.to) : l.opId ? open({ kind: isC ? 'view-sale' : 'view-purchase', id: l.opId }) : l.movementId && open({ kind: 'view-movement', id: l.movementId })} />
            ) : movs.length ? (
              <div className="px-3 sm:px-5 py-4"><Timeline items={timeline} dayLabel={dayLabel(today)} /></div>
            ) : <div className="py-12"><EmptyState title="Sin movimientos registrados" /></div>}
          </Card>
        </div>

        <div className="flex flex-col gap-5">
          {onAcc.length > 0 && (
            <Card padded>
              <h2 className="text-[15px] font-semibold text-ink">{isC ? 'Cobrado a cuenta' : 'Anticipos a cuenta'}</h2>
              <p className="text-[12.5px] text-muted mb-3">{money(ledger.onAccount)} sin imputar a ninguna operación</p>
              <ul className="flex flex-col divide-y divide-line/70">
                {onAcc.map((m) => (
                  <li key={m.id} className="flex items-center gap-3 py-2 text-[13px]">
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-ink tabular">{formatMoney(m.amount, m.currency)}</div>
                      <div className="text-[12px] text-muted truncate">{date(m.date)} · {m.method}{m.receipt ? ` · ${m.receipt}` : ''}</div>
                    </div>
                    <Button size="sm" onClick={() => setApplying(m.id)}>Imputar</Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card padded>
            <h2 className="text-[15px] font-semibold text-ink mb-3">Datos de contacto</h2>
            <dl className="flex flex-col gap-2.5 text-[13px]">
              <div className="flex gap-2.5"><Phone className="size-4 text-faint mt-0.5" /><dd>{party.phone ? <a className="text-ink hover:underline" href={`tel:${party.phone.replace(/[^\d+]/g, '')}`}>{party.phone}</a> : <span className="text-muted">Sin teléfono</span>}</dd></div>
              <div className="flex gap-2.5"><Mail className="size-4 text-faint mt-0.5 shrink-0" /><dd className="min-w-0 break-all">{party.email ? <a className="text-ink hover:underline" href={`mailto:${party.email}`}>{party.email}</a> : <span className="text-muted">Sin email</span>}</dd></div>
              <div className="flex gap-2.5"><MapPin className="size-4 text-faint mt-0.5" /><dd>{party.city || <span className="text-muted">Sin localidad</span>}</dd></div>
            </dl>
            {party.notes && <p className="mt-4 rounded-xl bg-subtle border border-line px-3 py-2.5 text-[12.5px] text-ink-2">{party.notes}</p>}
            <Button size="sm" variant="ghost" className="mt-3 -ml-2" icon={<Pencil className="size-3.5" />} onClick={() => open({ kind, id: party.id })}>Editar datos</Button>
          </Card>

          <Card padded>
            <h2 className="text-[15px] font-semibold text-ink">Antigüedad del saldo</h2>
            <p className="text-[12.5px] text-muted mb-4">{balance ? money(balance) : 'Sin saldo pendiente'}</p>
            {balance > 0 ? (
              <StackBar format={money} columns={1} height={10} segments={[
                { label: 'A vencer', value: aging[0], color: SERIES[0] },
                { label: '1 a 30 días vencido', value: aging[1], color: SERIES[4] },
                { label: '31 a 60 días vencido', value: aging[2], color: SERIES[2] },
                { label: 'Más de 60 días', value: aging[3], color: 'var(--color-negative)' },
              ].filter((x) => x.value > 0)} />
            ) : <div className="flex items-center gap-2 text-[13px] text-positive"><CheckCircle2 className="size-4" /> Cuenta al día</div>}
          </Card>

          {byProduct.size > 0 && (
            <Card padded>
              <h2 className="text-[15px] font-semibold text-ink">Productos</h2>
              <p className="text-[12.5px] text-muted mb-4">Kilos {isC ? 'vendidos' : 'comprados'} por producto</p>
              <StackBar format={kg} columns={1} height={10} segments={[...byProduct.entries()].sort((a, b) => b[1] - a[1]).map(([label, value], i) => ({ label, value, color: SERIES[i % SERIES.length] }))} />
            </Card>
          )}
        </div>
      </div>
      {applying && <ApplyOnAccountForm movementId={applying} onClose={() => setApplying(null)} />}
      <Card padded className="mt-5">
        <MediaGallery kind={isC ? 'client' : 'supplier'} refId={party.id} title="Documentos y adjuntos" hint="Contratos, constancias de CUIT, condiciones comerciales, fotos." accept="image/*,application/pdf" emptyText="Todavía no hay documentos adjuntos." />
      </Card>
    </div>
  )
}

type LedgerLine = ReturnType<typeof partyLedger>['lines'][number]
/** Cuenta corriente: debe, haber y saldo, en pesos. En el celular, cada renglón en dos líneas. */
function LedgerTable({ lines, hidden, onAll, isC, balance, onOpen }: { lines: LedgerLine[]; hidden: number; onAll: () => void; isC: boolean; balance: number; onOpen: (l: LedgerLine) => void }) {
  if (!lines.length) return <div className="py-12"><EmptyState title="Sin movimientos en la cuenta corriente" /></div>
  return (
    <div>
      {hidden > 0 && <div className="flex justify-center py-2 border-b border-line/70"><Button size="sm" variant="ghost" onClick={onAll}>Ver {hidden} renglones anteriores</Button></div>}
      <div className="hidden sm:grid grid-cols-[88px_1fr_110px_110px_120px] gap-x-3 px-5 py-2 text-[11.5px] font-medium text-muted border-b border-line/70">
        <span>Fecha</span><span>Concepto</span><span className="text-right">{isC ? 'Debe' : 'Debe (pagos)'}</span><span className="text-right">{isC ? 'Haber (cobros)' : 'Haber'}</span><span className="text-right">Saldo</span>
      </div>
      <ul className="divide-y divide-line/70">
        {lines.map((l, i) => (
          <li key={i}>
            <button type="button" onClick={() => onOpen(l)} className="w-full text-left px-4 sm:px-5 py-2.5 text-[13px] hover:bg-subtle cursor-pointer">
              <span className="hidden sm:grid grid-cols-[88px_1fr_110px_110px_120px] gap-x-3 items-baseline">
                <span className="text-muted tabular">{date(l.date)}</span>
                <span className="min-w-0"><span className="font-medium text-ink">{l.concept}</span>{l.detail && <span className="block text-[12px] text-muted truncate">{l.detail}</span>}</span>
                <span className="text-right tabular">{l.debit ? money(l.debit) : ''}</span>
                <span className="text-right tabular text-positive">{l.credit ? money(l.credit) : ''}</span>
                <span className="text-right tabular font-medium">{money(l.balance)}</span>
              </span>
              <span className="sm:hidden flex items-start gap-3">
                <span className="flex-1 min-w-0">
                  <span className="block font-medium text-ink">{l.concept}</span>
                  <span className="block text-[12px] text-muted truncate">{date(l.date)}{l.detail ? ` · ${l.detail}` : ''}</span>
                </span>
                <span className="text-right shrink-0">
                  {/* + suma al saldo (venta o compra), − lo baja (cobro o pago) */}
                  <span className={cn('block tabular font-medium', (isC ? l.credit : l.debit) ? 'text-positive' : 'text-ink')}>{(isC ? l.debit : l.credit) ? `+ ${money(isC ? l.debit : l.credit)}` : `− ${money(isC ? l.credit : l.debit)}`}</span>
                  <span className="block text-[11.5px] text-muted tabular">saldo {money(l.balance)}</span>
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="flex justify-between px-4 sm:px-5 py-3 border-t border-line text-[13px]">
        <span className="text-muted">Saldo {isC ? 'a cobrar' : 'a pagar'} {balance < 0 ? `(a favor ${isC ? 'del cliente' : 'nuestro'})` : ''}</span>
        <b className="tabular text-ink">{money(Math.abs(balance))}</b>
      </div>
    </div>
  )
}

export const ClientProfile = () => <ProfilePage kind="client" />
export const SupplierProfile = () => <ProfilePage kind="supplier" />
