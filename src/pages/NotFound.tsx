import { Compass } from 'lucide-react'
import { ButtonLink, EmptyState } from '@/components/ui'

export function NotFound() {
  return (
    <div className="py-24">
      <h1 className="sr-only">Página no encontrada</h1>
      <EmptyState art="search" icon={<Compass />} title="Página no encontrada" description="La sección que buscás no existe o fue movida." action={<ButtonLink to="/" variant="primary">Volver al inicio</ButtonLink>} />
    </div>
  )
}
