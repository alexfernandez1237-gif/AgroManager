import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDownRight, ArrowUpRight, Minus, UserRound } from 'lucide-react'
import { cn } from '@/lib/utils'
import { deltaText } from '@/lib/format'
import { Illustration, type Art } from './illustrations'
import { FitValue } from './FitValue'

export function Card({ children, className, padded = false, id }: { children: ReactNode; className?: string; padded?: boolean; id?: string }) {
  return <div id={id} className={cn('bg-surface border border-line/70 rounded-3xl shadow-card min-w-0', padded && 'p-6', className)}>{children}</div>
}

export function CardHeader({ title, subtitle, actions, className }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-start justify-between gap-x-3 gap-y-2 px-6 pt-5 pb-3', className)}>
      <div className="min-w-0 flex-1 basis-[180px]">
        <h2 className="text-[15px] font-semibold text-ink leading-tight">{title}</h2>
        {subtitle && <p className="text-[12.5px] text-muted mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 max-w-full">{actions}</div>}
    </div>
  )
}

export type Tone = 'neutral' | 'positive' | 'negative' | 'warning' | 'info' | 'brand'
const tones: Record<Tone, string> = {
  neutral: 'bg-ink/[0.045] text-ink-2',
  positive: 'bg-positive-soft text-positive',
  negative: 'bg-negative-soft text-negative',
  warning: 'bg-warning-soft text-warning',
  info: 'bg-info-soft text-info',
  brand: 'bg-brand-50 text-brand-700',
}
export function Badge({ tone = 'neutral', children, dot, className }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[12px] font-medium whitespace-nowrap', tones[tone], className)}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  )
}

/** Encabezado de pantalla. `eyebrow` se acepta por compatibilidad pero ya no se muestra: el menú de arriba indica dónde estás. */
export function PageHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
      <div className="min-w-0">
        <h1 className="text-[28px] sm:text-[32px] leading-[1.1] font-semibold tracking-[-0.035em] text-ink">{title}</h1>
        {description && <p className="text-[13.5px] text-muted mt-1.5 max-w-2xl leading-relaxed">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap lg:flex-nowrap lg:shrink-0 items-center gap-2 [&>*]:shrink-0 [&>*:last-child]:order-first md:[&>*:last-child]:order-none">{actions}</div>}
    </div>
  )
}

