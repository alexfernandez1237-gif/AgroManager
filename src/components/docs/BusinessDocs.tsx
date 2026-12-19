import type { ReactNode } from 'react'
import type { Movement } from '@/data/types'
import { useStore } from '@/data/store'
import { lineLabel, packUnitLabel, traceSale } from '@/lib/packing'
import { productLabel, saleBalance, purchaseBalance } from '@/data/selectors'
import { useMedia } from '@/lib/media'
import { date, kg, money2, todayISO, diffDays } from '@/lib/format'
import { toWords } from '@/lib/words'
import { CBTE, cbteNumber } from '@/lib/fiscal'
import { partyLedger } from '@/lib/commercial'

/** Encabezado común de los documentos comerciales (no fiscales, letra X). */
export function Header({ title, number, fecha, note }: { title: string; number: string; fecha: string; note?: string }) {
  const { db } = useStore()
  const s = db.settings
  const logo = useMedia('logo', 'company')[0]
  return (
    <div className="grid grid-cols-[1fr_auto_1fr] border-b border-[#d9d9d3]">
      <div className="p-4 pr-8">
        {logo?.thumb && <img src={logo.thumb} alt="Logo" className="h-12 mb-2 object-contain" />}
        <div className="text-[17px] font-bold">{s.companyName}</div>
        <div className="mt-1">{s.address}</div>
        <div>CUIT {s.cuit}</div>
      </div>
      <div className="flex flex-col items-center">
        <div className="w-[64px] h-[58px] border-x border-b border-[#151714] grid place-items-center"><span className="text-[30px] font-bold leading-none">X</span></div>
        <div className="text-[8.5px] text-center leading-tight mt-1 px-1">DOCUMENTO NO<br />VÁLIDO COMO<br />FACTURA</div>
      </div>
      <div className="p-4 pl-8">
        <div className="text-[20px] font-bold tracking-wide">{title}</div>
        <div className="mt-1"><b>N°:</b> {number}</div>
        <div><b>Fecha:</b> {date(fecha)}</div>
        {note && <div className="text-[11px] text-[#5f645d] mt-1">{note}</div>}
      </div>
    </div>
  )
}
export const Sheet = ({ children }: { children: ReactNode }) => <div className="doc-sheet mx-auto w-full max-w-[794px] text-[12px] leading-snug border border-[#d9d9d3] rounded-md overflow-hidden">{children}</div>
export const Sign = ({ label }: { label: string }) => <div className="text-center pt-10"><div className="border-t border-[#151714] mx-6 pt-1 text-[11px]">{label}</div></div>

export function RemitoDocument({ saleId }: { saleId: string }) {
  const { db, idx } = useStore()
  const s = db.sales.find((x) => x.id === saleId)
  if (!s) return null
  const c = idx.byId.client.get(s.clientId)
  const p = idx.byId.product.get(s.productId)
  // Si la carga tiene partidas del galpón, el remito detalla calibre, envase y origen de cada una.
  const trace = traceSale(db, s)
  // Si la venta ya tiene carga, el remito lleva el transportista, el chofer y las patentes.
  const load = db.loads.find((l) => l.status !== 'Anulada' && l.saleIds.includes(s.id))
  const untraced = trace.length ? s.kg - trace.reduce((t, x) => t + x.kg, 0) : 0
  return (
    <Sheet>
      <Header title="REMITO" number={s.number.replace('V-', 'R-')} fecha={s.date} note={`Referencia: venta ${s.number}`} />
      <div className="grid grid-cols-2 gap-x-6 gap-y-0.5 px-4 py-3 border-b border-[#d9d9d3]">
        <div><b>Destinatario:</b> {c?.name}</div><div><b>CUIT:</b> {c?.cuit || '—'}</div>
        <div><b>Domicilio de entrega:</b> {c?.city || '—'}</div><div><b>Depósito de origen:</b> {idx.byId.location.get(s.locationId)?.name}</div>
        <div><b>Transportista:</b> {load ? (load.carrierId ? idx.byId.supplier.get(load.carrierId)?.name : load.carrier) ?? '—' : '______________________'}{load?.driver ? ` · ${load.driver}` : ''}</div><div><b>Patente:</b> {load?.truck ? `${load.truck}${load.trailer ? ` / ${load.trailer}` : ''}` : '____________'}</div>
      </div>
      <table className="w-full border-collapse">
        <thead><tr className="bg-[#efefea] text-[11px]"><th className="text-left px-4 py-1.5">Descripción</th><th className="text-right px-4 py-1.5">Cantidad</th><th className="text-left px-4 py-1.5">Bultos</th></tr></thead>
        <tbody>
          {trace.length ? trace.map((x, i) => (
            <tr key={i} className="border-b border-[#ececE6]"><td className="px-4 py-2">{productLabel(p)} · {lineLabel(x.line)}<div className="text-[10.5px] text-[#5f645d]">Partida {x.run.number} · {x.origin.producer}{x.origin.renspa ? ` · RENSPA ${x.origin.renspa}` : ''}</div></td><td className="text-right px-4 py-2 tabular">{kg(x.kg)}</td><td className="px-4 py-2">{x.line.unit === 'kg' ? 'A granel' : ((n) => `${n} ${packUnitLabel(x.line.unit, n)}`)(Math.round(x.kg / x.line.unitKg))}</td></tr>
          )) : <tr className="border-b border-[#ececE6]"><td className="px-4 py-2">{productLabel(p)}</td><td className="text-right px-4 py-2 tabular">{kg(s.kg)}</td><td className="px-4 py-2">________</td></tr>}
          {untraced > 0.5 && <tr className="border-b border-[#ececE6]"><td className="px-4 py-2">{productLabel(p)} · sin partida</td><td className="text-right px-4 py-2 tabular">{kg(untraced)}</td><td className="px-4 py-2">________</td></tr>}
          {Array.from({ length: Math.max(2, 6 - trace.length) }).map((_, i) => <tr key={i}><td colSpan={3} className="py-2.5" /></tr>)}
        </tbody>
      </table>
      {s.notes && <div className="px-4 py-2 border-t border-[#d9d9d3]"><b>Observaciones:</b> {s.notes}</div>}
      <div className="grid grid-cols-3 border-t border-[#d9d9d3] pb-4">
        <Sign label="Entregó (firma y aclaración)" /><Sign label="Transportista" /><Sign label="Recibió conforme (firma, aclaración y DNI)" />
      </div>
    </Sheet>
  )
}

