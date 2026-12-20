import { useMemo } from 'react'
import { useStore } from '@/data/store'
import { crewJobBalance, pendingConsignment, settlementBalance, purchaseBalance, saleBalance, stockByProduct, stockLevels } from '@/data/selectors'
import { allDues } from '@/lib/dues'
import { diffDays } from '@/lib/format'

export interface NavBadge { count: number; tone: 'negative' | 'warning' | 'neutral'; title: string }

/** Contadores de pendientes reales para la navegación. */
export function useNavBadges(): Record<string, NavBadge | undefined> {
  const { db, idx, today } = useStore()
  return useMemo(() => {
    const overdueClients = new Set(db.sales.filter((s) => s.dueDate < today && !pendingConsignment(s) && saleBalance(s, idx) > 0).map((s) => s.clientId)).size
    const overdueSuppliers = new Set(db.purchases.filter((p) => p.dueDate < today && purchaseBalance(p, idx) > 0).map((p) => p.supplierId)).size
    const pendingDelivery = db.sales.filter((s) => s.status === 'Pendiente de entrega').length
    const byProd = stockByProduct(stockLevels(db))
    const low = db.products.filter((p) => (byProd.get(p.id) ?? 0) < p.minStockKg).length
    const crew = db.crewJobs.filter((j) => crewJobBalance(j, idx) > 0).length + db.settlements.filter((x) => settlementBalance(x, idx) > 0).length
    const week = allDues(db, idx, today).filter((d) => !d.overdue && d.dueDate >= today && diffDays(d.dueDate, today) <= 7).length
    const mk = (count: number, tone: NavBadge['tone'], title: string) => (count ? { count, tone, title } : undefined)
    return {
      '/agenda': mk(week, 'neutral', 'Vencimientos en los próximos 7 días'),
      '/ventas': mk(pendingDelivery, 'warning', 'Ventas pendientes de entrega'),
      '/clientes': mk(overdueClients, 'negative', 'Clientes con saldo vencido'),
      '/proveedores': mk(overdueSuppliers, 'negative', 'Proveedores con pagos vencidos'),
      '/stock': mk(low, 'warning', 'Productos bajo el stock mínimo'),
      '/produccion/cuadrillas': mk(crew, 'neutral', 'Trabajos sin pagar'),
    }
  }, [db, idx, today])
}
