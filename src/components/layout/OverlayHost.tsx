import { useUI, type Overlay } from './ui-state'
import { MovementForm } from '@/components/forms/MovementForm'
import { PurchaseForm } from '@/components/forms/PurchaseForm'
import { SaleForm } from '@/components/forms/SaleForm'
import { PaymentForm } from '@/components/forms/PaymentForm'
import { PartyForm } from '@/components/forms/PartyForm'
import { MovementDetail, PartyDetail, PurchaseDetail, SaleDetail } from '@/components/details'

function render(o: Overlay, close: () => void) {
  switch (o.kind) {
    case 'movement': return <MovementForm id={o.id} type={o.type} onClose={close} />
    case 'purchase': return <PurchaseForm id={o.id} supplierId={o.supplierId} onClose={close} />
    case 'sale': return <SaleForm id={o.id} clientId={o.clientId} onClose={close} />
    case 'payment': return <PaymentForm mode={o.mode} partyId={o.partyId} linkId={o.linkId} crewJobId={o.crewJobId} onClose={close} />
    case 'client': return <PartyForm kind="client" id={o.id} onClose={close} />
    case 'supplier': return <PartyForm kind="supplier" id={o.id} onClose={close} />
    case 'view-movement': return <MovementDetail id={o.id} onClose={close} />
    case 'view-purchase': return <PurchaseDetail id={o.id} onClose={close} />
    case 'view-sale': return <SaleDetail id={o.id} onClose={close} />
    case 'view-client': return <PartyDetail kind="client" id={o.id} onClose={close} />
    case 'view-supplier': return <PartyDetail kind="supplier" id={o.id} onClose={close} />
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
