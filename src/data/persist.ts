/**
 * Guardado de los datos en el navegador.
 *
 * - Los datos se guardan en IndexedDB (base "agromanager-data"), que admite
 *   mucho más espacio que localStorage (~5 MB). Si IndexedDB no está disponible
 *   (modo privado de algunos navegadores) se usa localStorage como respaldo.
 * - Antes de cualquier cambio de versión, restauración o borrado masivo se
 *   guarda una copia de seguridad automática (se conservan las últimas 20).
 * - Los datos que versiones anteriores de la app dejaron en localStorage se
 *   pasan a IndexedDB la primera vez, con su copia de seguridad.
 */
import type { DB } from './types'
import { normalize } from './normalize'
import { CURRENT_VERSION, MIN_VERSION, MigrationError, asDB, looksLikeData, migrateTo, type RawData } from './migrations'

/** Clave que usaban las versiones anteriores (localStorage). */
export const LEGACY_KEY = 'agromanager:preview-db'
const IDB_NAME = 'agromanager-data'
const STATE = 'state'
const BACKUPS = 'backups'
const MAX_BACKUPS = 20

export interface Backup { id: number; at: string; version: number; reason: string; size: number; data: RawData }
export type BackupInfo = Omit<Backup, 'data'>

// ───────────────────────── Decisión pura: qué hacer con lo que había guardado ─────────────────────────
export interface Prepared {
  db: DB
  /** Copia a guardar antes de reemplazar los datos (motivo + datos originales). */
  backup?: { reason: string; data: RawData }
  /** Aviso para mostrar a la persona. */
  notice?: string
  /** Si está, los datos NO se deben sobrescribir (p. ej. son de una versión más nueva). */
  readOnly?: string
}

/** El generador de la demostración: se pasa aparte para no cargarlo cuando hay datos (es grande y casi nunca hace falta). */
export type SeedFactory = (today: string) => DB

/** ¿Hay que generar la demostración? (no hay datos, son ilegibles o de una versión que ya no se puede actualizar) */
export function needsSeed(raw: unknown): boolean {
  return raw === null || raw === undefined || !looksLikeData(raw) || raw.version < MIN_VERSION
}

export function prepareLoaded(raw: unknown, today: string, seed?: SeedFactory): Prepared {
  const createSeed = (t: string) => {
    if (!seed) throw new Error('Falta el generador de la demostración')
    return seed(t)
  }
  if (raw === null || raw === undefined) return { db: normalize(createSeed(today)) }
  if (!looksLikeData(raw)) {
    return { db: normalize(createSeed(today)), backup: { reason: 'Datos ilegibles encontrados al abrir la app', data: raw as RawData }, notice: 'Los datos guardados no se pudieron leer. Se guardó una copia de seguridad y se cargó la demostración.' }
  }
  if (raw.version > CURRENT_VERSION) {
    return { db: asDB(raw), readOnly: `Estos datos fueron guardados por una versión más nueva de la app (versión de datos ${raw.version}). Recargá la página para actualizarla; mientras tanto no se guardan cambios para no dañarlos.` }
  }
  if (raw.version < MIN_VERSION) {
    return { db: normalize(createSeed(today)), backup: { reason: `Datos de la versión ${raw.version}, demasiado vieja para actualizar`, data: raw }, notice: 'Los datos guardados eran de una versión muy vieja. Se guardó una copia de seguridad y se cargó la demostración.' }
  }
  if (raw.version < CURRENT_VERSION) {
    const { data, applied } = migrateTo(raw, CURRENT_VERSION)
    return { db: normalize(asDB(data)), backup: { reason: `Antes de actualizar los datos de la versión ${raw.version} a la ${CURRENT_VERSION}`, data: raw }, notice: `Se actualizaron los datos a la versión ${CURRENT_VERSION} (${applied.length} paso${applied.length === 1 ? '' : 's'}). Hay una copia de seguridad de cómo estaban en Configuración.` }
  }
  return { db: normalize(asDB(raw)) }
}

/** Prepara datos importados (archivo de copia o copia de seguridad) para usarlos en esta versión. */
export function prepareImport(raw: unknown): DB {
  if (!looksLikeData(raw)) throw new MigrationError('No es una copia de seguridad de AgroManager.')
  const { data } = migrateTo(raw, CURRENT_VERSION)
  return normalize(asDB(data))
}

// ───────────────────────── IndexedDB ─────────────────────────
let dbPromise: Promise<IDBDatabase> | null = null
function openIDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB no disponible'))
    const req = indexedDB.open(IDB_NAME, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STATE)
      req.result.createObjectStore(BACKUPS, { keyPath: 'id', autoIncrement: true })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  dbPromise.catch(() => { dbPromise = null })
  return dbPromise
}
function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openIDB().then((db) => new Promise<T>((resolve, reject) => {
    const t = db.transaction(store, mode)
    const r = fn(t.objectStore(store))
    t.oncomplete = () => resolve(r.result)
    t.onerror = () => reject(t.error ?? r.error)
    t.onabort = () => reject(t.error ?? new Error('Transacción cancelada'))
  }))
}

