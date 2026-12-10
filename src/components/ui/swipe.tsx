import { useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface SwipeAction { label: string; icon: ReactNode; tone: 'brand' | 'positive' | 'warning' | 'info' | 'neutral'; onClick: () => void }

const TONE: Record<SwipeAction['tone'], string> = {
  brand: 'bg-brand-600 text-on-brand',
  positive: 'bg-positive text-on-brand',
  warning: 'bg-warning text-on-brand',
  info: 'bg-info text-on-brand',
  neutral: 'bg-ink/70 text-on-brand',
}
const W = 76 // ancho de cada acción

/**
 * Fila deslizable en pantallas táctiles: deslizando hacia la izquierda aparecen acciones rápidas.
 * Con mouse no hace nada (las acciones siguen disponibles en el detalle).
 */
export function SwipeRow({ actions, children, className }: { actions: SwipeAction[]; children: ReactNode; className?: string }) {
  const [x, setX] = useState(0)
  const [drag, setDrag] = useState(false)
  const start = useRef<{ x: number; y: number; base: number; dir: 'h' | 'v' | null } | null>(null)
  const max = actions.length * W
  if (!actions.length) return <>{children}</>
  const end = () => {
    if (!start.current) return
    setDrag(false)
    setX((v) => (v < -max / 2 ? -max : 0))
    start.current = null
  }
  return (
    <div className={cn('relative overflow-hidden', className)}>
      <div className="absolute inset-y-0 right-0 flex" aria-hidden={x === 0}>
        {actions.map((a) => (
          <button key={a.label} type="button" tabIndex={x === 0 ? -1 : 0} onClick={() => { setX(0); a.onClick() }}
            className={cn('h-full flex flex-col items-center justify-center gap-1 text-[11.5px] font-medium [&_svg]:size-4.5 cursor-pointer', TONE[a.tone])} style={{ width: W }}>
            {a.icon}{a.label}
          </button>
        ))}
      </div>
      <div
        className={cn('relative bg-surface touch-pan-y', !drag && 'transition-transform duration-200')}
        style={{ transform: `translateX(${x}px)` }}
        onPointerDown={(e) => { if (e.pointerType === 'touch') start.current = { x: e.clientX, y: e.clientY, base: x, dir: null } }}
        onPointerMove={(e) => {
          const s = start.current
          if (!s) return
          const dx = e.clientX - s.x, dy = e.clientY - s.y
          if (!s.dir) { if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return; s.dir = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v' }
          if (s.dir === 'v') { start.current = null; return }
          setDrag(true)
          setX(Math.max(-max - 24, Math.min(0, s.base + dx)))
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onClickCapture={(e) => { if (x !== 0) { e.stopPropagation(); e.preventDefault(); setX(0) } }}
      >
        {children}
      </div>
    </div>
  )
}
