import { useEffect, useRef, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { Button, Modal } from '@/components/ui'

export function SummaryBox({ rows }: { rows: { label: ReactNode; value: ReactNode; strong?: boolean; tone?: 'positive' | 'negative' | 'warning' | 'muted' }[] }) {
  return (
    <div className="rounded-xl border border-line bg-subtle px-4 py-3">
      {rows.map((r, i) => (
        <div key={i} className={cn('flex items-center justify-between gap-3 py-1.5 text-[13px]', r.strong && 'border-t border-line mt-1 pt-2.5')}>
          <span className={cn('min-w-0', r.strong ? 'text-ink font-medium' : 'text-muted')}>{r.label}</span>
          <span className={cn('tabular whitespace-nowrap text-right', r.strong ? 'text-[15px] font-semibold text-ink' : 'text-ink-2',
            r.tone === 'positive' && 'text-positive', r.tone === 'negative' && 'text-negative', r.tone === 'warning' && 'text-warning', r.tone === 'muted' && 'text-muted')}>
            {r.value}
          </span>
        </div>
      ))}
    </div>
  )
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <div className="sm:col-span-2 text-[12.5px] font-medium text-muted pt-1">{children}</div>
}

/** Indicador de etapas para formularios largos. Permite volver a etapas anteriores. */
export function Steps({ steps, current, onJump }: { steps: string[]; current: number; onJump: (i: number) => void }) {
  return (
    <ol className="flex items-center gap-2 mb-5">
      {steps.map((s, i) => {
        const done = i < current
        const active = i === current
        return (
          <li key={s} className={cn('flex items-center gap-2 min-w-0', active ? 'flex-[3] sm:flex-1' : 'flex-1')}>
            <button
              type="button"
              disabled={i > current}
              onClick={() => onJump(i)}
              className={cn('flex items-center gap-2 min-w-0 rounded-xl pr-2 transition-colors', i <= current ? 'cursor-pointer' : 'cursor-default')}
            >
              <span className={cn('size-6 shrink-0 rounded-full grid place-items-center text-[12px] font-semibold transition-all',
                done ? 'bg-brand-600 text-on-brand' : active ? 'bg-brand-50 text-brand-700 ring-2 ring-brand-400' : 'bg-ink/[0.05] text-faint')}>
                {done ? '✓' : i + 1}
              </span>
              <span className={cn('text-[12.5px] truncate', active ? 'text-ink font-medium' : cn('hidden sm:inline', done ? 'text-ink-2' : 'text-faint'))}>{s}</span>
            </button>
            {i < steps.length - 1 && <span className={cn('h-px flex-1 min-w-3', done ? 'bg-brand-400' : 'bg-line')} />}
          </li>
        )
      })}
    </ol>
  )
}

/** Error general del formulario: al aparecer se desplaza a la vista (si no, puede quedar abajo, fuera de la pantalla). */
export function FormError({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (children) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [children])
  if (!children) return null
  return <div ref={ref} role="alert" className={cn('rounded-xl bg-negative-soft text-negative px-3 py-2 text-[13px]', className)}>{children}</div>
}

/**
 * Formulario que necesita algo cargado antes (un lote, un campo, una cuadrilla): en vez de campos vacíos,
 * dice qué falta y lleva a cargarlo.
 */
export function NeedsFirst({ title, icon, text, action, to, onClose }: { title: string; icon: ReactNode; text: string; action: string; to: string; onClose: () => void }) {
  const navigate = useNavigate()
  return (
    <Modal open onClose={onClose} size="sm" icon={icon} title={title}
      footer={<><Button onClick={onClose}>Cerrar</Button><Button variant="primary" onClick={() => { onClose(); navigate(to) }}>{action}</Button></>}>
      <p className="text-[13.5px] text-ink-2 leading-relaxed">{text}</p>
    </Modal>
  )
}
