import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AlertCircle, Download, Eye, HandCoins, MoreHorizontal, Pencil, Plus, Users, Wallet, Truck, Receipt, ShoppingCart } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { monthlyBy, purchaseBalance, purchaseTotal, saleBalance, saleTotal } from '@/data/selectors'
import type { Party } from '@/data/types'
import {
  Avatar, Badge, Button, Card, DataTable, EmptyState, FilterSelect, MenuItem, Metric, PageHeader, Popover, SearchInput, Sparkline, Tabs, Toolbar, type Column,
} from '@/components/ui'
import { date, kg, money } from '@/lib/format'
import { cn, downloadFile, matches, toCSV } from '@/lib/utils'
import { SERIES } from '@/components/charts'
import { useListView } from './Ventas'

type Row = Party & { ops: number; total: number; kgs: number; balance: number; overdue: number; last: string; spark: number[] }

function PartyPage({ kind }: { kind: 'client' | 'supplier' }) {
  const { db, idx, today } = useStore()
  const { open } = useUI()
  const [params, setParams] = useSearchParams()
  const isC = kind === 'client'
  const [q, setQ] = useState('')
  const [type, setType] = useState('')
  const [tab, setTab] = useState<'todos' | 'saldo' | 'vencido'>('todos')
  const [view, setView] = useListView(isC ? 'agromanager:clientes-view' : 'agromanager:proveedores-view')
  const navigate = useNavigate()
  const base = isC ? '/clientes' : '/proveedores'

  // compatibilidad con enlaces anteriores (?id=)
  useEffect(() => {
    const id = params.get('id')
    if (id) { setParams({}, { replace: true }); navigate(`${base}/${id}`) }
  }, [params, setParams, navigate, base])

  const list = isC ? db.clients : db.suppliers
  const rows = useMemo<Row[]>(() => list.map((p) => {
    if (isC) {
      const ss = db.sales.filter((s) => s.clientId === p.id && s.status !== 'Anulada')
      return { ...p, spark: monthlyBy(ss, 12, today, (s) => saleTotal(s)), ops: ss.length, total: ss.reduce((a, s) => a + saleTotal(s), 0), kgs: ss.reduce((a, s) => a + s.kg, 0), balance: ss.reduce((a, s) => a + saleBalance(s, idx), 0), overdue: ss.filter((s) => s.dueDate < today).reduce((a, s) => a + saleBalance(s, idx), 0), last: ss.reduce((m, s) => (s.date > m ? s.date : m), '') }
    }
    const ps = db.purchases.filter((x) => x.supplierId === p.id)
    const other = db.movements.filter((m) => m.partyId === p.id && !m.link && m.type === 'egreso')
    return { ...p, spark: monthlyBy([...ps.map((x) => ({ date: x.date, v: purchaseTotal(x) })), ...other.map((m) => ({ date: m.date, v: m.amount }))], 12, today, (x) => x.v), ops: ps.length + other.length, total: ps.reduce((a, x) => a + purchaseTotal(x), 0) + other.reduce((a, m) => a + m.amount, 0), kgs: ps.reduce((a, x) => a + x.kg, 0), balance: ps.reduce((a, x) => a + purchaseBalance(x, idx), 0), overdue: ps.filter((x) => x.dueDate < today).reduce((a, x) => a + purchaseBalance(x, idx), 0), last: [...ps.map((x) => x.date), ...other.map((m) => m.date)].reduce((m, d) => (d > m ? d : m), '') }
  }), [list, db, idx, isC, today])

  const filtered = rows.filter((r) => (!type || r.type === type) && (tab === 'todos' || (tab === 'saldo' && r.balance > 0) || (tab === 'vencido' && r.overdue > 0)) && matches(q, r.name, r.cuit, r.city, r.email, r.type))
  const types = [...new Set(list.map((p) => p.type))]
  const totalBalance = rows.reduce((s, r) => s + r.balance, 0)
  const totalOverdue = rows.reduce((s, r) => s + r.overdue, 0)

  const cols: Column<Row>[] = [
    {
      key: 'name', header: isC ? 'Cliente' : 'Proveedor', sort: (r) => r.name,
      cell: (r) => (
        <div className="flex items-center gap-3 min-w-[220px]">
          <Avatar name={r.name} />
          <div className="min-w-0">
            <div className="text-ink font-medium truncate">{r.name}</div>
            <div className="text-[12px] text-muted truncate">{r.city}</div>
          </div>
        </div>
      ),
    },
    { key: 'type', header: 'Tipo', sort: (r) => r.type, cell: (r) => <Badge tone="neutral">{r.type}</Badge>, hideBelow: 'md' },
    { key: 'cuit', header: 'CUIT', cell: (r) => <span className="text-muted whitespace-nowrap tabular">{r.cuit || '—'}</span>, hideBelow: 'xl' },
    { key: 'ops', header: 'Operaciones', align: 'right', sort: (r) => r.ops, cell: (r) => <div><div>{r.ops}</div>{r.kgs > 0 && <div className="text-[12px] text-muted whitespace-nowrap">{kg(r.kgs)}</div>}</div>, hideBelow: 'lg' },
    { key: 'total', header: isC ? 'Total vendido' : 'Total comprado', align: 'right', sort: (r) => r.total, cell: (r) => <span className="whitespace-nowrap">{money(r.total)}</span>, hideBelow: 'sm' },
    { key: 'last', header: 'Última op.', sort: (r) => r.last, cell: (r) => <span className="text-muted whitespace-nowrap">{r.last ? date(r.last) : '—'}</span>, hideBelow: 'xl' },
    {
      key: 'balance', header: 'Saldo', align: 'right', sort: (r) => r.balance,
      cell: (r) => r.balance > 0 ? (
        <div className="whitespace-nowrap">
          <div className="font-medium text-ink">{money(r.balance)}</div>
          {r.overdue > 0 && <div className="text-[12px] text-negative inline-flex items-center gap-1"><AlertCircle className="size-3" />{money(r.overdue)} vencido</div>}
        </div>
      ) : <span className="text-faint">Al día</span>,
    },
    { key: 'actions', header: '', width: '48px', cell: (r) => <Actions r={r} kind={kind} /> },
  ]

  return (
    <div>
      <PageHeader
        title={isC ? 'Clientes' : 'Proveedores'}
        description={isC ? 'Cartera de clientes, historial de ventas y saldos pendientes de cobro.' : 'Productores, insumos y servicios. Historial de compras y saldos a pagar.'}
        actions={
          <>
            <Button icon={<Download className="size-4" />} onClick={() => downloadFile(isC ? 'clientes.csv' : 'proveedores.csv', toCSV(filtered.map((r) => ({ Nombre: r.name, CUIT: r.cuit, Tipo: r.type, Localidad: r.city, Teléfono: r.phone, Email: r.email, Operaciones: r.ops, Total: r.total, Saldo: r.balance, Vencido: r.overdue }))))}>Exportar</Button>
            <Button icon={<HandCoins className="size-4" />} onClick={() => open({ kind: 'payment', mode: isC ? 'cobro' : 'pago' })}>{isC ? 'Registrar cobro' : 'Registrar pago'}</Button>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind })}>{isC ? 'Nuevo cliente' : 'Nuevo proveedor'}</Button>
          </>
        }
      />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Metric icon={isC ? <Users /> : <Truck />} label={isC ? 'Clientes registrados' : 'Proveedores registrados'} value={list.length} sub={`${rows.filter((r) => r.ops > 0).length} con operaciones`} />
        <Metric icon={isC ? <Receipt /> : <ShoppingCart />} label={isC ? 'Total vendido (histórico)' : 'Total comprado (histórico)'} value={money(rows.reduce((s, r) => s + r.total, 0))} />
        <Metric icon={<Wallet />} label={isC ? 'Saldo a cobrar' : 'Saldo a pagar'} value={money(totalBalance)} tone={totalBalance ? 'warning' : undefined} sub={`${rows.filter((r) => r.balance > 0).length} con saldo`} />
        <Metric icon={<AlertCircle />} label="Saldo vencido" value={money(totalOverdue)} tone={totalOverdue ? 'negative' : undefined} sub={`${rows.filter((r) => r.overdue > 0).length} ${isC ? 'clientes' : 'proveedores'}`} />
      </div>
      <Card className="overflow-hidden">
        <Toolbar>
          <Tabs value={tab} onChange={setTab} items={[{ value: 'todos', label: 'Todos', count: rows.length }, { value: 'saldo', label: 'Con saldo', count: rows.filter((r) => r.balance > 0).length }, { value: 'vencido', label: 'Vencidos', count: rows.filter((r) => r.overdue > 0).length }]} />
          <FilterSelect label="Tipo" value={type} onChange={setType} options={types.map((t) => ({ value: t, label: t }))} />
          <SearchInput value={q} onChange={setQ} placeholder="Buscar nombre, CUIT, localidad…" className="w-full sm:w-64 sm:ml-auto" />
          <Tabs value={view} onChange={setView} items={[{ value: 'lista', label: 'Tarjetas' }, { value: 'tabla', label: 'Tabla' }]} />
        </Toolbar>
        {view === 'lista' ? (
          filtered.length ? (
            <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-3 p-4 stagger">
              {[...filtered].sort((a, b) => b.overdue - a.overdue || b.balance - a.balance || b.total - a.total).map((r) => (
                <button key={r.id} onClick={() => navigate(`${base}/${r.id}`)} className="lift text-left rounded-2xl border border-line/80 bg-surface p-4 hover:border-line-strong cursor-pointer flex flex-col gap-3">
                  <div className="flex items-start gap-3">
                    <Avatar name={r.name} className="size-10 rounded-xl" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-semibold text-ink truncate">{r.name}</div>
                      <div className="text-[12px] text-muted truncate">{r.type} · {r.city || 'Sin localidad'}</div>
                    </div>
                    {r.overdue > 0 ? <Badge tone="negative" dot>Vencido</Badge> : r.balance > 0 ? <Badge tone="warning" dot>Con saldo</Badge> : <Badge tone="positive" dot>Al día</Badge>}
                  </div>
                  <div className="flex items-end justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[11.5px] text-muted">{isC ? 'Saldo a cobrar' : 'Saldo a pagar'}</div>
                      <div className={cn('text-[18px] font-semibold tabular', r.overdue > 0 ? 'text-negative' : r.balance > 0 ? 'text-ink' : 'text-faint')}>{r.balance > 0 ? money(r.balance) : '$ 0'}</div>
                    </div>
                    <div className="w-28"><Sparkline data={r.spark} color={isC ? SERIES[0] : SERIES[1]} height={30} width={112} /></div>
                  </div>
                  <div className="flex items-center justify-between text-[12px] text-muted border-t border-line/70 pt-2.5">
                    <span>{r.ops} operaciones · {money(r.total)}</span>
                    <span>{r.last ? `Últ. ${date(r.last)}` : 'Sin operaciones'}</span>
                  </div>
                </button>
              ))}
            </div>
          ) : <div className="py-14"><EmptyState art="search" icon={<Users />} title={`No se encontraron ${isC ? 'clientes' : 'proveedores'}`} action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind })}>{isC ? 'Nuevo cliente' : 'Nuevo proveedor'}</Button>} /></div>
        ) : (
        <DataTable key={`${tab}${type}${q}`} rows={filtered} columns={cols} pageSize={15} defaultSort={{ key: 'balance', dir: 'desc' }} onRowClick={(r) => navigate(`${base}/${r.id}`)}
          empty={<EmptyState art="search" icon={<Users />} title={`No se encontraron ${isC ? 'clientes' : 'proveedores'}`} action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => open({ kind })}>{isC ? 'Nuevo cliente' : 'Nuevo proveedor'}</Button>} />} />
        )}
      </Card>
    </div>
  )
}

