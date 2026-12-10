import type { ReactNode } from 'react'
import { MessageCircle, Printer } from 'lucide-react'
import { Button, Modal } from '@/components/ui'
import { printDocument, shareWhatsApp } from '@/lib/print'

/** Vista previa de un documento imprimible con acciones de imprimir/PDF y compartir por WhatsApp. */
export function DocModal({ title, description, fileName, whatsapp, phone, icon, extra, onClose, children }: {
  title: ReactNode; description?: ReactNode; fileName: string; whatsapp?: string; phone?: string; icon?: ReactNode; extra?: ReactNode; onClose: () => void; children: ReactNode
}) {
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
      <div className="bg-subtle -mx-5 sm:-mx-6 -my-5 px-3 sm:px-6 py-6 overflow-x-auto">
        <div className="print-target min-w-[680px]">{children}</div>
      </div>
    </Modal>
  )
}
