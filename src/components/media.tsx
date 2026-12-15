import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Camera, ChevronLeft, ChevronRight, Download, FileText, ImagePlus, Trash2, X } from 'lucide-react'
import { deleteMedia, fileToMedia, putMedia, useMedia, useObjectUrl, type Media, type MediaKind } from '@/lib/media'
import { Avatar, Button, useConfirm, useToast } from '@/components/ui'
import { plural } from '@/lib/format'
import { cn } from '@/lib/utils'

/** Botón que abre el selector de archivos (o la cámara en el celular) y guarda los archivos. */
export function UploadButton({ kind, refId, label = 'Agregar fotos', accept = 'image/*', multiple = true, capture, onDone, variant = 'secondary', size = 'sm', icon, replace }: {
  kind: MediaKind; refId: string; label?: string; accept?: string; multiple?: boolean; capture?: boolean; onDone?: (m: Media[]) => void
  variant?: 'secondary' | 'primary' | 'ghost'; size?: 'sm' | 'md'; icon?: ReactNode; replace?: Media[]
}) {
  const input = useRef<HTMLInputElement>(null)
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    const done: Media[] = []
    try {
      for (const r of replace ?? []) await deleteMedia(r.id)
      for (const f of Array.from(files)) {
        const m = await fileToMedia(f, kind, refId)
        await putMedia(m)
        done.push(m)
      }
      toast({ tone: 'success', title: done.length > 1 ? `${plural(done.length, 'archivo', 'archivos')} guardados` : 'Archivo guardado', description: 'Se guardan en este navegador (demo).' })
      onDone?.(done)
    } catch (e) {
      toast({ tone: 'error', title: 'No se pudo guardar el archivo', description: e instanceof Error ? e.message : undefined })
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }
  return (
    <>
      <input ref={input} type="file" accept={accept} multiple={multiple} capture={capture ? 'environment' : undefined} className="hidden" onChange={(e) => onFiles(e.target.files)} />
      <Button size={size} variant={variant} disabled={busy} icon={icon ?? (capture ? <Camera className="size-3.5" /> : <ImagePlus className="size-3.5" />)} onClick={() => input.current?.click()}>
        {busy ? 'Guardando…' : label}
      </Button>
    </>
  )
}

function Thumb({ m, onClick, className }: { m: Media; onClick: () => void; className?: string }) {
  return (
    <button type="button" onClick={onClick} className={cn('group relative overflow-hidden rounded-xl bg-subtle border border-line cursor-pointer', className)} title={m.caption || m.name}>
      {m.thumb ? (
        <img src={m.thumb} alt={m.caption || m.name} className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105" />
      ) : (
        <span className="w-full h-full grid place-items-center text-negative"><span className="flex flex-col items-center gap-1"><FileText className="size-6" /><span className="text-[10.5px] text-muted px-1 truncate max-w-full">{m.name}</span></span></span>
      )}
      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent px-2 py-1 text-[10.5px] text-white/90 text-left opacity-0 group-hover:opacity-100 transition-opacity">
        {new Date(m.date).toLocaleDateString('es-AR')}
      </span>
    </button>
  )
}

/** Visor de imágenes a pantalla completa con navegación. */
export function Lightbox({ items, index, onClose, onDelete }: { items: Media[]; index: number; onClose: () => void; onDelete?: (m: Media) => void }) {
  const [i, setI] = useState(index)
  const m = items[i]
  const url = useObjectUrl(m?.blob)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') setI((x) => Math.min(items.length - 1, x + 1))
      if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [items.length, onClose])
  if (!m) return null
  return createPortal(
    <div data-layer className="fixed inset-0 z-[70] bg-[#0b0e0c]/92 backdrop-blur-sm flex flex-col animate-fade-in" onClick={onClose}>
      <div className="flex items-center gap-3 px-4 py-3 text-white/90" onClick={(e) => e.stopPropagation()}>
        <div className="flex-1 min-w-0">
          <div className="text-[13.5px] font-medium truncate">{m.caption || m.name}</div>
          <div className="text-[12px] text-white/60">{new Date(m.date).toLocaleString('es-AR')} · {(m.size / 1024).toFixed(0)} KB · {i + 1} de {items.length}</div>
        </div>
        {url && <a href={url} download={m.name} className="p-2 rounded-xl hover:bg-white/10" aria-label="Descargar"><Download className="size-5" /></a>}
        {onDelete && <button onClick={() => onDelete(m)} className="p-2 rounded-xl hover:bg-white/10 cursor-pointer" aria-label="Eliminar"><Trash2 className="size-5" /></button>}
        <button onClick={onClose} className="p-2 rounded-xl hover:bg-white/10 cursor-pointer" aria-label="Cerrar"><X className="size-5" /></button>
      </div>
      <div className="flex-1 min-h-0 flex items-center justify-center px-14 pb-6 relative" onClick={(e) => e.stopPropagation()}>
        {i > 0 && <button onClick={() => setI(i - 1)} className="absolute left-3 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer" aria-label="Anterior"><ChevronLeft className="size-6" /></button>}
        {url && (m.mime === 'application/pdf'
          ? <iframe src={url} title={m.name} className="w-full h-full max-w-4xl rounded-xl bg-white" />
          : <img src={url} alt={m.caption || m.name} className="max-w-full max-h-full object-contain rounded-xl shadow-modal animate-pop-in" />)}
        {i < items.length - 1 && <button onClick={() => setI(i + 1)} className="absolute right-3 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer" aria-label="Siguiente"><ChevronRight className="size-6" /></button>}
      </div>
    </div>,
    document.body,
  )
}