export function Tabs<T extends string>({ value, onChange, items, className }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode; count?: number }[]; className?: string }) {
  // Si no entran todas, el borde derecho se esfuma para que se note que hay más deslizando.
  const ref = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const check = () => setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 4)
    check()
    el.addEventListener('scroll', check, { passive: true })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check)
    ro?.observe(el)
    return () => { el.removeEventListener('scroll', check); ro?.disconnect() }
  }, [items.length])
  // La pestaña elegida queda a la vista.
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    const box = ref.current
    if (!el || !box || box.scrollWidth <= box.clientWidth) return
    const l = el.getBoundingClientRect().left - box.getBoundingClientRect().left + box.scrollLeft, r = l + el.offsetWidth
    if (l < box.scrollLeft || r > box.scrollLeft + box.clientWidth) box.scrollTo({ left: Math.max(0, l - 24), behavior: 'smooth' })
  }, [value])
  return (
    <div ref={ref} role="tablist" className={cn('inline-flex items-center gap-0.5 rounded-full bg-surface border border-line p-1 max-w-full overflow-x-auto no-scrollbar', more && '[mask-image:linear-gradient(to_right,black_82%,transparent)]', className)}>
      {items.map((it) => (
        <button
          key={it.value}
          role="tab"
          type="button"
          aria-selected={value === it.value}
          onClick={() => onChange(it.value)}
          className={cn(
            'h-8 px-3.5 rounded-full text-[13px] font-medium whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5',
            value === it.value ? 'bg-ink text-canvas' : 'text-muted hover:text-ink',
          )}
        >
          {it.label}
          {it.count !== undefined && <span className={cn('text-[11px] tabular rounded px-1', value === it.value ? 'bg-canvas/15 text-canvas' : 'text-faint')}>{it.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function Delta({ value, inverse = false, className }: { value: number | null; inverse?: boolean; className?: string }) {
  if (value === null || !isFinite(value)) return <span className={cn('text-[12px] text-faint', className)}>sin comparación</span>
  const flat = Math.abs(value) < 0.5
  const good = inverse ? value < 0 : value > 0
  const Icon = flat ? Minus : value > 0 ? ArrowUpRight : ArrowDownRight
  return (
    <span className={cn('inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[12px] font-medium tabular', flat ? 'bg-ink/[0.045] text-muted' : good ? 'bg-positive-soft text-positive' : 'bg-negative-soft text-negative', className)}>
      <Icon className="size-3.5" />
      {flat ? '0%' : deltaText(value)}
    </span>
  )
}

/** Indicador simple para encabezados de módulos. */
export function Metric({ label, value, sub, tone, icon }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'positive' | 'negative' | 'warning'; icon?: ReactNode }) {
  return (
    <div className="@container bg-surface border border-line/70 rounded-3xl shadow-card px-4 sm:px-5 py-4 min-w-0">
      <div className="flex items-center gap-2 text-[12.5px] text-muted">
        {icon && <span className="[&>svg]:size-3.5 text-faint shrink-0">{icon}</span>}
        <span className="min-w-0 leading-snug line-clamp-2">{label}</span>
      </div>
      <div className={cn('font-display mt-1.5 text-[clamp(15px,10.5cqi,22px)] font-semibold tracking-[-0.03em] tabular truncate', tone === 'positive' ? 'text-positive' : tone === 'negative' ? 'text-negative' : tone === 'warning' ? 'text-warning' : 'text-ink')}><FitValue value={value} /></div>
      {sub && <div className="text-[12px] text-muted mt-0.5 leading-snug line-clamp-2">{sub}</div>}
    </div>
  )
}

export function EmptyState({ icon, title, description, action, art }: { icon?: ReactNode; title: string; description?: string; action?: ReactNode; art?: Art }) {
  return (
    <div className="flex flex-col items-center text-center px-6 animate-fade-in">
      {art && <Illustration art={art} className="w-40 h-[104px] mb-2" />}
      {icon && !art && <div className="size-11 rounded-2xl bg-ink/[0.04] text-muted grid place-items-center mb-3 [&>svg]:size-5">{icon}</div>}
      <div className="text-[14px] font-medium text-ink">{title}</div>
      {description && <p className="text-[13px] text-muted mt-1 max-w-sm">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function Toolbar({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex flex-wrap items-center gap-2 px-4 py-3 border-b border-line', className)}>{children}</div>
}

export function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5 border-b border-line/70 last:border-0">
      <dt className="text-[13px] text-muted shrink-0">{label}</dt>
      <dd className="text-[13.5px] text-ink text-right min-w-0 break-words">{children}</dd>
    </div>
  )
}

export function Progress({ value, tone = 'brand', className }: { value: number; tone?: 'brand' | 'warning' | 'negative'; className?: string }) {
  const color = tone === 'brand' ? 'bg-brand-500' : tone === 'warning' ? 'bg-warning' : 'bg-negative'
  return (
    <div className={cn('h-1.5 rounded-full bg-ink/[0.06] overflow-hidden', className)}>
      <div className={cn('h-full rounded-full transition-[width] duration-500', color)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  )
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  const initials = name.replace(/[^\p{L}\s]/gu, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
  let h = 0
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360
  return (
    <span className={cn('avatar inline-grid place-items-center size-8 rounded-full text-[12px] font-semibold shrink-0', className)} style={{ '--h': h } as React.CSSProperties}>
      {initials || <UserRound className="size-[55%]" aria-hidden />}
    </span>
  )
}
