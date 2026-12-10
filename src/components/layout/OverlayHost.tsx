import { useUI, type Overlay } from './ui-state'
import { MovementForm } from '@/components/forms/MovementForm'
import { TransferForm } from '@/components/forms/TransferForm'
import { InvoiceForm } from '@/components/forms/InvoiceForm'
import { InvoiceView } from '@/components/docs/InvoiceView'
import { DocView } from '@/components/docs/DocViews'
import { CrewJobForm, HarvestForm } from '@/components/forms/production'
import { useStore } from '@/data/store'
import { PurchaseForm } from '@/components/forms/PurchaseForm'
import { SaleForm } from '@/components/forms/SaleForm'
import { PaymentForm } from '@/components/forms/PaymentForm'
import { PartyForm } from '@/components/forms/PartyForm'
import { ConsignmentForm } from '@/components/forms/commercial'
import { PackRunDetail, PackRunForm } from '@/components/forms/packing'
import { LoadDetail, LoadForm } from '@/components/forms/logistics'
import { HerdMoveForm } from '@/components/forms/herd'
import { PriceForm } from '@/components/forms/prices'
import { MovementDetail, PurchaseDetail, SaleDetail } from '@/components/details'
import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'

/** Los perfiles de clientes y proveedores son páginas: cierra los paneles abiertos y navega. */
function GoToProfile({ to }: { to: string }) {
  const navigate = useNavigate()
  const { closeAll } = useUI()
  useEffect(() => { closeAll(); navigate(to) }, [to, navigate, closeAll])
  return null
}

function MovementEntry({ o, close }: { o: Extract<Overlay, { kind: 'movement' }>; close: () => void }) {
  const { db } = useStore()
  const isTransfer = o.type === 'transferencia' || (o.id && db.movements.find((m) => m.id === o.id)?.transferId)
  return isTransfer ? <TransferForm id={o.id} onClose={close} /> : <MovementForm id={o.id} type={o.type === 'transferencia' ? undefined : o.type} onClose={close} />
}

function render(o: Overlay, close: () => void) {
  switch (o.kind) {
    case 'movement': return <MovementEntry o={o} close={close} />
    case 'purchase': return <PurchaseForm id={o.id} supplierId={o.supplierId} onClose={close} />
    case 'sale': return <SaleForm id={o.id} clientId={o.clientId} onClose={close} />
    case 'payment': return <PaymentForm mode={o.mode} partyId={o.partyId} linkId={o.linkId} crewJobId={o.crewJobId} settlementId={o.settlementId} onAccount={o.onAccount} onClose={close} />
    case 'client': return <PartyForm kind="client" id={o.id} onClose={close} />
    case 'supplier': return <PartyForm kind="supplier" id={o.id} onClose={close} />
    case 'view-movement': return <MovementDetail id={o.id} onClose={close} />
    case 'view-purchase': return <PurchaseDetail id={o.id} onClose={close} />
    case 'view-sale': return <SaleDetail id={o.id} onClose={close} />
    case 'consignment': return <ConsignmentForm saleId={o.id} onClose={close} />
    case 'view-client': return <GoToProfile to={`/clientes/${o.id}`} />
    case 'view-supplier': return <GoToProfile to={`/proveedores/${o.id}`} />
    case 'invoice': return <InvoiceForm saleId={o.saleId} creditFor={o.creditFor} onClose={close} />
    case 'view-invoice': return <InvoiceView id={o.id} onClose={close} />
    case 'harvest': return <HarvestForm lotId={o.lotId} onClose={close} />
    case 'crewJob': return <CrewJobForm onClose={close} />
    case 'packRun': return <PackRunForm id={o.id} onClose={close} />
    case 'view-packRun': return <PackRunDetail id={o.id} onClose={close} />
    case 'load': return <LoadForm id={o.id} saleIds={o.saleIds} onClose={close} />
    case 'view-load': return <LoadDetail id={o.id} onClose={close} />
    case 'herd': return <HerdMoveForm id={o.id} kind={o.move} onClose={close} />
    case 'price': return <PriceForm group={o.group} onClose={close} />
    case 'doc': return <DocView doc={o.doc} id={o.id} onClose={close} />
  }
}

/** Renderiza la pila de modales/paneles abiertos (el último queda arriba). */
export function OverlayHost() {
  const { overlays, close } = useUI()
  return (
    <>
      {overlays.map((o, i) => (
        <div key={`${i}-${o.kind}-${'id' in o ? o.id : ''}`}>{render(o, i === overlays.length - 1 ? close : () => {})}</div>
      ))}
    </>
  )
}
