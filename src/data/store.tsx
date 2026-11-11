/**
 * Store de la preview.
 *
 * IMPORTANTE: en esta etapa los datos viven en el almacenamiento local del
 * navegador (localStorage). No es una base de datos de producción: sirve para
 * que los datos de demostración y los cambios persistan al recargar. La capa
 * `actions` está aislada para reemplazarla luego por llamadas a la API
 * Express + SQLite sin tocar las pantallas.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { CollectionKey, DB, ID, Movement, Settings } from './types'
import { createSeed, DB_VERSION } from './seed'
import { migrate } from './migrate'
import { buildIndex, type Index } from './selectors'
import { todayISO } from '@/lib/format'
import { uid } from '@/lib/utils'

const KEY = 'agromanager:preview-db'

function load(): DB {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as DB
      if (parsed.version === DB_VERSION) return migrate(parsed)
    }
  } catch {
    /* almacenamiento no disponible */
  }
  return migrate(createSeed(todayISO()))
}

type Item<K extends CollectionKey> = DB[K][number]

interface StoreValue {
  db: DB
  idx: Index
  today: string
  savedAt: number | null
  insert: <K extends CollectionKey>(key: K, item: Omit<Item<K>, 'id'> & { id?: ID }) => Item<K>
  update: <K extends CollectionKey>(key: K, id: ID, patch: Partial<Item<K>>) => void
  remove: <K extends CollectionKey>(key: K, id: ID) => void
  /** Aplica varios cambios en una sola transacción. */
  transact: (fn: (draft: DB) => void) => void
  nextNumber: (key: 'movements' | 'purchases' | 'sales') => string
  updateSettings: (patch: Partial<Settings>) => void
  resetDemo: () => void
  /** Vuelve a un estado anterior (para "Deshacer"). */
  restore: (snapshot: DB) => void
  clearAll: () => void
}

const Ctx = createContext<StoreValue | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<DB>(load)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const first = useRef(true)

  useEffect(() => {
    if (first.current) {
      first.current = false
      try { localStorage.setItem(KEY, JSON.stringify(db)) } catch { /* noop */ }
      return
    }
    const t = setTimeout(() => {
      try {
        localStorage.setItem(KEY, JSON.stringify(db))
        setSavedAt(Date.now())
      } catch {
        /* cuota excedida o modo privado */
      }
    }, 150)
    return () => clearTimeout(t)
  }, [db])

  const transact = useCallback((fn: (draft: DB) => void) => {
    setDb((prev) => {
      const draft: DB = structuredClone(prev)
      fn(draft)
      return draft
    })
  }, [])

  const insert = useCallback(<K extends CollectionKey>(key: K, item: Omit<Item<K>, 'id'> & { id?: ID }) => {
    const full = { ...item, id: item.id ?? uid(key.slice(0, 2) + '-') } as Item<K>
    setDb((prev) => ({ ...prev, [key]: [...(prev[key] as Item<K>[]), full] }))
    return full
  }, [])

  const update = useCallback(<K extends CollectionKey>(key: K, id: ID, patch: Partial<Item<K>>) => {
    setDb((prev) => ({ ...prev, [key]: (prev[key] as Item<K>[]).map((x) => (x.id === id ? { ...x, ...patch } : x)) }))
  }, [])

  const remove = useCallback(<K extends CollectionKey>(key: K, id: ID) => {
    setDb((prev) => {
      const next = { ...prev, [key]: (prev[key] as Item<K>[]).filter((x) => x.id !== id) }
      // Transferencias: se eliminan ambos movimientos
      if (key === 'movements') {
        const m = prev.movements.find((x) => x.id === id)
        if (m?.transferId) next.movements = prev.movements.filter((x) => x.transferId !== m.transferId)
      }
      // Borrado en cascada de movimientos vinculados
      if (key === 'purchases' || key === 'sales' || key === 'crewJobs') {
        next.movements = prev.movements.filter((m: Movement) => m.link?.id !== id)
      }
      return next
    })
  }, [])

  const nextNumber = useCallback((key: 'movements' | 'purchases' | 'sales') => {
    const prefix = key === 'movements' ? 'M-' : key === 'purchases' ? 'C-' : 'V-'
    const pad = key === 'movements' ? 5 : 4
    const max = (db[key] as { number: string }[]).reduce((m, x) => Math.max(m, Number(x.number.replace(/\D/g, '')) || 0), 0)
    return `${prefix}${String(max + 1).padStart(pad, '0')}`
  }, [db])

  const updateSettings = useCallback((patch: Partial<Settings>) => setDb((p) => ({ ...p, settings: { ...p.settings, ...patch } })), [])
  const resetDemo = useCallback(() => setDb(migrate(createSeed(todayISO()))), [])
  const restore = useCallback((snapshot: DB) => setDb(snapshot), [])
  const clearAll = useCallback(() => {
    setDb((p) => ({
      ...p, clients: [], suppliers: [], movements: [], purchases: [], sales: [], adjustments: [], harvests: [], crewJobs: [], lots: [], fields: [], invoices: [],
    }))
  }, [])

  const idx = useMemo(() => buildIndex(db), [db])
  const today = todayISO()

  const value = useMemo<StoreValue>(
    () => ({ db, idx, today, savedAt, insert, update, remove, transact, nextNumber, updateSettings, resetDemo, restore, clearAll }),
    [db, idx, today, savedAt, insert, update, remove, transact, nextNumber, updateSettings, resetDemo, restore, clearAll],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useStore fuera de StoreProvider')
  return v
}