function Actions({ r, kind }: { r: Row; kind: 'client' | 'supplier' }) {
  const [openM, setOpenM] = useState(false)
  const { open } = useUI()
  const navigate = useNavigate()
  const isC = kind === 'client'
  return (
    <div onClick={(e) => e.stopPropagation()}>
      <Popover open={openM} onClose={() => setOpenM(false)} anchor={<Button variant="ghost" size="icon-sm" aria-label="Acciones" onClick={() => setOpenM(!openM)}><MoreHorizontal className="size-4" /></Button>}>
        <MenuItem icon={<Eye />} onClick={() => { setOpenM(false); navigate(`${isC ? '/clientes' : '/proveedores'}/${r.id}`) }}>Ver perfil e historial</MenuItem>
        <MenuItem icon={<Pencil />} onClick={() => { setOpenM(false); open({ kind, id: r.id }) }}>Editar datos</MenuItem>
        <MenuItem icon={isC ? <Receipt /> : <ShoppingCart />} onClick={() => { setOpenM(false); open(isC ? { kind: 'sale', clientId: r.id } : { kind: 'purchase', supplierId: r.id }) }}>{isC ? 'Nueva venta' : 'Nueva compra'}</MenuItem>
        {r.balance > 0 && <MenuItem icon={<HandCoins />} onClick={() => { setOpenM(false); open({ kind: 'payment', mode: isC ? 'cobro' : 'pago', partyId: r.id }) }}>{isC ? 'Registrar cobro' : 'Registrar pago'}</MenuItem>}
      </Popover>
    </div>
  )
}

export const Clientes = () => <PartyPage kind="client" />
export const Proveedores = () => <PartyPage kind="supplier" />
