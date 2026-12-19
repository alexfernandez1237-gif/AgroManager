import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { useConfirm, useToast } from '@/components/ui'
import { mvARS } from '@/data/selectors'
import { voidSale } from '@/lib/commercial'
import { money } from '@/lib/format'

/**
 * Anular una venta (único camino, desde el detalle o desde la lista): pide confirmación, deja lo cobrado
 * a cuenta del cliente y, si estaba facturada, avisa que falta la nota de crédito.
 */
export function useVoidSale() {
  const { db, transact } = useStore()
  const { open } = useUI()
  const confirm = useConfirm()
  const toast = useToast()
  return async (saleId: string, beforeOpen?: () => void) => {
    const s = db.sales.find((x) => x.id === saleId)
    if (!s || s.status === 'Anulada') return false
    const party = db.clients.find((c) => c.id === s.clientId)
    const who = party?.name ?? 'el cliente'
    const paid = db.movements.filter((m) => m.type === 'ingreso' && m.link?.kind === 'sale' && m.link.id === s.id && !db.cheques.some((c) => c.movementId === m.id && c.status === 'Rechazado'))
    const paidTotal = paid.reduce((t, m) => t + mvARS(m), 0)
    const ok = await confirm({
      title: `Anular venta ${s.number}`,
      description: paid.length
        ? <>La mercadería vuelve al stock y el saldo del cliente se cancela. Lo ya cobrado (<b>{money(paidTotal)}</b>) queda a cuenta de {who}, como saldo a favor.</>
        : 'La mercadería vuelve al stock y el saldo del cliente se cancela.',
      confirmLabel: 'Anular venta',
      danger: true,
    })
    if (!ok) return false
    transact((d) => { voidSale(d, s.id) })
    toast({ tone: 'success', title: `Venta ${s.number} anulada`, description: paid.length ? `${money(paidTotal)} quedan a cuenta de ${who}.` : undefined })
    // Si estaba facturada, la factura sigue vigente en ARCA hasta que se emita la nota de crédito.
    const billed = db.invoices.find((x) => x.saleId === s.id && !x.asoc && !db.invoices.some((y) => y.asoc?.invoiceId === x.id))
    if (billed) {
      toast({
        tone: 'info', sticky: true, title: 'Falta la nota de crédito',
        description: `La venta tenía la factura ${String(billed.ptoVta).padStart(5, '0')}-${String(billed.numero).padStart(8, '0')}: sigue vigente en ARCA hasta que la anules con una nota de crédito.`,
        action: { label: 'Emitir nota de crédito', run: () => { beforeOpen?.(); setTimeout(() => open({ kind: 'invoice', creditFor: billed.id }), 50) } },
      })
    }
    return true
  }
}
