import { Link } from 'react-router-dom'
import { Compass } from 'lucide-react'
import { Button, EmptyState } from '@/components/ui'

export function NotFound() {
  return (
    <div className="py-24">
      <EmptyState art="search" icon={<Compass />} title="Página no encontrada" description="La sección que buscás no existe o fue movida." action={<Link to="/"><Button variant="primary">Volver al dashboard</Button></Link>} />
    </div>
  )
}