/** Un cobro y sus partes (si se dividió al imputarlo: una parte a la venta y el resto a cuenta). */
export function receiptParts(movements: Movement[], id: string) {
  const m = movements.find((x) => x.id === id)
  if (!m) return []
  const root = m.splitFrom ?? m.id
  return movements.filter((x) => x.id === root || x.splitFrom === root).sort((x, y) => (x.link?.kind === 'onAccount' ? 1 : 0) - (y.link?.kind === 'onAccount' ? 1 : 0))
}

export function ReciboDocument({ movementId }: { movementId: string }) {
  const { db, idx } = useStore()
  const parts = receiptParts(db.movements, movementId)
  const m = parts.find((x) => x.splitFrom === undefined) ?? parts[0]
  if (!m) return null
  const total = parts.reduce((t, x) => t + x.amount, 0)
  const saleOf = (x: Movement) => (x.link?.kind === 'sale' ? db.sales.find((s) => s.id === x.link!.id) : undefined)
  const sales = parts.map(saleOf).filter((s): s is NonNullable<typeof s> => !!s)
  const sale = sales[0]
  const party = m.partyId ? idx.byId.client.get(m.partyId) : sale ? idx.byId.client.get(sale.clientId) : undefined
  const inv = sale ? db.invoices.find((i) => i.saleId === sale.id && CBTE[i.cbteTipo]?.kind === 'Factura') : undefined
  const fmt = (n: number) => (m.currency === 'USD' ? `US$\u00a0${n.toLocaleString('es-AR', { minimumFractionDigits: 2 })}` : money2(n))
  const what = (x: Movement) => { const s = saleOf(x); return s ? `Venta ${s.number}` : x.link?.kind === 'onAccount' ? 'A cuenta (saldo a favor)' : x.link?.kind === 'herd' ? `Hacienda ${db.herdMoves.find((h) => h.id === x.link!.id)?.number ?? ''}` : '' }
  return (
    <Sheet>
      <Header title="RECIBO" number={m.number.replace('M-', 'RC-')} fecha={m.date} />
      <div className="px-4 py-4 flex flex-col gap-2 text-[13px] leading-relaxed">
        <div>Recibimos de <b>{party?.name ?? '—'}</b>{party?.cuit && <> (CUIT {party.cuit})</>}</div>
        <div>la suma de <b>{m.currency === 'USD' ? 'DÓLARES ESTADOUNIDENSES' : 'PESOS'} {toWords(total)}</b></div>
        <div>en concepto de: <b>{parts.length > 1 ? parts.map(what).filter(Boolean).join(' y ') : m.description}</b>{inv && <> · {CBTE[inv.cbteTipo].kind} {CBTE[inv.cbteTipo].letra} {cbteNumber(inv.ptoVta, inv.numero)}</>}</div>
      </div>
      <table className="w-full border-collapse border-t border-[#d9d9d3]">
        <thead><tr className="bg-[#efefea] text-[11px]"><th className="text-left px-4 py-1.5">Forma de pago</th><th className="text-left px-4 py-1.5">Cuenta / Detalle</th><th className="text-right px-4 py-1.5">Importe</th></tr></thead>
        <tbody>
          {parts.map((x) => (
            <tr key={x.id}><td className="px-4 py-2">{x.method}</td><td className="px-4 py-2">{[idx.byId.account.get(x.accountId)?.name, x.receipt, parts.length > 1 ? what(x) : ''].filter(Boolean).join(' · ')}</td><td className="text-right px-4 py-2 tabular">{fmt(x.amount)}</td></tr>
          ))}
        </tbody>
      </table>
      <div className="flex justify-between items-end border-t border-[#d9d9d3] px-4 py-3">
        <div className="text-[11.5px] text-[#5f645d]">{sales.length ? sales.map((s) => <div key={s.id}>Saldo pendiente de la venta {s.number} luego de este pago: <b>{money2(saleBalance(s, idx))}</b></div>) : null}</div>
        <div className="text-[15px] font-bold">TOTAL {fmt(total)}</div>
      </div>
      <div className="grid grid-cols-2 pb-4 border-t border-[#d9d9d3]"><span /><Sign label="Firma y aclaración" /></div>
    </Sheet>
  )
}

