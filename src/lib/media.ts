/**
 * Archivos de la preview (fotos de lotes, comprobantes, logo, fotos de perfil).
 *
 * Se guardan en IndexedDB del navegador —no en localStorage— porque admite
 * mucho más espacio. Las imágenes se comprimen antes de guardarse. En la versión
 * de producción esta capa se reemplaza por una subida al servidor.
 */
import { useEffect, useState } from 'react'

/** Tipo de registro al que se adjunta el archivo. */
export type MediaKind =
  | 'lot' | 'movement' | 'purchase' | 'sale' | 'logo' | 'user' | 'crew' | 'field' | 'cheque' | 'client' | 'supplier' | 'invoice'
  | 'lease' | 'water' | 'plot' | 'task' | 'input' | 'harvest' | 'employee' | 'packing' | 'load' | 'herd' | 'campaign'
export interface Media {
  id: string
  kind: MediaKind
  refId: string
  name: string
  mime: string
  caption: string
  date: string
  size: number
  blob: Blob
  thumb: string // dataURL pequeño ('' para PDF)
}

const DB_NAME = 'agromanager-media'
const STORE = 'media'
const EVT = 'agromanager:media-changed'

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      const s = req.result.createObjectStore(STORE, { keyPath: 'id' })
      s.createIndex('ref', ['kind', 'refId'])
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const r = fn(db.transaction(STORE, mode).objectStore(STORE))
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

const notify = () => window.dispatchEvent(new Event(EVT))

export async function listMedia(kind: MediaKind, refId: string): Promise<Media[]> {
  try {
    const all = await tx<Media[]>('readonly', (s) => s.index('ref').getAll([kind, refId]))
    return all.sort((a, b) => b.date.localeCompare(a.date))
  } catch {
    return []
  }
}
export async function putMedia(m: Media) { await tx('readwrite', (s) => s.put(m)); notify() }
export async function deleteMedia(id: string) { await tx('readwrite', (s) => s.delete(id)); notify() }
export async function clearKind(kind: MediaKind, refId: string) {
  for (const m of await listMedia(kind, refId)) await tx('readwrite', (s) => s.delete(m.id))
  notify()
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Imagen inválida')) }
    img.src = url
  })
}
function draw(img: HTMLImageElement, max: number) {
  const r = Math.min(1, max / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * r)
  c.height = Math.round(img.height * r)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c
}

/** Comprime una imagen (máx. 1600 px, JPEG) y genera una miniatura. Los PDF se guardan tal cual. */
export async function fileToMedia(file: File, kind: MediaKind, refId: string, caption = ''): Promise<Media> {
  const id = `md-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  const date = new Date().toISOString()
  if (file.type === 'application/pdf') {
    if (file.size > 8_000_000) throw new Error('El PDF supera los 8 MB')
    return { id, kind, refId, name: file.name, mime: file.type, caption, date, size: file.size, blob: file, thumb: '' }
  }
  if (!file.type.startsWith('image/')) throw new Error('Formato no admitido. Usá una imagen o un PDF.')
  const img = await loadImage(file)
  const big = draw(img, kind === 'logo' || kind === 'user' || kind === 'crew' ? 512 : 1600)
  const blob: Blob = await new Promise((res) => big.toBlob((b) => res(b!), kind === 'logo' ? 'image/png' : 'image/jpeg', 0.82))
  const thumb = draw(img, 320).toDataURL('image/jpeg', 0.7)
  return { id, kind, refId, name: file.name, mime: blob.type, caption, date, size: blob.size, blob, thumb }
}

/** Lista reactiva de archivos de una referencia (se actualiza al agregar o borrar). */
export function useMedia(kind: MediaKind, refId: string | undefined) {
  const [items, setItems] = useState<Media[]>([])
  useEffect(() => {
    if (!refId) { setItems([]); return }
    let alive = true
    const load = () => listMedia(kind, refId).then((x) => alive && setItems(x))
    load()
    window.addEventListener(EVT, load)
    return () => { alive = false; window.removeEventListener(EVT, load) }
  }, [kind, refId])
  return items
}

/** URL de objeto para mostrar un Blob; se libera automáticamente. */
export function useObjectUrl(blob: Blob | undefined) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!blob) { setUrl(undefined); return }
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return url
}