/** Galería de fotos/archivos de un registro (lote, movimiento, operación…). */
export function MediaGallery({ kind, refId, title = 'Fotos', hint, accept = 'image/*', cols = 4, emptyText = 'Todavía no hay fotos.' }: {
  kind: MediaKind; refId: string; title?: string; hint?: string; accept?: string; cols?: 3 | 4 | 6; emptyText?: string
}) {
  const items = useMedia(kind, refId)
  const [open, setOpen] = useState<number | null>(null)
  const confirm = useConfirm()
  const toast = useToast()
  const del = async (m: Media) => {
    if (await confirm({ title: 'Eliminar archivo', description: <>Se eliminará <b>{m.name}</b>.</>, danger: true, confirmLabel: 'Eliminar' })) {
      await deleteMedia(m.id)
      setOpen(null)
      toast({ tone: 'success', title: 'Archivo eliminado' })
    }
  }
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-2 mb-2">
        <div className="min-w-0 flex-1 basis-[160px]">
          <div className="text-[13px] font-semibold text-ink">{title}{items.length > 0 && <span className="text-faint font-normal"> · {items.length}</span>}</div>
          {hint && <div className="text-[12px] text-muted">{hint}</div>}
        </div>
        <div className="flex gap-1.5 shrink-0">
          <UploadButton kind={kind} refId={refId} accept={accept} label="Subir" />
          <span className="sm:hidden"><UploadButton kind={kind} refId={refId} accept="image/*" capture label="Cámara" /></span>
        </div>
      </div>
      {items.length ? (
        <div className={cn('grid gap-2', cols === 3 ? 'grid-cols-3' : cols === 6 ? 'grid-cols-3 sm:grid-cols-6' : 'grid-cols-3 sm:grid-cols-4')}>
          {items.map((m, i) => <Thumb key={m.id} m={m} onClick={() => setOpen(i)} className="aspect-square" />)}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-line-strong/80 py-5 text-center text-[12.5px] text-muted">{emptyText}</div>
      )}
      {open !== null && <Lightbox items={items} index={open} onClose={() => setOpen(null)} onDelete={del} />}
    </div>
  )
}

/** Primera foto de un registro como portada (o nada si no hay). */
export function MediaCover({ kind, refId, className, children }: { kind: MediaKind; refId: string; className?: string; children?: ReactNode }) {
  const items = useMedia(kind, refId)
  const m = items.find((x) => x.thumb)
  if (!m) return null
  return (
    <div className={cn('relative overflow-hidden', className)}>
      <img src={m.thumb} alt={m.caption || 'Foto'} className="w-full h-full object-cover" />
      {children}
    </div>
  )
}

/** Avatar con foto si existe; si no, iniciales. */
export function MediaAvatar({ kind, refId, name, className }: { kind: MediaKind; refId: string; name: string; className?: string }) {
  const items = useMedia(kind, refId)
  const m = items[0]
  if (m?.thumb) return <img src={m.thumb} alt={name} className={cn('size-8 rounded-xl object-cover shrink-0', className)} />
  return <Avatar name={name} className={className} />
}

/** Bloque para cargar o cambiar una foto única (logo, foto de perfil). */
export function SinglePhoto({ kind, refId, name, label = 'Cambiar foto', className }: { kind: MediaKind; refId: string; name: string; label?: string; className?: string }) {
  const items = useMedia(kind, refId)
  return (
    <div className="flex items-center gap-3">
      <MediaAvatar kind={kind} refId={refId} name={name} className={cn('size-14 rounded-2xl text-[17px]', className)} />
      <div className="flex flex-wrap gap-1.5">
        <UploadButton kind={kind} refId={refId} multiple={false} label={items.length ? label : 'Subir imagen'} replace={items} />
        {items.length > 0 && <Button size="sm" variant="ghost" onClick={() => items.forEach((m) => deleteMedia(m.id))}>Quitar</Button>}
      </div>
    </div>
  )
}
