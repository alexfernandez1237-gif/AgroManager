/**
 * Store de la app.
 *
 * Los datos viven en el navegador: IndexedDB (ver persist.ts), con migraciones
 * versionadas y copias de seguridad automáticas. Todas las acciones (insert,
 * update, remove, transact…) pasan por `commit`, que controla los permisos del
 * usuario activo, anota el cambio en el registro de actividad y avisa a la
 * sincronización (sync-engine.ts) que hay algo para subir.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { CollectionKey, DB, ID, Movement, Settings, User } from './types'
import { fillDefaults, normalize } from './normalize'
import { buildIndex, reopenSales, type Index } from './selectors'
import { addBackup, getBackup, loadDatabase, prepareImport, writeState, type SyncSaved } from './persist'
import { applyRecords, checkChange, diffDB, recordOf, restoreOrder, withLog, type Change } from './sync'
import { canEdit, canWrite as roleCanWrite } from './permissions'
import { useSyncEngine, type SyncActions, type SyncInfo } from './sync-engine'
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
  /** Devuelve los registros que cambiaron (para "Deshacer"). */
  remove: <K extends CollectionKey>(key: K, id: ID) => Change[]
  /** Aplica varios cambios en una sola transacción. Devuelve los registros que cambiaron. */
  transact: (fn: (draft: DB) => void) => Change[]
  nextNumber: (key: 'movements' | 'purchases' | 'sales') => string
  updateSettings: (patch: Partial<Settings>) => void
  resetDemo: () => Promise<void>
  /** Vuelve a un estado anterior (para "Deshacer"). Con `changes`, sólo esos registros (no pisa lo que llegó de otros dispositivos). */
  restore: (snapshot: DB, changes?: Change[]) => void
  clearAll: () => Promise<void>
  /** Reemplaza los datos por una copia (archivo o copia de seguridad), guardando antes los actuales. */
  importData: (raw: unknown, reason: string) => Promise<DB>
  restoreBackup: (id: number) => Promise<DB>
  /** Guarda una copia de seguridad de los datos actuales. */
  backupNow: (reason: string) => Promise<void>
  /** Si está, los datos no se guardan (son de una versión más nueva de la app). */
  readOnly?: string
  saveError: string | null
  /** Quién está usando la app en este dispositivo (con sincronización, el que entró con su contraseña). */
  user: User | undefined
  /** ¿Puede el usuario activo modificar esa tabla? */
  can: (coll: CollectionKey | 'settings') => boolean
  /** false para usuarios de solo lectura. */
  canWrite: boolean
  /** Sin sincronización: elegir qué usuario usa este dispositivo. */
  setDeviceUser: (id: ID) => void
  sync: SyncInfo
}

/** Intento de modificar algo que el usuario activo no puede tocar (se muestra el aviso y no se guarda nada). */
export class PermissionError extends Error {}
const USER_KEY = 'agromanager:user'
const readPref = () => { try { return localStorage.getItem(USER_KEY) } catch { return null } }
/** Sin sincronización: el usuario elegido en este dispositivo, o el primer administrador activo. */
export function localUser(users: User[], pref: string | null): User | undefined {
  return users.find((u) => u.id === pref && u.active) ?? users.find((u) => u.active && u.role === 'Administrador') ?? users.find((u) => u.active) ?? users[0]
}

const Ctx = createContext<(StoreValue & SyncActions) | null>(null)

/** Carga los datos (y migra si hace falta) antes de mostrar la app. */
export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ db: DB; notice?: string; readOnly?: string; sync: SyncSaved | null } | { error: string } | null>(null)
  useEffect(() => {
    let alive = true
    loadDatabase(todayISO())
      .then((r) => alive && setState({ db: r.db, notice: r.notice, readOnly: r.readOnly, sync: r.sync }))
      .catch((e: unknown) => alive && setState({ error: e instanceof Error ? e.message : String(e) }))
    return () => { alive = false }
  }, [])
  if (!state) return <Splash text="Abriendo tus datos…" />
  if ('error' in state) return <Splash text={`No se pudieron abrir los datos: ${state.error}. No se modificó nada; probá recargar la página.`} />
  return <LoadedStore initial={state.db} notice={state.notice} readOnly={state.readOnly} initialSync={state.sync}>{children}</LoadedStore>
}