export function EstadoCuentaDocument({ partyId, kind }: { partyId: string; kind: 'client' | 'supplier' }) {
  const { db, idx, today } = useStore()
  const isC = kind === 'client'
  const party = (isC ? idx.byId.client : idx.byId.supplier).get(partyId)
  if (!party) return null
  // Debe y haber en pesos: incluye cobros en dólares (al tipo de cambio de la operación), cheques y lo cobrado o pagado a cuenta.
  const ledger = partyLedger(db, partyId, kind)
  const rows = ledger.lines.map((l) => ({ date: l.date, concept: l.detail ? `${l.concept} · ${l.detail}` : l.concept, debe: l.debit, haber: l.credit, bal: l.balance }))
  const bal = ledger.balance
  const shown = rows.slice(-40)
  const before = rows.length > shown.length ? rows[rows.length - shown.length - 1].bal : 0
  const open = isC
    ? db.sales.filter((s) => s.clientId === partyId && saleBalance(s, idx) > 0).map((s) => ({ n: s.number, due: s.dueDate, b: saleBalance(s, idx) }))
    : db.purchases.filter((p) => p.supplierId === partyId && purchaseBalance(p, idx) > 0).map((p) => ({ n: p.number, due: p.dueDate, b: purchaseBalance(p, idx) }))
  return (
    <Sheet>
      <Header title="ESTADO DE CUENTA" number={`EC-${todayISO().replace(/-/g, "")}`} fecha={todayISO()} note={isC ? 'Cuenta corriente de cliente' : 'Cuenta corriente con proveedor'} />
      <div className="grid grid-cols-2 gap-x-6 px-4 py-3 border-b border-[#d9d9d3]">
        <div><b>{isC ? 'Cliente' : 'Proveedor'}:</b> {party.name}</div><div><b>CUIT:</b> {party.cuit || '—'}</div>
        <div><b>Localidad:</b> {party.city || '—'}</div><div><b>Saldo a la fecha:</b> <b>{money2(bal)}</b> {isC ? '(a cobrar)' : '(a pagar)'}</div>
      </div>
      <table className="w-full border-collapse">
        <thead><tr className="bg-[#efefea] text-[11px]"><th className="text-left px-4 py-1.5">Fecha</th><th className="text-left px-2 py-1.5">Concepto</th><th className="text-right px-2 py-1.5">Debe</th><th className="text-right px-2 py-1.5">Haber</th><th className="text-right px-4 py-1.5">Saldo</th></tr></thead>
        <tbody>
          {rows.length > shown.length && <tr className="border-b border-[#ececE6] text-[#5f645d]"><td className="px-4 py-1" colSpan={4}>Saldo anterior</td><td className="text-right px-4 py-1 tabular">{money2(before)}</td></tr>}
          {shown.map((r, i) => (
            <tr key={i} className="border-b border-[#ececE6]">
              <td className="px-4 py-1 whitespace-nowrap align-top">{date(r.date)}</td><td className="px-2 py-1">{r.concept}</td>
              <td className="text-right px-2 py-1 tabular">{r.debe ? money2(r.debe) : ''}</td><td className="text-right px-2 py-1 tabular">{r.haber ? money2(r.haber) : ''}</td>
              <td className="text-right px-4 py-1 tabular font-medium">{money2(r.bal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="px-4 py-3 border-t border-[#d9d9d3]">
        <div className="font-semibold mb-1">Comprobantes pendientes</div>
        {open.length ? open.map((o) => <div key={o.n} className="flex justify-between"><span>{o.n} · vence {date(o.due)}{o.due < today && <b className="text-[#c8423b]"> · vencido hace {diffDays(today, o.due)} días</b>}</span><span className="tabular">{money2(o.b)}</span></div>) : <div>Sin saldos pendientes.</div>}
        {ledger.onAccount > 0 && <div className="flex justify-between mt-1"><span>{isC ? 'Cobrado a cuenta, sin imputar' : 'Anticipos sin imputar'}</span><span className="tabular">− {money2(ledger.onAccount)}</span></div>}
      </div>
    </Sheet>
  )
}
