import { useStore } from '@/data/store'
import { useToast } from '@/components/ui'
import type { CollectionKey, ID } from '@/data/types'

/** Elimina un registro y ofrece "Deshacer" en el aviso durante unos segundos. */
export function useUndoableRemove() {
  const { db, remove, restore } = useStore()
  const toast = useToast()
  return (key: CollectionKey, id: ID, title: string, description?: string) => {
    const snapshot = db
    const changes = remove(key, id)
    toast({ tone: 'success', title, description, action: { label: 'Deshacer', run: () => { restore(snapshot, changes); toast({ tone: 'info', title: 'Se restauró el registro' }) } } })
  }
}

/** Aplica un borrado compuesto (varias colecciones) en una transacción y ofrece "Deshacer". */
export function useUndoableTransact() {
  const { db, transact, restore } = useStore()
  const toast = useToast()
  return (fn: Parameters<typeof transact>[0], title: string, description?: string) => {
    const snapshot = db
    const changes = transact(fn)
    toast({ tone: 'success', title, description, action: { label: 'Deshacer', run: () => { restore(snapshot, changes); toast({ tone: 'info', title: 'Se restauró el registro' }) } } })
  }
}