let useFallback = false
async function readState(): Promise<unknown> {
  try { return (await run(STATE, 'readonly', (s) => s.get('db'))) ?? null } catch { useFallback = true; return readLegacy() }
}
function readLegacy(): unknown {
  try { const t = localStorage.getItem(LEGACY_KEY); return t ? JSON.parse(t) : null } catch { return null }
}

/** Guarda los datos actuales. */
export async function writeState(db: DB): Promise<void> {
  if (useFallback) { localStorage.setItem(LEGACY_KEY, JSON.stringify(db)); return }
  await run(STATE, 'readwrite', (s) => s.put(db, 'db'))
}

export async function addBackup(reason: string, data: unknown): Promise<void> {
  if (useFallback) return
  const json = JSON.stringify(data)
  const version = (data as RawData)?.version ?? 0
  await run(BACKUPS, 'readwrite', (s) => s.add({ at: new Date().toISOString(), version, reason, size: json.length, data: JSON.parse(json) }))
  // Conservar sólo las últimas copias
  const keys = (await run(BACKUPS, 'readonly', (s) => s.getAllKeys())) as number[]
  const old = keys.sort((a, b) => a - b).slice(0, Math.max(0, keys.length - MAX_BACKUPS))
  for (const k of old) await run(BACKUPS, 'readwrite', (s) => s.delete(k))
}

export async function listBackups(): Promise<BackupInfo[]> {
  if (useFallback) return []
  const all = (await run(BACKUPS, 'readonly', (s) => s.getAll())) as Backup[]
  return all.map(({ data: _d, ...info }) => info).sort((a, b) => b.id - a.id)
}
export async function getBackup(id: number): Promise<Backup | undefined> {
  return (await run(BACKUPS, 'readonly', (s) => s.get(id))) as Backup | undefined
}
export const backupsAvailable = () => !useFallback

/**
 * Carga los datos al abrir la app: lee IndexedDB (o los datos viejos de
 * localStorage), migra si hace falta guardando antes una copia, y deja todo en
 * IndexedDB. Nunca sobrescribe datos que no pudo interpretar sin copiarlos antes.
 */
export async function loadDatabase(today: string): Promise<Prepared & { migratedFromLegacy: boolean; sync: SyncSaved | null }> {
  let raw = await readState()
  let fromLegacy = false
  if (raw === null && !useFallback) {
    const legacy = readLegacy()
    if (legacy) { raw = legacy; fromLegacy = true }
  }
  // La demostración se descarga sólo si hace falta generarla.
  const seed = needsSeed(raw) ? (await import('./seed')).createSeed : undefined
  const prep = prepareLoaded(raw, today, seed)
  if (prep.backup) await addBackup(prep.backup.reason, prep.backup.data).catch(() => {})
  if (fromLegacy && !prep.readOnly) {
    if (!prep.backup) await addBackup('Datos del navegador antes de pasar a IndexedDB', raw).catch(() => {})
    await writeState(prep.db)
    // Sólo se borra la copia vieja cuando se comprobó que IndexedDB la tiene.
    const check = await readState()
    if (looksLikeData(check)) { try { localStorage.removeItem(LEGACY_KEY) } catch { /* noop */ } }
  } else if (prep.backup && !prep.readOnly) {
    await writeState(prep.db)
  }
  return { ...prep, migratedFromLegacy: fromLegacy, sync: prep.readOnly ? null : await readSync() }
}

// ───────────────────────── Estado de la sincronización ─────────────────────────
/**
 * Datos de la conexión con el servidor de sincronización de este dispositivo. `base` es cómo estaban los datos
 * en el servidor la última vez: lo que cambió desde ahí es lo que falta subir.
 */
export interface SyncSaved { url: string; token: string; userId: string; userName: string; rev: number; base: DB; lastSync: string | null }
const SYNC_KEY = 'sync'
const SYNC_LEGACY = 'agromanager:sync'

export async function readSync(): Promise<SyncSaved | null> {
  try {
    if (useFallback) { const t = localStorage.getItem(SYNC_LEGACY); return t ? JSON.parse(t) as SyncSaved : null }
    return ((await run(STATE, 'readonly', (s) => s.get(SYNC_KEY))) as SyncSaved | undefined) ?? null
  } catch { return null }
}
export async function writeSync(s: SyncSaved | null): Promise<void> {
  if (useFallback) { if (s) localStorage.setItem(SYNC_LEGACY, JSON.stringify(s)); else localStorage.removeItem(SYNC_LEGACY); return }
  if (s) await run(STATE, 'readwrite', (st) => st.put(s, SYNC_KEY))
  else await run(STATE, 'readwrite', (st) => st.delete(SYNC_KEY))
}
