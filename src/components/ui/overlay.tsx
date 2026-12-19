import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Comportamiento común de los paneles (modal, panel lateral): bloquea el scroll de fondo,
 * cierra con Escape (sólo la capa de arriba), lleva el foco adentro, lo mantiene adentro con Tab
 * y lo devuelve al elemento que lo abrió al cerrar.
 */
function useLockAndEsc(open: boolean, onClose: () => void) {
  const cb = useRef(onClose)
  cb.current = onClose
  const layer = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const opener = document.activeElement as HTMLElement | null
    const isTop = () => { const layers = document.querySelectorAll('[data-layer]'); return layers[layers.length - 1] === layer.current }
    const onKey = (e: KeyboardEvent) => {
      if (!isTop()) return
      if (e.key === 'Escape') { cb.current(); return }
      if (e.key !== 'Tab' || !layer.current) return
      const items = [...layer.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement)
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      const inside = layer.current.contains(document.activeElement)
      if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && (document.activeElement === last || !inside)) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    // Foco inicial: lo que el formulario marcó con autoFocus, si no el panel mismo (no salta el teclado en el celular).
    const raf = requestAnimationFrame(() => {
      const root = layer.current
      if (!root || root.contains(document.activeElement)) return
      root.querySelector<HTMLElement>('[role=dialog]')?.focus({ preventScroll: true })
    })
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
      if (opener && opener.isConnected && opener !== document.body) opener.focus({ preventScroll: true })
    }
  }, [open])
  return layer
}