function Splash({ text }: { text: string }) {
  return <div className="min-h-dvh grid place-items-center bg-canvas text-muted text-[14px] px-6 text-center">{text}</div>
}

function LoadedStore({ initial, notice, readOnly, initialSync, children }: { initial: DB; notice?: string; readOnly?: string; initialSync: SyncSaved | null; children: ReactNode }) {
  const [db, setDb] = useState<DB>(initial)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [banner, setBanner] = useState(notice ?? null)
  const [denied, setDenied] = useState<string | null>(null)
  const latest = useRef(db)
  const dirty = useRef(false)
  const writing = useRef(false)

  /** Reemplaza los datos sin controles (lo que llega del servidor, o al entrar). */
  const put = useCallback((next: DB) => { latest.current = next; setDb(next) }, [])
  const backupNow = useCallback((reason: string) => addBackup(reason, latest.current), [])
  const { sync, schedule, actions } = useSyncEngine({ latest, put, backupNow, initial: initialSync, disabled: !!readOnly })

  // Usuario activo y sus permisos.
  const [pref, setPref] = useState(readPref)
  const user = sync.on ? db.users.find((u) => u.id === sync.userId) : localUser(db.users, pref)
  const role = sync.on ? (user?.active ? user.role : undefined) : (user?.role ?? 'Administrador')
  const who = useRef({ user, role })
  who.current = { user, role }
  const setDeviceUser = useCallback((id: ID) => { try { localStorage.setItem(USER_KEY, id) } catch { /* noop */ } setPref(id) }, [])

  /**
   * Todas las modificaciones pasan por acá: se calcula qué registros cambian, se controla que el usuario pueda
   * tocarlos (si no, se avisa y se corta la acción), se anota en el registro de actividad y se guarda.
   */
  const commit = useCallback((fn: (prev: DB) => DB): Change[] => {
    const prev = latest.current
    const next = reopenSales(prev, fn(prev))
    if (next === prev) return []
    const changes = diffDB(prev, next)
    if (!changes.length) return []
    const no = checkChange(who.current.role, changes, next)
    if (no) { setDenied(no.message); throw new PermissionError(no.message) }
    put(withLog(next, prev, changes, who.current.user, new Date().toISOString()))
    schedule()
    return changes
  }, [put, schedule])

  // Un intento sin permiso corta la acción (no se cierra el formulario ni se muestra "guardado"); no es un error de la app.
  useEffect(() => {
    const onErr = (e: ErrorEvent) => { if (e.error instanceof PermissionError) e.preventDefault() }
    const onRej = (e: PromiseRejectionEvent) => { if (e.reason instanceof PermissionError) e.preventDefault() }
    window.addEventListener('error', onErr)
    window.addEventListener('unhandledrejection', onRej)
    return () => { window.removeEventListener('error', onErr); window.removeEventListener('unhandledrejection', onRej) }
  }, [])
  useEffect(() => {
    if (!denied) return
    const t = setTimeout(() => setDenied(null), 6000)
    return () => clearTimeout(t)
  }, [denied])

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
    return commit((prev) => {
      const draft: DB = structuredClone(prev)
      fn(draft)
      fillDefaults(draft)
      return draft
    })
  }, [commit])

  const insert = useCallback(<K extends CollectionKey>(key: K, item: Omit<Item<K>, 'id'> & { id?: ID }) => {
    const full = { ...item, id: item.id ?? uid(key.slice(0, 2) + '-') } as Item<K>
    commit((prev) => {
      let rec = full
      // Un movimiento siempre está en la moneda de su cuenta.
      if (key === 'movements') rec = { ...full, currency: prev.accounts.find((x) => x.id === (full as unknown as Movement).accountId)?.currency ?? 'ARS' } as Item<K>
      return { ...prev, [key]: [...(prev[key] as Item<K>[]), rec] }
    })
    return full
  }, [commit])

  const update = useCallback(<K extends CollectionKey>(key: K, id: ID, patch: Partial<Item<K>>) => {
    commit((prev) => ({ ...prev, [key]: (prev[key] as Item<K>[]).map((x) => (x.id === id ? { ...x, ...patch } : x)) }))
  }, [commit])

  const remove = useCallback(<K extends CollectionKey>(key: K, id: ID) => {
    return commit((prev) => {
      const next = { ...prev, [key]: (prev[key] as Item<K>[]).filter((x) => x.id !== id) }
      // Transferencias: se eliminan ambos movimientos
      if (key === 'movements') {
        const m = prev.movements.find((x) => x.id === id)
        if (m?.transferId) next.movements = prev.movements.filter((x) => x.transferId !== m.transferId)
        // El cheque de ese cobro o pago, si todavía no se movió, se va con él.
        next.cheques = prev.cheques.filter((c) => !(c.movementId === id && (c.status === 'En cartera' || c.status === 'Emitido')))
      }
      // Borrado en cascada de movimientos vinculados
      if (key === 'purchases' || key === 'sales' || key === 'crewJobs') {
        const gone = new Set(prev.movements.filter((m: Movement) => m.link?.id === id).map((m) => m.id))
        next.movements = prev.movements.filter((m: Movement) => !gone.has(m.id))
        // Los cheques de esos cobros o pagos (todavía en cartera o sin debitar) se van con ellos.
        if (gone.size) next.cheques = prev.cheques.filter((c) => !(c.movementId && gone.has(c.movementId)))
      }
      // Una venta eliminada sale de la carga en la que viajaba.
      if (key === 'sales' && prev.loads.some((l) => l.saleIds.includes(id))) next.loads = prev.loads.map((l) => (l.saleIds.includes(id) ? { ...l, saleIds: l.saleIds.filter((x) => x !== id) } : l))
      return next
    })
  }, [commit])

  const nextNumber = useCallback((key: 'movements' | 'purchases' | 'sales') => {
    const prefix = key === 'movements' ? 'M-' : key === 'purchases' ? 'C-' : 'V-'
    const pad = key === 'movements' ? 5 : 4
    const max = (db[key] as { number: string }[]).reduce((m, x) => Math.max(m, Number(x.number.replace(/\D/g, '')) || 0), 0)
    return `${prefix}${String(max + 1).padStart(pad, '0')}`
  }, [db])

  const updateSettings = useCallback((patch: Partial<Settings>) => commit((p) => ({ ...p, settings: { ...p.settings, ...patch } })), [commit])
  /** Con la sincronización activa no se reemplaza todo de golpe: se borrarían los datos de todos los dispositivos. */
  const notSynced = useCallback((what: string) => {
    if (!sync.on) return
    const msg = `Con la sincronización activa no se puede ${what}: cambiaría los datos de todos los dispositivos. Salí de la sincronización en Configuración → Usuarios primero.`
    setDenied(msg)
    throw new PermissionError(msg)
  }, [sync.on])
  const resetDemo = useCallback(async () => {
    notSynced('restablecer la demostración')
    const { createSeed } = await import('./seed')
    const next = normalize(createSeed(todayISO()))
    const no = checkChange(who.current.role, diffDB(latest.current, next), next)
    if (no) { setDenied(no.message); throw new PermissionError(no.message) }
    await backupNow('Antes de restablecer la demostración')
    put(next)
  }, [backupNow, notSynced, put])
  const restore = useCallback((snapshot: DB, changes?: Change[]) => {
    commit((prev) => {
      if (!changes) return snapshot
      const recs = changes.filter((c) => c.coll !== 'changeLog').map((c) => ({ coll: c.coll, id: c.id, data: recordOf(snapshot, c.coll, c.id) }))
      return restoreOrder(applyRecords(prev, recs), snapshot, recs)
    })
  }, [commit])
  const importData = useCallback(async (raw: unknown, reason: string) => {
    const next = prepareImport(raw) // valida y migra antes de tocar nada
    const no = checkChange(who.current.role, diffDB(latest.current, next), next)
    if (no) { setDenied(no.message); throw new PermissionError(no.message) }
    await backupNow(reason)
    commit(() => next)
    return next
  }, [backupNow, commit])
  const restoreBackup = useCallback(async (id: number) => {
    const b = await getBackup(id)
    if (!b) throw new Error('La copia ya no existe.')
    return importData(b.data, `Antes de restaurar la copia del ${new Date(b.at).toLocaleString('es-AR')}`)
  }, [importData])
  const clearAll = useCallback(async () => {
    notSynced('vaciar los datos')
    if (!roleCanWrite(who.current.role)) { const m = 'Tu usuario es de solo lectura: no puede cargar ni modificar datos.'; setDenied(m); throw new PermissionError(m) }
    await backupNow('Antes de empezar en blanco')
    commit((p) => ({
      ...p, clients: [], suppliers: [], movements: [], purchases: [], sales: [], adjustments: [], harvests: [], crewJobs: [], lots: [], fields: [], invoices: [],
      cheques: [], plots: [], tenancies: [], leases: [], waterRights: [], canonInstallments: [], irrigationTurns: [], inputs: [], inputMoves: [], fieldTasks: [], settlements: [], packRuns: [], loads: [], herdMoves: [], marketPrices: [], changeLog: [],
      fxRates: p.fxRates.filter((r) => !/demo/i.test(r.source ?? '')),
      // Personas, campañas y depósitos de la demo no son del usuario; los saldos iniciales tampoco.
      crews: [], employees: [], campaigns: [],
      locations: [{ id: 'l-galpon', name: 'Galpón', kind: 'Galpón' }],
      accounts: p.accounts.map((a) => ({ ...a, openingBalance: 0 })),
      // Los stocks mínimos de la demo tampoco: si no, arranca con avisos de "stock bajo" de todo.
      products: p.products.map((x) => ({ ...x, minStockKg: 0 })),
      // Usuarios de la demo afuera; el que usa este dispositivo queda como administrador sin nombre (lo pide el asistente).
      users: ((keep) => keep.length ? keep : [{ ...(who.current.user ?? p.users[0]), name: '', email: '', role: 'Administrador' as const, active: true }])(p.users.filter((u) => !/demo/i.test(u.email))),
    }))
  }, [backupNow, commit, notSynced])

  const idx = useMemo(() => buildIndex(db), [db])
  const today = todayISO()

  const can = useCallback((coll: CollectionKey | 'settings') => canEdit(role, coll), [role])
  const canWrite = roleCanWrite(role)
  const value = useMemo<StoreValue & SyncActions>(
    () => ({ db, idx, today, savedAt, insert, update, remove, transact, nextNumber, updateSettings, resetDemo, restore, clearAll, importData, restoreBackup, backupNow, readOnly, saveError, user, can, canWrite, setDeviceUser, sync, ...actions }),
    [db, idx, today, savedAt, insert, update, remove, transact, nextNumber, updateSettings, resetDemo, restore, clearAll, importData, restoreBackup, backupNow, readOnly, saveError, user, can, canWrite, setDeviceUser, sync, actions],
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
      {denied && (
        <div role="alert" className="fixed top-3 left-1/2 -translate-x-1/2 z-[80] w-[min(560px,calc(100%-24px))] rounded-xl bg-negative text-on-brand shadow-lg px-4 py-3 text-[13.5px] flex items-start gap-3">
          <span className="flex-1">{denied}</span>
          <button onClick={() => setDenied(null)} className="underline cursor-pointer shrink-0">Cerrar</button>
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
