import { FileText, Package, Route, Truck, Wallet } from 'lucide-react'
import { useStore } from '@/data/store'
import { DocModal } from './DocModal'
import { EstadoCuentaDocument, receiptParts, ReciboDocument, RemitoDocument } from './BusinessDocs'
import { date, kg, money } from '@/lib/format'
import { formatMoney } from '@/lib/currency'
import { productLabel, purchaseBalance, saleBalance } from '@/data/selectors'
import { PackRunDocument, TraceDocument } from '@/components/forms/packing'
import { LoadDocument } from '@/components/forms/logistics'

export type DocKind = 'remito' | 'recibo' | 'estado-cliente' | 'estado-proveedor' | 'trazabilidad' | 'partida' | 'carga'

export function DocView({ doc, id, onClose }: { doc: DocKind; id: string; onClose: () => void }) {
  const { db, idx } = useStore()
  const company = db.settings.companyName
  if (doc === 'remito') {
    const s = db.sales.find((x) => x.id === id)
    if (!s) return null
    const c = idx.byId.client.get(s.clientId)
    return (
      <DocModal onClose={onClose} icon={<Truck className="size-4.5" />} title={`Remito de la venta ${s.number}`} description={`${c?.name} · ${date(s.date)}`} fileName={`Remito_${s.number}`} phone={c?.phone}
        whatsapp={`Hola ${c?.name ?? ''}. Te enviamos el remito de ${company} por ${kg(s.kg)} de ${productLabel(idx.byId.product.get(s.productId))} (venta ${s.number}, ${date(s.date)}).`}>
        <RemitoDocument saleId={id} />
      </DocModal>
    )
  }
  if (doc === 'trazabilidad') {
    const s = db.sales.find((x) => x.id === id)
    if (!s) return null
    const c = idx.byId.client.get(s.clientId)
    return (
      <DocModal onClose={onClose} icon={<Route className="size-4.5" />} title={`Trazabilidad de la venta ${s.number}`} description={`${c?.name} · ${date(s.date)} · ${kg(s.kg)}`} fileName={`Trazabilidad_${s.number}`} phone={c?.phone}
        whatsapp={`Hola ${c?.name ?? ''}. Te enviamos la ficha de trazabilidad de la carga ${s.number} (${kg(s.kg)}, ${date(s.date)}): partidas de empaque, productor y RENSPA de origen. ${company}`}>
        <TraceDocument saleId={id} />
      </DocModal>
    )
  }
  if (doc === 'partida') {
    const r = db.packRuns.find((x) => x.id === id)
    if (!r) return null
    return (
      <DocModal onClose={onClose} icon={<Package className="size-4.5" />} title={`Partida ${r.number}`} description={`${date(r.date)} · ${kg(r.kgIn)} ingresados`} fileName={`Partida_${r.number}`}
        whatsapp={`Partida ${r.number} del ${date(r.date)}: entraron ${kg(r.kgIn)} al galpón. ${company}`}>
        <PackRunDocument runId={id} />
      </DocModal>
    )
  }
  if (doc === 'carga') {
    const l = db.loads.find((x) => x.id === id)
    if (!l) return null
    return (
      <DocModal onClose={onClose} icon={<Truck className="size-4.5" />} title={`Hoja de ruta ${l.number}`} description={`${date(l.date)} · ${l.origin} → ${l.destination} · ${kg(l.kg)}`} fileName={`Hoja_de_ruta_${l.number}`}
        whatsapp={`Carga ${l.number} del ${date(l.date)}: ${kg(l.kg)} de ${l.origin} a ${l.destination}. Camión ${l.truck || '—'}${l.trailer ? ` / ${l.trailer}` : ''}, chofer ${l.driver || '—'}. ${company}`}>
        <LoadDocument loadId={id} />
      </DocModal>
    )
  }
  if (doc === 'recibo') {
    const parts = receiptParts(db.movements, id)
    const m0 = parts.find((x) => x.splitFrom === undefined) ?? parts[0]
    if (!m0) return null
    const m = { ...m0, amount: parts.reduce((t, x) => t + x.amount, 0) }
    const saleMv = parts.find((x) => x.link?.kind === 'sale')
    const sale = saleMv ? db.sales.find((x) => x.id === saleMv.link!.id) : undefined
    const c = m.partyId ? idx.byId.client.get(m.partyId) : sale ? idx.byId.client.get(sale.clientId) : undefined
    return (
      <DocModal onClose={onClose} icon={<Wallet className="size-4.5" />} title={`Recibo ${m.number.replace('M-', 'RC-')}`} description={`${c?.name ?? ''} · ${date(m.date)} · ${formatMoney(m.amount, m.currency)}`} fileName={`Recibo_${m.number}`} phone={c?.phone}
        whatsapp={`Hola ${c?.name ?? ''}. Confirmamos la recepción de ${formatMoney(m.amount, m.currency)} el ${date(m.date)} (${m.method}). ${sale ? `Saldo pendiente de la venta ${sale.number}: ${money(saleBalance(sale, idx))}. ` : ''}¡Gracias! ${company}`}>
        <ReciboDocument movementId={id} />
      </DocModal>
    )
  }
  const isC = doc === 'estado-cliente'
  const p = (isC ? idx.byId.client : idx.byId.supplier).get(id)
  if (!p) return null
  const bal = isC ? db.sales.filter((s) => s.clientId === id).reduce((t, s) => t + saleBalance(s, idx), 0) : db.purchases.filter((x) => x.supplierId === id).reduce((t, x) => t + purchaseBalance(x, idx), 0)
  return (
    <DocModal onClose={onClose} icon={<FileText className="size-4.5" />} title={`Estado de cuenta · ${p.name}`} description={`Saldo ${isC ? 'a cobrar' : 'a pagar'}: ${money(bal)}`} fileName={`Estado_de_cuenta_${p.name.replace(/\W+/g, '_')}`} phone={p.phone}
      whatsapp={isC ? `Hola ${p.name}. Te compartimos tu estado de cuenta con ${company}: saldo pendiente ${money(bal)}. Cualquier consulta, estamos a disposición.` : `Hola ${p.name}. Te compartimos el estado de cuenta de ${company}: saldo a pagar ${money(bal)}.`}>
      <EstadoCuentaDocument partyId={id} kind={isC ? 'client' : 'supplier'} />
    </DocModal>
  )
}