export function Modal({ open, onClose, title, description, children, footer, size = 'md', icon }: {
  open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl'; icon?: ReactNode
}) {
  const layer = useLockAndEsc(open, onClose)
  const id = useId()
  if (!open) return null
  const w = { sm: 'sm:max-w-md', md: 'sm:max-w-xl', lg: 'sm:max-w-3xl', xl: 'sm:max-w-5xl' }[size]
  return createPortal(
    <div data-layer ref={layer} className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-6">
      <div className="absolute inset-0 bg-[#14231a]/35 backdrop-blur-[3px] animate-fade-in" onClick={onClose} />
      <div role="dialog" aria-modal="true" tabIndex={-1} aria-labelledby={`${id}-t`} aria-describedby={description ? `${id}-d` : undefined} className={cn('relative w-full outline-none bg-surface rounded-t-3xl sm:rounded-3xl shadow-modal border border-line animate-pop-in flex flex-col max-h-[94dvh] sm:max-h-[90dvh]', w)}>
        <div className="flex items-start gap-3 px-5 sm:px-6 pt-5 pb-4 border-b border-line">
          {icon && <div className="size-10 rounded-full bg-brand-50 text-brand-700 grid place-items-center shrink-0">{icon}</div>}
          <div className="min-w-0 flex-1">
            <h2 id={`${id}-t`} className="text-[17px] font-semibold text-ink leading-tight">{title}</h2>
            {description && <p id={`${id}-d`} className="text-[13px] text-muted mt-1">{description}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="p-1.5 -m-1 rounded-full text-faint hover:text-ink hover:bg-ink/[0.04] cursor-pointer">
            <X className="size-4.5" />
          </button>
        </div>
        <div className="overflow-y-auto scrollbar-thin px-5 sm:px-6 py-5 flex-1">{children}</div>
        {footer && <div className="px-5 sm:px-6 py-3.5 border-t border-line bg-subtle rounded-b-3xl flex items-center justify-end gap-2 flex-wrap">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

export function Drawer({ open, onClose, title, subtitle, children, actions, width = 'max-w-2xl' }: {
  open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode; actions?: ReactNode; width?: string
}) {
  const layer = useLockAndEsc(open, onClose)
  const id = useId()
  if (!open) return null
  return createPortal(
    <div data-layer ref={layer} className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-[#14231a]/30 animate-fade-in" onClick={onClose} />
      <div role="dialog" aria-modal="true" tabIndex={-1} aria-labelledby={`${id}-t`} className={cn('relative h-full w-full outline-none bg-canvas shadow-modal border-l border-line animate-slide-in flex flex-col', width)}>
        {/* En el celular las acciones bajan a su propia fila: si no, aplastan el título hasta dejarlo ilegible. */}
        <div className="flex flex-wrap items-start gap-x-3 gap-y-3 px-5 sm:px-6 py-4 bg-surface border-b border-line">
          <div className="min-w-0 flex-1">
            <h2 id={`${id}-t`} className="text-[16px] font-semibold text-ink leading-tight truncate">{title}</h2>
            {subtitle && <div className="text-[13px] text-muted mt-1">{subtitle}</div>}
          </div>
          {actions && <div className="order-3 w-full flex flex-wrap items-center gap-2 sm:order-2 sm:w-auto sm:flex-nowrap">{actions}</div>}
          <button type="button" onClick={onClose} aria-label="Cerrar" className="order-2 sm:order-3 p-1.5 -mr-1 rounded-full text-faint hover:text-ink hover:bg-ink/[0.04] cursor-pointer">
            <X className="size-4.5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto scrollbar-thin px-5 sm:px-6 py-5">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

/** Menú desplegable anclado (se renderiza en un portal para no quedar recortado por tablas con scroll). */
export function Popover({ open, onClose, anchor, children, align = 'right', className }: {
  open: boolean; onClose: () => void; anchor: ReactNode; children: ReactNode; align?: 'left' | 'right'; className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left?: number; right?: number; up: boolean } | null>(null)
  useLayoutEffect(() => {
    if (!open || !ref.current) return
    const r = ref.current.getBoundingClientRect()
    const up = r.bottom + 320 > window.innerHeight && r.top > 340
    setPos({
      top: up ? r.top - 6 : r.bottom + 6,
      ...(align === 'right' ? { right: Math.max(8, window.innerWidth - r.right) } : { left: Math.max(8, r.left) }),
      up,
    })
  }, [open, align])
  // Si el panel no entra (p. ej. un botón que no está en el borde del celular), se corre para quedar dentro de la pantalla.
  useLayoutEffect(() => {
    const el = pop.current
    if (!pos || !el) return
    const b = el.getBoundingClientRect()
    const W = window.innerWidth
    if (b.left < 8 && pos.right !== undefined) setPos({ ...pos, right: Math.max(8, W - 8 - b.width) })
    else if (b.right > W - 8 && pos.left !== undefined) setPos({ ...pos, left: Math.max(8, W - 8 - b.width) })
  }, [pos])
  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node
      if (ref.current?.contains(t) || pop.current?.contains(t)) return
      onClose()
    }
    // Teclado: Escape cierra y devuelve el foco al botón; las flechas recorren las opciones.
    const opener = document.activeElement as HTMLElement | null
    const items = () => Array.from(pop.current?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [role="menuitem"]') ?? [])
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); opener?.focus?.(); return }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return
      const list = items()
      const el = document.activeElement
      if (!list.length || (el instanceof HTMLElement && el.matches('input, select, textarea, [contenteditable]'))) return
      e.preventDefault()
      const i = list.indexOf(document.activeElement as HTMLElement)
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : e.key === 'ArrowDown' ? (i + 1) % list.length : (i - 1 + list.length) % list.length
      list[next].focus()
    }
    const openedAt = Date.now()
    // Ignora el desplazamiento residual justo al abrir (p. ej. al tocar un botón cerca del borde)
    const onScroll = (e: Event) => { if (Date.now() - openedAt > 250 && !pop.current?.contains(e.target as Node)) onClose() }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onClose)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onClose)
    }
  }, [open, onClose])
  return (
    <div ref={ref} className="relative">
      {anchor}
      {open && pos && createPortal(
        <div
          ref={pop}
          style={{ position: 'fixed', top: pos.top, left: pos.left, right: pos.right, transform: pos.up ? 'translateY(-100%)' : undefined }}
          className={cn('z-[45] min-w-[180px] rounded-2xl border border-line bg-surface shadow-pop p-1.5 animate-fade-in', className)}
        >
          {children}
        </div>,
        document.body,
      )}
    </div>
  )
}

export function MenuItem({ icon, children, onClick, danger }: { icon?: ReactNode; children: ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn('w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] text-left cursor-pointer', danger ? 'text-negative hover:bg-negative-soft' : 'text-ink-2 hover:bg-ink/[0.04]')}
    >
      {icon && <span className="[&>svg]:size-4 opacity-80">{icon}</span>}
      {children}
    </button>
  )
}
