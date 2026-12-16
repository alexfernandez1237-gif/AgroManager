import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { MessageCircle, Printer } from 'lucide-react'
import { Button, Modal } from '@/components/ui'
import { printDocument, shareWhatsApp } from '@/lib/print'

const DOC_WIDTH = 680

/** Vista previa de un documento imprimible con acciones de imprimir/PDF y compartir por WhatsApp. */
export function DocModal({ title, description, fileName, whatsapp, phone, icon, extra, onClose, children }: {
  title: ReactNode; description?: ReactNode; fileName: string; whatsapp?: string; phone?: string; icon?: ReactNode; extra?: ReactNode; onClose: () => void; children: ReactNode
}) {
  // En el celular la hoja (680 px) se muestra a escala para leerla entera sin deslizar de costado.
  // Es sólo la vista previa: al imprimir vuelve a tamaño real (ver .doc-fit en index.css).
  const box = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => { const cs = getComputedStyle(el); const w = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); setZoom(Math.min(1, Math.max(0.4, w / DOC_WIDTH))) }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      icon={icon}
      title={title}
      description={description}
      footer={
        <>
          {extra}
          <span className="flex-1" />
          {whatsapp && <Button icon={<MessageCircle className="size-4" />} onClick={() => shareWhatsApp(whatsapp, phone)}>Enviar por WhatsApp</Button>}
          <Button variant="primary" icon={<Printer className="size-4" />} onClick={() => printDocument(fileName)}>Imprimir o guardar PDF</Button>
        </>
      }
    >
      <div ref={box} className="bg-subtle -mx-5 sm:-mx-6 -my-5 px-3 sm:px-6 py-6 overflow-x-auto">
        <div className="doc-fit" style={zoom < 1 ? { zoom } : undefined}>
          <div className="print-target min-w-[680px]">{children}</div>
        </div>
      </div>
    </Modal>
  )
}
