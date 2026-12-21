import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AlertCircle, HandCoins, Plus, Users, Wallet, Truck, Receipt, ShoppingCart } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { arsOf, latestRate, monthlyBy, mvARS, pendingConsignment, purchaseBalance, purchaseTotal, saleBalance, saleTotal, type Due } from '@/data/selectors'
import { extraLabel, partyExtraDues } from '@/lib/dues'
import { herdTotalARS } from '@/lib/herd'
import { freightARS } from '@/lib/logistics'
import type { Party } from '@/data/types'
import { Avatar, Badge, Button, Card, EmptyState, FilterSelect, Metric, PageHeader, SearchInput, Sparkline, Tabs, Toolbar } from '@/components/ui'
import { date, money, moneyShort, plural } from '@/lib/format'
import { cn, matches } from '@/lib/utils'
import { ExportButtons } from '@/components/ExportButtons'
import { partiesDoc } from '@/lib/exports'
import { SERIES } from '@/components/charts'

type Row = Party & { ops: number; total: number; kgs: number; balance: number; overdue: number; extra: number; extraLabel: string; last: string; spark: number[] }

function PartyPage({ kind }: { kind: 'client' | 'supplier' }) {
  const { db, idx, today } = useStore()
  const { open } = useUI()
  const [params, setParams] = useSearchParams()
  const isC = kind === 'client'
  const [q, setQ] = useState('')
  const [type, setType] = useState('')
  const [tab, setTab] = useState<'todos' | 'saldo' | 'vencido'>('todos')
  const navigate = useNavigate()
  const base = isC ? '/clientes' : '/proveedores'

  // compatibilidad con enlaces anteriores (?id=)
  useEffect(() => {
    const id = params.get('id')
    if (id) { setParams({}, { replace: true }); navigate(`${base}/${id}`) }
  }, [params, setParams, navigate, base])

  const list = isC ? db.clients : db.suppliers
  // Hacienda y fletes: lo que nos deben o debemos fuera de las ventas y compras comunes.
  const extraOf = useMemo(() => {
    const m = new Map<string, Due[]>()
    for (const d of partyExtraDues(db, idx, today, isC)) m.set(d.partyId!, [...(m.get(d.partyId!) ?? []), d])
    return m
  }, [db, idx, isC, today])
  const rows = useMemo<Row[]>(() => {
    const rate = latestRate(db, today)
    // Operaciones de hacienda (y fletes, para un transportista) con esta persona.
    const extraOps = (id: string) => [
      ...db.herdMoves.filter((h) => h.partyId === id && h.kind === (isC ? 'Venta' : 'Compra')).map((h) => ({ date: h.date, v: herdTotalARS(h) })),
      ...(isC ? [] : db.loads.filter((l) => l.carrierId === id && l.status !== 'Anulada' && l.status !== 'Programada' && l.freight.payer === 'Nosotros' && !l.freight.inSale).map((l) => ({ date: l.date, v: freightARS(l) }))),
      // Insumos comprados y labores de contratista.
      ...(isC ? [] : db.inputMoves.filter((m) => m.supplierId === id && m.qty > 0 && m.unitCost).map((m) => ({ date: m.date, v: arsOf(m.qty * m.unitCost!, m.currency, m.fxRate || rate) }))),
      ...(isC ? [] : db.fieldTasks.filter((t) => t.contractorId === id && t.mode === 'contratista').map((t) => ({ date: t.date, v: arsOf(t.hectares * t.costPerHa, t.currency, t.fxRate || rate) }))),
    ]
    const withHerd = (id: string, r: Omit<Row, 'extra' | 'extraLabel'>): Row => {
      const ds = extraOf.get(id) ?? []
      const b = ds.reduce((t, d) => t + d.balance, 0)
      const xo = extraOps(id)
      const spark = xo.length ? monthlyBy(xo, 12, today, (x) => x.v).map((v, i) => v + r.spark[i]) : r.spark
      return { ...r, spark, ops: r.ops + xo.length, total: r.total + xo.reduce((t, x) => t + x.v, 0), last: xo.reduce((m, x) => (x.date > m ? x.date : m), r.last),
        balance: r.balance + b, overdue: r.overdue + ds.filter((d) => d.overdue).reduce((t, d) => t + d.balance, 0), extra: b, extraLabel: extraLabel(ds) }
    }
    return list.map((p) => withHerd(p.id, (() => {
    if (isC) {
      const ss = db.sales.filter((s) => s.clientId === p.id && s.status !== 'Anulada')
      return { ...p, spark: monthlyBy(ss, 12, today, (s) => saleTotal(s)), ops: ss.length, total: ss.reduce((a, s) => a + saleTotal(s), 0), kgs: ss.reduce((a, s) => a + s.kg, 0), balance: ss.reduce((a, s) => a + saleBalance(s, idx), 0), overdue: ss.filter((s) => s.dueDate < today && !pendingConsignment(s)).reduce((a, s) => a + saleBalance(s, idx), 0), last: ss.reduce((m, s) => (s.date > m ? s.date : m), '') }
    }
    const ps = db.purchases.filter((x) => x.supplierId === p.id)
    const other = db.movements.filter((m) => m.partyId === p.id && !m.link && m.type === 'egreso')
    return { ...p, spark: monthlyBy([...ps.map((x) => ({ date: x.date, v: purchaseTotal(x) })), ...other.map((m) => ({ date: m.date, v: mvARS(m) }))], 12, today, (x) => x.v), ops: ps.length + other.length, total: ps.reduce((a, x) => a + purchaseTotal(x), 0) + other.reduce((a, m) => a + mvARS(m), 0), kgs: ps.reduce((a, x) => a + x.kg, 0), balance: ps.reduce((a, x) => a + purchaseBalance(x, idx), 0), overdue: ps.filter((x) => x.dueDate < today).reduce((a, x) => a + purchaseBalance(x, idx), 0), last: [...ps.map((x) => x.date), ...other.map((m) => m.date)].reduce((m, d) => (d > m ? d : m), '') }
  })()) as Row)
  }, [list, db, idx, isC, today, extraOf])

  const filtered = rows.filter((r) => (!type || r.type === type) && (tab === 'todos' || (tab === 'saldo' && r.balance > 0) || (tab === 'vencido' && r.overdue > 0)) && matches(q, r.name, r.cuit, r.city, r.email, r.type))
  const types = [...new Set(list.map((p) => p.type))]
  const totalBalance = rows.reduce((s, r) => s + r.balance, 0)
  const totalOverdue = rows.reduce((s, r) => s + r.overdue, 0)



  return (
    <div>
      <PageHeader
        title={isC ? 'Clientes' : 'Proveedores'}
        description={isC ? 'Cartera de clientes, historial de ventas y saldos pendientes de cobro.' : 'Productores, insumos y servicios. Historial de compras y saldos a pagar.'}
        actions={
          <>
            <ExportButtons size="md" build={() => partiesDoc(kind, today, filtered)} />
            <Button icon={<HandCoins className="size-4" />} onClick={() => open({ kind: 'payment', mode: isC ? 'cobro' : 'pago' })}>{isC ? 'Registrar cobro' : 'Registrar pago'}</Button>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind })}>{isC ? 'Nuevo cliente' : 'Nuevo proveedor'}</Button>
          </>
        }
      />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Metric icon={isC ? <Users /> : <Truck />} label={isC ? 'Clientes registrados' : 'Proveedores registrados'} value={list.length} sub={`${rows.filter((r) => r.ops > 0).length} con operaciones`} />
        <Metric icon={isC ? <Receipt /> : <ShoppingCart />} label={isC ? 'Total vendido (histórico)' : 'Total comprado (histórico)'} value={money(rows.reduce((s, r) => s + r.total, 0))} />
        <Metric icon={<Wallet />} label={isC ? 'Saldo a cobrar' : 'Saldo a pagar'} value={money(totalBalance)} tone={totalBalance ? 'warning' : undefined} sub={`${rows.filter((r) => r.balance > 0).length} con saldo`} />
        <Metric icon={<AlertCircle />} label="Saldo vencido" value={money(totalOverdue)} tone={totalOverdue ? 'negative' : undefined} sub={((n) => `${n} ${isC ? (n === 1 ? 'cliente' : 'clientes') : n === 1 ? 'proveedor' : 'proveedores'}`)(rows.filter((r) => r.overdue > 0).length)} />
      </div>
      <Card className="overflow-hidden">
        <Toolbar>
          <Tabs value={tab} onChange={setTab} items={[{ value: 'todos', label: 'Todos', count: rows.length }, { value: 'saldo', label: 'Con saldo', count: rows.filter((r) => r.balance > 0).length }, { value: 'vencido', label: 'Vencidos', count: rows.filter((r) => r.overdue > 0).length }]} />
          <FilterSelect label="Tipo" value={type} onChange={setType} options={types.map((t) => ({ value: t, label: t }))} />
          <SearchInput value={q} onChange={setQ} placeholder="Buscar nombre, CUIT, localidad…" className="w-full sm:w-64 sm:ml-auto" />
        </Toolbar>
        {filtered.length ? (
            <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-3 p-4 stagger">
              {[...filtered].sort((a, b) => b.overdue - a.overdue || b.balance - a.balance || b.total - a.total).map((r) => (
                <button key={r.id} onClick={() => navigate(`${base}/${r.id}`)} className="lift text-left rounded-2xl border border-line/80 bg-surface p-4 hover:border-line-strong cursor-pointer flex flex-col gap-3">
                  <div className="flex items-start gap-3">
                    <Avatar name={r.name} className="size-10 rounded-xl" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-semibold text-ink leading-snug line-clamp-2 break-words">{r.name}</div>
                      <div className="text-[12px] text-muted truncate">{r.type} · {r.city || 'Sin localidad'}</div>
                    </div>
                    <span className="shrink-0">{r.overdue > 0 ? <Badge tone="negative" dot>Vencido</Badge> : r.balance > 0 ? <Badge tone="warning" dot>Con saldo</Badge> : <Badge tone="positive" dot>Al día</Badge>}</span>
                  </div>
                  <div className="flex items-end justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[11.5px] text-muted">{isC ? 'Saldo a cobrar' : 'Saldo a pagar'}</div>
                      <div className={cn('text-[18px] font-semibold tabular', r.overdue > 0 ? 'text-negative' : r.balance > 0 ? 'text-ink' : 'text-faint')}>{r.balance > 0 ? money(r.balance) : '$ 0'}</div>
                      {/* Si sólo una parte está vencida, se dice cuánto: el saldo entero en rojo exagera. */}
                      {r.overdue > 0 && r.overdue < r.balance - 1 && <div className="text-[11.5px] text-negative tabular">{money(r.overdue)} vencido</div>}
                      {r.extra > 0 && <div className="text-[11.5px] text-muted tabular">{r.extra >= r.balance - 1 ? r.extraLabel : `incluye ${moneyShort(r.extra)} ${r.extraLabel}`}</div>}
                    </div>
                    <div className="w-28"><Sparkline data={r.spark} color={isC ? SERIES[0] : SERIES[1]} height={30} width={112} /></div>
                  </div>
                  <div className="flex items-center justify-between text-[12px] text-muted border-t border-line/70 pt-2.5">
                    <span>{plural(r.ops, 'operación', 'operaciones')} · {money(r.total)}</span>
                    <span>{r.last ? `Últ. ${date(r.last)}` : 'Sin operaciones'}</span>
                  </div>
                </button>
              ))}
            </div>
          ) : <div className="py-14"><EmptyState art="search" icon={<Users />} title={`No se encontraron ${isC ? 'clientes' : 'proveedores'}`} action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind })}>{isC ? 'Nuevo cliente' : 'Nuevo proveedor'}</Button>} /></div>}
      </Card>
    </div>
  )
}


export const Clientes = () => <PartyPage kind="client" />
export const Proveedores = () => <PartyPage kind="supplier" />
