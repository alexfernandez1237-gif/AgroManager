/**
 * Store de la app.
 *
 * Los datos viven en el navegador: IndexedDB (ver persist.ts), con migraciones
 * versionadas y copias de seguridad automáticas. La capa de acciones (insert,
 * update, remove, transact) está aislada para sumarle más adelante la
 * sincronización con un servidor sin tocar las pantallas.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { CollectionKey, DB, ID, Movement, Settings } from './types'
import { createSeed } from './seed'
import { fillDefaults, normalize } from './normalize'
import { buildIndex, type Index } from './selectors'
import { addBackup, getBackup, loadDatabase, prepareImport, writeState } from './persist'
import { todayISO } from '@/lib/format'
import { uid } from '@/lib/utils'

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
  resetDemo: () => Promise<void>
  /** Vuelve a un estado anterior (para "Deshacer"). */
  restore: (snapshot: DB) => void
  clearAll: () => Promise<void>
  /** Reemplaza los datos por una copia (archivo o copia de seguridad), guardando antes los actuales. */
  importData: (raw: unknown, reason: string) => Promise<DB>
  restoreBackup: (id: number) => Promise<DB>
  /** Guarda una copia de seguridad de los datos actuales. */
  backupNow: (reason: string) => Promise<void>
  /** Si está, los datos no se guardan (son de una versión más nueva de la app). */
  readOnly?: string
  saveError: string | null
}

const Ctx = createContext<StoreValue | null>(null)

/** Carga los datos (y migra si hace falta) antes de mostrar la app. */
export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ db: DB; notice?: string; readOnly?: string } | { error: string } | null>(null)
  useEffect(() => {
    let alive = true
    loadDatabase(todayISO())
      .then((r) => alive && setState({ db: r.db, notice: r.notice, readOnly: r.readOnly }))
      .catch((e: unknown) => alive && setState({ error: e instanceof Error ? e.message : String(e) }))
    return () => { alive = false }
  }, [])
  if (!state) return <Splash text="Abriendo tus datos…" />
  if ('error' in state) return <Splash text={`No se pudieron abrir los datos: ${state.error}. No se modificó nada; probá recargar la página.`} />
  return <LoadedStore initial={state.db} notice={state.notice} readOnly={state.readOnly}>{children}</LoadedStore>
}

function Splash({ text }: { text: string }) {
  return <div className="min-h-dvh grid place-items-center bg-canvas text-muted text-[14px] px-6 text-center">{text}</div>
}

function LoadedStore({ initial, notice, readOnly, children }: { initial: DB; notice?: string; readOnly?: string; children: ReactNode }) {
  const [db, setDb] = useState<DB>(initial)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [banner, setBanner] = useState(notice ?? null)
  const latest = useRef(db)
  const dirty = useRef(false)
  const writing = useRef(false)

  // Guarda en el momento cada cambio. Si llega otro mientras se guarda, al terminar se guarda la última versión.
  const flushRef = useRef<() => void>(() => {})
  flushRef.current = () => {
    if (readOnly || !dirty.current || writing.current) return
    dirty.current = false
    writing.current = true
    writeState(latest.current)
      .then(() => { setSavedAt(Date.now()); setSaveError(null) })
      .catch((e: unknown) => { dirty.current = true; setSaveError(e instanceof Error ? e.message : 'No se pudo guardar') })
      .finally(() => { writing.current = false; if (dirty.current) flushRef.current() })
  }
  const flush = useCallback(() => flushRef.current(), [])

  useEffect(() => {
    latest.current = db
    dirty.current = true
    flush()
  }, [db, flush])

  // Al cerrar o cambiar de pestaña (o bloquear el celular) se guarda en el momento.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') flush() }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', flush)
    return () => { document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', flush) }
  }, [flush])

  const transact = useCallback((fn: (draft: DB) => void) => {
    setDb((prev) => {
      const draft: DB = structuredClone(prev)
      fn(draft)
      fillDefaults(draft)
      return draft
    })
  }, [])

  const insert = useCallback(<K extends CollectionKey>(key: K, item: Omit<Item<K>, 'id'> & { id?: ID }) => {
    const full = { ...item, id: item.id ?? uid(key.slice(0, 2) + '-') } as Item<K>
    setDb((prev) => {
      let rec = full
      // Un movimiento siempre está en la moneda de su cuenta.
      if (key === 'movements') rec = { ...full, currency: prev.accounts.find((x) => x.id === (full as unknown as Movement).accountId)?.currency ?? 'ARS' } as Item<K>
      return { ...prev, [key]: [...(prev[key] as Item<K>[]), rec] }
    })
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
  const backupNow = useCallback((reason: string) => addBackup(reason, latest.current), [])
  const resetDemo = useCallback(async () => {
    await backupNow('Antes de restablecer la demostración')
    setDb(normalize(createSeed(todayISO())))
  }, [backupNow])
  const restore = useCallback((snapshot: DB) => setDb(snapshot), [])
  const importData = useCallback(async (raw: unknown, reason: string) => {
    const next = prepareImport(raw) // valida y migra antes de tocar nada
    await backupNow(reason)
    setDb(next)
    return next
  }, [backupNow])
  const restoreBackup = useCallback(async (id: number) => {
    const b = await getBackup(id)
    if (!b) throw new Error('La copia ya no existe.')
    return importData(b.data, `Antes de restaurar la copia del ${new Date(b.at).toLocaleString('es-AR')}`)
  }, [importData])
  const clearAll = useCallback(async () => {
    await backupNow('Antes de empezar en blanco')
    setDb((p) => ({
      ...p, clients: [], suppliers: [], movements: [], purchases: [], sales: [], adjustments: [], harvests: [], crewJobs: [], lots: [], fields: [], invoices: [],
      cheques: [], plots: [], tenancies: [], leases: [], waterRights: [], canonInstallments: [], irrigationTurns: [], inputs: [], inputMoves: [], fieldTasks: [], settlements: [], packRuns: [], loads: [], herdMoves: [], marketPrices: [],
      fxRates: p.fxRates.filter((r) => !/demo/i.test(r.source ?? '')),
    }))
  }, [])

  const idx = useMemo(() => buildIndex(db), [db])
  const today = todayISO()

  const value = useMemo<StoreValue>(
    () => ({ db, idx, today, savedAt, insert, update, remove, transact, nextNumber, updateSettings, resetDemo, restore, clearAll, importData, restoreBackup, backupNow, readOnly, saveError }),
    [db, idx, today, savedAt, insert, update, remove, transact, nextNumber, updateSettings, resetDemo, restore, clearAll, importData, restoreBackup, backupNow, readOnly, saveError],
  )
  const warn = readOnly ?? (saveError ? `No se pudieron guardar los últimos cambios (${saveError}). No cierres la página y descargá una copia desde Configuración.` : null) ?? banner
  return (
    <Ctx.Provider value={value}>
      {warn && (
        <div role="status" className={`fixed top-0 inset-x-0 z-[70] px-4 py-2 text-[13px] flex items-center gap-3 justify-center ${readOnly || saveError ? 'bg-negative text-on-brand' : 'bg-brand-600 text-on-brand'}`}>
          <span>{warn}</span>
          {!readOnly && !saveError && <button onClick={() => setBanner(null)} className="underline cursor-pointer shrink-0">Entendido</button>}
        </div>
      )}
      {children}
    </Ctx.Provider>
  )
}

export function useStore() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useStore fuera de StoreProvider')
  return v
}
