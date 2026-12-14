import { useCallback } from 'react'
import { useStore } from '@/data/store'
import { accountBalance } from '@/data/selectors'
import { formatMoney } from '@/lib/currency'
import { useConfirm } from '@/components/ui'

/**
 * Antes de sacar plata de una cuenta: si queda en negativo, pide confirmación.
 * Casi siempre es la cuenta equivocada o falta registrar un ingreso.
 * `back` es lo que ya estaba descontado por el registro que se está editando.
 */
export function useOverdraftGuard() {
  const { db } = useStore()
  const confirm = useConfirm()
  return useCallback(async (accountId: string, amount: number, back = 0): Promise<boolean> => {
    const acc = db.accounts.find((a) => a.id === accountId)
    if (!acc || !(amount > 0)) return true
    const available = accountBalance(db, accountId) + back
    if (amount <= available + 0.5) return true
    const cur = acc.currency ?? 'ARS'
    return confirm({
      title: `${acc.name} queda en negativo`,
      description: `Tiene ${formatMoney(available, cur)} y salen ${formatMoney(amount, cur)}: quedaría en ${formatMoney(available - amount, cur)}. Revisá que sea la cuenta correcta o si falta registrar un ingreso.`,
      confirmLabel: 'Registrar igual',
    })
  }, [db, confirm])
}
