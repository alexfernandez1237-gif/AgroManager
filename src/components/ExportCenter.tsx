import { useState, type ReactNode } from 'react'
import { ArrowLeftRight, Boxes, BookOpen, CalendarClock, Receipt, ShoppingCart, Sprout, Truck } from 'lucide-react'
import { useStore } from '@/data/store'
import { buildIndex, purchaseBalance, saleBalance } from '@/data/selectors'
import { allDues } from '@/lib/dues'
import { Card, Field, IconBox, Input, Select } from '@/components/ui'
import { ExportButtons } from '@/components/ExportButtons'
import { campaignResultDoc, duesDoc, ledgerDoc, loadTraceDoc, movementsDoc, purchasesDoc, salesDoc, stockDoc } from '@/lib/exports'
import { date } from '@/lib/format'

function Row({ icon, title, hint, children, actions }: { icon: ReactNode; title: string; hint: string; children?: ReactNode; actions: ReactNode }) {
  return (
    <li className="px-5 py-4 flex flex-col lg:flex-row lg:items-end gap-3">
      <div className="flex items-start gap-3 lg:w-[300px] shrink-0">
        <IconBox tone="brand" size="sm">{icon}</IconBox>
        <div><div className="text-[13.5px] font-semibold text-ink">{title}</div><div className="text-[12px] text-muted">{hint}</div></div>
      </div>
      <div className="flex-1 grid sm:grid-cols-2 gap-2 min-w-0">{children}</div>
      <div className="flex gap-2 shrink-0">{actions}</div>
    </li>
  )
}

/** Planillas para bajar en Excel o imprimir en PDF: resultado por campaña, cuenta corriente, stock, ventas, compras, dinero, vencimientos y trazabilidad. */
export function ExportCenter() {
  const { db, today } = useStore()
  const idx = buildIndex(db)
  const camps = [...db.campaigns].sort((a, b) => b.startDate.localeCompare(a.startDate))
  const [cid, setCid] = useState(camps.find((c) => c.status === 'En curso')?.id ?? camps[0]?.id ?? '')
  const [kind, setKind] = useState<'client' | 'supplier'>('client')
  const bal = (id: string) => (kind === 'client' ? db.sales.filter((s) => s.clientId === id).reduce((t, s) => t + saleBalance(s, idx), 0) : db.purchases.filter((p) => p.supplierId === id).reduce((t, p) => t + purchaseBalance(p, idx), 0))
  const parties = [...(kind === 'client' ? db.clients : db.suppliers)].map((p) => ({ p, b: bal(p.id) })).sort((a, b) => (b.b > 0.5 ? 1 : 0) - (a.b > 0.5 ? 1 : 0) || a.p.name.localeCompare(b.p.name))
  const [pid, setPid] = useState('')
  const party = parties.find((x) => x.p.id === pid) ?? parties[0]
  const [from, setFrom] = useState(`${today.slice(0, 4)}-01-01`)
  const [to, setTo] = useState(today)
  const [cli, setCli] = useState('')
  const loads = [...db.loads].filter((l) => l.status !== 'Anulada').sort((a, b) => b.date.localeCompare(a.date))
  const [lid, setLid] = useState(loads[0]?.id ?? '')
  const salesIn = () => db.sales.filter((s) => s.date >= from && s.date <= to && (!cli || s.clientId === cli))
  const cliName = db.clients.find((c) => c.id === cli)?.name
  return (
    <Card>
      <div className="px-5 pt-5 pb-3">
        <h3 className="text-[15px] font-semibold text-ink">Planillas en Excel y PDF</h3>
        <p className="text-[12.5px] text-muted mt-0.5">Para el contador, el banco o para guardar. El Excel trae una hoja por tabla con todas las columnas; el PDF, las principales.</p>
      </div>
      <ul className="divide-y divide-line/70 border-t border-line">
        <Row icon={<Sprout />} title="Resultado por campaña" hint="Costo, rinde, precio y margen de cada lote y cultivo"
          actions={<ExportButtons build={() => (cid ? campaignResultDoc(db, today, cid) : null)} />}>
          <Select aria-label="Campaña" value={cid} onChange={(e) => setCid(e.target.value)}>{camps.map((c) => <option key={c.id} value={c.id}>{c.name}{c.status === 'En curso' ? ' (en curso)' : ''}</option>)}</Select>
        </Row>
        <Row icon={<BookOpen />} title="Cuenta corriente" hint="Movimientos, saldo y comprobantes pendientes"
          actions={<ExportButtons build={() => (party ? ledgerDoc(db, party.p.id, kind, today) : null)} />}>
          <Select aria-label="Cliente o proveedor" value={kind} onChange={(e) => { setKind(e.target.value as 'client' | 'supplier'); setPid('') }}><option value="client">Cliente</option><option value="supplier">Proveedor</option></Select>
          <Select aria-label={kind === 'client' ? 'Cliente' : 'Proveedor'} value={party?.p.id ?? ''} onChange={(e) => setPid(e.target.value)}>{parties.map(({ p, b }) => <option key={p.id} value={p.id}>{p.name}{b > 0.5 ? ` · saldo $\u00a0${Math.round(b).toLocaleString('es-AR')}` : ''}</option>)}</Select>
        </Row>
        <Row icon={<Boxes />} title="Stock" hint={`Por ubicación y producto, en kg y bolsas, con insumos y hacienda · al ${date(today)}`}
          actions={<ExportButtons build={() => stockDoc(db, today)} />} />
        <Row icon={<Receipt />} title="Ventas" hint="Detalle con kilos, importes, cobrado, saldo y carga"
          actions={<ExportButtons build={() => salesDoc(db, today, salesIn(), `Ventas del ${date(from)} al ${date(to)}${cliName ? ` · ${cliName}` : ''}`)} />}>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Desde"><Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label="Hasta"><Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></Field>
          </div>
          <Field label="Cliente"><Select value={cli} onChange={(e) => setCli(e.target.value)}><option value="">Todos</option>{[...db.clients].sort((a, b) => a.name.localeCompare(b.name)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        </Row>
        <Row icon={<ShoppingCart />} title="Compras" hint={`Del ${date(from)} al ${date(to)} (el período de Ventas): kilos, costos, pagado y saldo`}
          actions={<ExportButtons build={() => purchasesDoc(db, today, db.purchases.filter((p) => p.date >= from && p.date <= to), `Compras del ${date(from)} al ${date(to)}`)} />} />
        <Row icon={<ArrowLeftRight />} title="Movimientos de dinero" hint={`Ingresos y egresos de todas las cuentas, del ${date(from)} al ${date(to)}`}
          actions={<ExportButtons build={() => movementsDoc(db, today, db.movements.filter((m) => m.date >= from && m.date <= to), `Movimientos del ${date(from)} al ${date(to)}`)} />} />
        <Row icon={<CalendarClock />} title="Vencimientos" hint="Lo que falta cobrar y pagar, con los vencidos primero"
          actions={<ExportButtons build={() => duesDoc(today, allDues(db, idx, today))} />} />
        <Row icon={<Truck />} title="Trazabilidad de una carga" hint="Camión, papeles, ventas y de qué lote o productor salió cada kilo"
          actions={<ExportButtons build={() => (lid ? loadTraceDoc(db, lid, today) : null)} />}>
          <Select aria-label="Carga" value={lid} onChange={(e) => setLid(e.target.value)}>{loads.map((l) => <option key={l.id} value={l.id}>{l.number} · {date(l.date)} · {l.destination}</option>)}</Select>
        </Row>
      </ul>
    </Card>
  )
}
