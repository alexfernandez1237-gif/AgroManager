import { FileMinus, FileText } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { Button } from '@/components/ui'
import { CBTE, cbteNumber } from '@/lib/fiscal'
import { date, money } from '@/lib/format'
import { DocModal } from './DocModal'
import { InvoiceDocument } from './InvoiceDocument'

export function InvoiceView({ id, onClose }: { id: string; onClose: () => void }) {
  const { db, idx } = useStore()
  const { open } = useUI()
  const inv = db.invoices.find((i) => i.id === id)
  if (!inv) return null
  const c = CBTE[inv.cbteTipo]
  const client = idx.byId.client.get(inv.clientId)
  const num = cbteNumber(inv.ptoVta, inv.numero)
  const credited = db.invoices.some((x) => x.asoc?.invoiceId === inv.id)
  const msg = `Hola ${client?.name ?? ''}. Te enviamos la ${c.kind.toLowerCase()} ${c.letra} ${num} de ${db.settings.companyName} del ${date(inv.fecha)} por ${money(inv.total)} (CAE ${inv.cae}).${inv.env !== 'produccion' ? ' [Comprobante de prueba, sin validez fiscal]' : ''}`
  return (
    <DocModal
      onClose={onClose}
      icon={<FileText className="size-4.5" />}
      title={`${c.kind} ${c.letra} ${num}`}
      description={`${client?.name ?? ''} · ${date(inv.fecha)} · CAE ${inv.cae} (vence ${date(inv.caeVto)})`}
      fileName={`${c.kind.replace(' ', '_')}_${c.letra}_${num}`}
      whatsapp={msg}
      phone={client?.phone}
      extra={c.kind === 'Factura' && !credited ? <Button icon={<FileMinus className="size-4" />} onClick={() => { onClose(); setTimeout(() => open({ kind: 'invoice', creditFor: inv.id }), 50) }}>Nota de crédito</Button> : credited ? <span className="text-[12px] text-muted">Tiene nota de crédito asociada</span> : undefined}
    >
      <InvoiceDocument inv={inv} />
    </DocModal>
  )
}
