import { lazy, Suspense, useEffect, type ComponentType } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUI, type Overlay } from './ui-state'
import { useStore } from '@/data/store'
import { RefreshCw, TriangleAlert } from 'lucide-react'
import { Button, Modal } from '@/components/ui'
import { ErrorBoundary, chunkMessage, isChunkError } from '@/components/ErrorBoundary'

// Carga diferida: cada formulario se descarga la primera vez que se abre, no al entrar a la app.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const lz = <M extends Record<string, any>, K extends keyof M>(loader: () => Promise<M>, name: K) =>
  lazy(() => loader().then((m) => ({ default: m[name] as ComponentType<Parameters<M[K]>[0]> }))) as unknown as M[K]

const MovementForm = lz(() => import('@/components/forms/MovementForm'), 'MovementForm')
const TransferForm = lz(() => import('@/components/forms/TransferForm'), 'TransferForm')
const InvoiceForm = lz(() => import('@/components/forms/InvoiceForm'), 'InvoiceForm')
const InvoiceView = lz(() => import('@/components/docs/InvoiceView'), 'InvoiceView')
const DocView = lz(() => import('@/components/docs/DocViews'), 'DocView')
const CrewJobForm = lz(() => import('@/components/forms/production'), 'CrewJobForm')
const HarvestForm = lz(() => import('@/components/forms/production'), 'HarvestForm')
const TaskForm = lz(() => import('@/components/forms/fieldwork'), 'TaskForm')
const PurchaseForm = lz(() => import('@/components/forms/PurchaseForm'), 'PurchaseForm')
const SaleForm = lz(() => import('@/components/forms/SaleForm'), 'SaleForm')
const PaymentForm = lz(() => import('@/components/forms/PaymentForm'), 'PaymentForm')
const PartyForm = lz(() => import('@/components/forms/PartyForm'), 'PartyForm')
const ConsignmentForm = lz(() => import('@/components/forms/commercial'), 'ConsignmentForm')
const PackRunDetail = lz(() => import('@/components/forms/packing'), 'PackRunDetail')
const PackRunForm = lz(() => import('@/components/forms/packing'), 'PackRunForm')
const LoadDetail = lz(() => import('@/components/forms/logistics'), 'LoadDetail')
const LoadForm = lz(() => import('@/components/forms/logistics'), 'LoadForm')
const HerdMoveForm = lz(() => import('@/components/forms/herd'), 'HerdMoveForm')
const PriceForm = lz(() => import('@/components/forms/prices'), 'PriceForm')
const StockAdjustForm = lz(() => import('@/components/forms/StockAdjustForm'), 'StockAdjustForm')
const MovementDetail = lz(() => import('@/components/details'), 'MovementDetail')
const PurchaseDetail = lz(() => import('@/components/details'), 'PurchaseDetail')
const SaleDetail = lz(() => import('@/components/details'), 'SaleDetail')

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
    case 'task': return <TaskForm id={o.id} lotId={o.lotId} contractorId={o.contractorId} onClose={close} />
    case 'crewJob': return <CrewJobForm onClose={close} />
    case 'packRun': return <PackRunForm id={o.id} onClose={close} />
    case 'view-packRun': return <PackRunDetail id={o.id} onClose={close} />
    case 'load': return <LoadForm id={o.id} saleIds={o.saleIds} onClose={close} />
    case 'view-load': return <LoadDetail id={o.id} onClose={close} />
    case 'herd': return <HerdMoveForm id={o.id} kind={o.move} onClose={close} />
    case 'price': return <PriceForm group={o.group} onClose={close} />
    case 'stockAdjust': return <StockAdjustForm productId={o.productId} locationId={o.locationId} kg={o.kg} direction={o.direction} reason={o.reason} onClose={close} />
    case 'doc': return <DocView doc={o.doc} id={o.id} onClose={close} />
  }
}

/** Si un formulario falla (o no se pudo descargar), se avisa en el mismo lugar y se puede cerrar. */
function OverlayError({ error, onClose }: { error: Error; onClose: () => void }) {
  const chunk = isChunkError(error)
  const cm = chunkMessage()
  return (
    <Modal open onClose={onClose} size="sm" icon={<TriangleAlert className="size-4.5" />}
      title={chunk ? cm.title : 'No se pudo abrir'}
      description={chunk ? cm.text : 'Tus datos están guardados. Cerrá y probá de nuevo.'}
      footer={<>
        <Button onClick={onClose}>Cerrar</Button>
        {chunk && <Button variant="primary" icon={<RefreshCw className="size-4" />} onClick={() => location.reload()}>Recargar</Button>}
      </>}>
      {!chunk && <p className="text-[12px] text-faint break-words font-mono">{error.message}</p>}
    </Modal>
  )
}

/** Renderiza la pila de modales/paneles abiertos (el último queda arriba). */
export function OverlayHost() {
  const { overlays, close } = useUI()
  return (
    <>
      {overlays.map((o, i) => (
        <div key={`${i}-${o.kind}-${'id' in o ? o.id : ''}`}>
          <ErrorBoundary fallback={(error) => <OverlayError error={error} onClose={i === overlays.length - 1 ? close : () => {}} />}>
            <Suspense fallback={null}>{render(o, i === overlays.length - 1 ? close : () => {})}</Suspense>
          </ErrorBoundary>
        </div>
      ))}
    </>
  )
}
