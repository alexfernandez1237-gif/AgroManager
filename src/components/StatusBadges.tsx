import { Badge } from '@/components/ui'
import type { PayStatus } from '@/data/selectors'
import type { SaleStatus } from '@/data/types'

export function PayBadge({ status }: { status: PayStatus }) {
  const tone = status === 'Pagado' ? 'positive' : status === 'Vencido' ? 'negative' : status === 'Parcial' ? 'warning' : 'neutral'
  return <Badge tone={tone} dot>{status}</Badge>
}
export function SaleStatusBadge({ status }: { status: SaleStatus }) {
  const tone = status === 'Cerrada' ? 'positive' : status === 'Entregada' ? 'info' : status === 'Anulada' ? 'neutral' : 'warning'
  return <Badge tone={tone} dot className={status === 'Anulada' ? 'line-through' : undefined}>{status}</Badge>
}
export function MovementTypeBadge({ type }: { type: 'ingreso' | 'egreso' }) {
  return <Badge tone={type === 'ingreso' ? 'positive' : 'warning'}>{type === 'ingreso' ? 'Ingreso' : 'Egreso'}</Badge>
}
