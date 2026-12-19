/**
 * Piezas visuales livianas (SVG/HTML puro): sparklines, anillos de progreso, barras
 * apiladas, tooltips, línea de tiempo, skeletons y tarjetas de indicadores.
 */
import { useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Info } from 'lucide-react'
import { cn } from '@/lib/utils'
import { mix, POSITIVE, SERIES } from '@/lib/palette'
import { Delta } from './misc'
import { FitValue } from './FitValue'

// ───────────────────────── Sparkline ─────────────────────────
export function Sparkline({ data, color = SERIES[0], height = 32, width = 120, fill = true, className, strokeWidth = 1.75 }: {
  data: number[]; color?: string; height?: number; width?: number; fill?: boolean; className?: string; strokeWidth?: number
}) {
  const id = useId()
  if (data.length < 2) return <svg width={width} height={height} className={className} />
  const min = Math.min(...data)
  const max = Math.max(...data)
  const span = max - min || 1
  const pts = data.map((v, i) => [(i / (data.length - 1)) * width, height - 2 - ((v - min) / span) * (height - 4)] as const)
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const last = pts[pts.length - 1]
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} preserveAspectRatio="none" className={cn('overflow-visible', className)} aria-hidden>
      {fill && (
        <>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.18} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <path d={`${d} L${width},${height} L0,${height} Z`} fill={`url(#${id})`} />
        </>
      )}
      <path d={d} fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={last[0]} cy={last[1]} r={2.5} fill={color} stroke="#fff" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

// ───────────────────────── Ring (progreso radial) ─────────────────────────
export function Ring({ value, size = 56, stroke = 6, color = POSITIVE, track = 'var(--color-line)', children, className }: {
  value: number; size?: number; stroke?: number; color?: string; track?: string; children?: ReactNode; className?: string
}) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const v = Math.max(0, Math.min(100, value))
  return (
    <div className={cn('relative shrink-0', className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" style={{ stroke: track }} strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v / 100)} style={{ transition: 'stroke-dashoffset 700ms cubic-bezier(0.2,0.9,0.3,1)' }} />
      </svg>
      {children && <div className="absolute inset-0 grid place-items-center text-center">{children}</div>}
    </div>
  )
}

// ───────────────────────── Tooltip ─────────────────────────
export function Tip({ content, children, className, side = 'top', style }: { content: ReactNode; children: ReactNode; className?: string; side?: 'top' | 'bottom'; style?: React.CSSProperties }) {
  // El globito se corre lo necesario para no quedar cortado por el borde de la pantalla.
  const tip = useRef<HTMLSpanElement>(null)
  const [shift, setShift] = useState(0)
  const place = () => {
    const el = tip.current
    if (!el) return
    const r = el.getBoundingClientRect(), vw = document.documentElement.clientWidth, m = 8
    const left = r.left - shift, right = r.right - shift
    setShift(left < m ? m - left : right > vw - m ? vw - m - right : 0)
  }
  return (
    <span className={cn('relative inline-flex group/tip', className)} style={style} tabIndex={-1} onMouseEnter={place} onFocus={place} onTouchStart={place}>
      {children}
      <span
        ref={tip}
        role="tooltip"
        style={shift ? { marginLeft: shift } : undefined}
        className={cn(
          'pointer-events-none absolute left-1/2 -translate-x-1/2 z-40 w-max max-w-[260px] rounded-xl bg-[#14231a] px-2.5 py-1.5 text-[12px] leading-snug text-white/90 shadow-pop',
          'opacity-0 translate-y-1 group-hover/tip:opacity-100 group-hover/tip:translate-y-0 group-focus-within/tip:opacity-100 transition-all duration-150',
          side === 'top' ? 'bottom-[calc(100%+6px)]' : 'top-[calc(100%+6px)]',
        )}
      >
        {content}
      </span>
    </span>
  )
}

export function InfoTip({ content }: { content: ReactNode }) {
  return (
    <Tip content={content}>
      <Info className="size-3.5 text-faint hover:text-muted cursor-help" />
    </Tip>
  )
}

// ───────────────────────── Barra apilada (distribución) ─────────────────────────
export function StackBar({ segments, format, height = 10, className, legend = true, columns = 2 }: {
  segments: { label: string; value: number; color: string; onClick?: () => void }[]; format: (n: number) => string; height?: number; className?: string; legend?: boolean; columns?: 1 | 2
}) {
  const [hover, setHover] = useState<number | null>(null)
  const total = segments.reduce((s, x) => s + Math.max(0, x.value), 0) || 1
  return (
    <div className={className}>
      <div className="flex w-full gap-[2px] overflow-hidden rounded-full" style={{ height }}>
        {segments.map((s, i) => (
          <Tip key={s.label} className="h-full" style={{ width: `${(Math.max(0, s.value) / total) * 100}%`, minWidth: s.value > 0 ? 3 : 0 }} content={<><b className="font-medium">{s.label}</b> · {format(s.value)} ({Math.round((s.value / total) * 100)}%)</>}>
            <button
              type="button"
              onClick={s.onClick}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              className={cn('h-full w-full transition-opacity duration-150', s.onClick ? 'cursor-pointer' : 'cursor-default', hover !== null && hover !== i && 'opacity-40')}
              style={{ background: s.color }}
              aria-label={`${s.label}: ${format(s.value)}`}
            />
          </Tip>
        ))}
      </div>
      {legend && (
        <div className={cn('mt-3 grid grid-cols-1 gap-x-6 gap-y-1.5', columns === 2 && 'sm:grid-cols-2')}>
          {segments.map((s, i) => (
            <button
              key={s.label}
              type="button"
              onClick={s.onClick}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              className={cn('flex items-center gap-2 text-[12.5px] text-left rounded-lg -mx-1.5 px-1.5 py-0.5 transition-colors', s.onClick ? 'hover:bg-ink/[0.035] cursor-pointer' : 'cursor-default', hover === i && 'bg-ink/[0.035]')}
            >
              <span className="size-2 rounded-full shrink-0" style={{ background: s.color }} />
              <span className="text-ink-2 flex-1 min-w-0 leading-snug line-clamp-2">{s.label}</span>
              <span className="text-faint tabular">{Math.round((s.value / total) * 100)}%</span>
              <span className="text-ink font-medium tabular whitespace-nowrap">{format(s.value)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ───────────────────────── Skeleton ─────────────────────────
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton', className)} />
}
export function PageSkeleton() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-busy="true">
      <span className="sr-only">Cargando…</span>
      <div className="flex flex-col gap-2.5"><Skeleton className="h-9 w-64 max-w-full" /><Skeleton className="h-4 w-[28rem] max-w-full" /></div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-3xl" />)}</div>
      <Skeleton className="h-72 rounded-3xl" />
      <Skeleton className="h-64 rounded-3xl" />
    </div>
  )
}

// ───────────────────────── Ícono con fondo ─────────────────────────
export type IconTone = 'brand' | 'positive' | 'negative' | 'warning' | 'info' | 'transfer' | 'neutral'
const iconTones: Record<IconTone, string> = {
  brand: 'bg-brand-50 text-brand-700',
  positive: 'bg-positive-soft text-positive',
  negative: 'bg-negative-soft text-negative',
  warning: 'bg-warning-soft text-warning',
  info: 'bg-info-soft text-info',
  transfer: 'bg-transfer-soft text-transfer',
  neutral: 'bg-ink/[0.045] text-ink-2',
}
export function IconBox({ tone = 'neutral', children, size = 'md', className }: { tone?: IconTone; children: ReactNode; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const s = size === 'sm' ? 'size-7 rounded-full [&>svg]:size-3.5' : size === 'lg' ? 'size-11 rounded-full [&>svg]:size-5' : 'size-9 rounded-full [&>svg]:size-4'
  return <span className={cn('grid place-items-center shrink-0', s, iconTones[tone], className)}>{children}</span>
}

// ───────────────────────── Encabezado de sección (sin tarjeta) ─────────────────────────
export function SectionTitle({ title, subtitle, actions, className }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-end justify-between gap-3 mb-3', className)}>
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold text-ink tracking-[-0.01em]">{title}</h2>
        {subtitle && <p className="text-[12.5px] text-muted mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  )
}

// ───────────────────────── Tarjeta KPI con tendencia ─────────────────────────
export function KpiTile({ label, value, delta, inverse, spark, sparkColor, hint, to, onClick, icon, foot, tone, className }: {
  label: string; value: ReactNode; delta?: number | null; inverse?: boolean; spark?: number[]; sparkColor?: string; hint?: ReactNode
  to?: string; onClick?: () => void; icon?: ReactNode; foot?: ReactNode; tone?: 'positive' | 'negative' | 'warning'; className?: string
}) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[12.5px] text-muted min-w-0">
          {icon && <span className="[&>svg]:size-3.5 text-faint shrink-0">{icon}</span>}
          <span className="min-w-0 leading-snug line-clamp-2">{label}</span>
          {hint && <span onClick={(e) => e.preventDefault()}><InfoTip content={hint} /></span>}
        </span>
        {(to || onClick) && <ArrowRight className="size-3.5 shrink-0 max-sm:hidden text-faint opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all" />}
      </div>
      <div className={cn('font-display mt-2 text-[clamp(15px,11cqi,24px)] leading-none font-semibold tracking-[-0.02em] tabular truncate', tone === 'positive' ? 'text-positive' : tone === 'negative' ? 'text-negative' : tone === 'warning' ? 'text-warning' : 'text-ink')}><FitValue value={value} /></div>
      <div className="mt-3 flex items-end justify-between gap-3">
        <div className="flex flex-col gap-1 min-w-0">
          {delta !== undefined && <span className="flex items-center gap-1.5" title="Comparado con el período anterior"><Delta value={delta} inverse={inverse} /></span>}
          {foot && <span className="text-[12px] text-muted leading-snug line-clamp-3">{foot}</span>}
        </div>
        {spark && spark.length > 1 && <div className="w-[38%] max-w-[96px] shrink-0"><Sparkline data={spark} color={sparkColor} height={30} width={96} /></div>}
      </div>
    </>
  )
  const cls = cn('@container group block bg-surface rounded-3xl border border-line/70 shadow-card px-4 sm:px-5 py-4.5 min-w-0 text-left', (to || onClick) && 'lift cursor-pointer hover:border-line-strong', className)
  if (to) return <Link to={to} className={cls}>{body}</Link>
  if (onClick) return <button type="button" onClick={onClick} className={cn(cls, 'w-full')}>{body}</button>
  return <div className={cls}>{body}</div>
}

// ───────────────────────── Línea de tiempo agrupada por día ─────────────────────────
export interface TimelineItem {
  id: string
  date: string
  icon: ReactNode
  tone: IconTone
  title: ReactNode
  sub?: ReactNode
  amount?: ReactNode
  badge?: ReactNode
  onClick?: () => void
}
export function Timeline({ items, dayLabel, dense }: { items: TimelineItem[]; dayLabel: (iso: string) => string; dense?: boolean }) {
  const groups: { day: string; items: TimelineItem[] }[] = []
  for (const it of items) {
    const g = groups[groups.length - 1]
    if (g && g.day === it.date) g.items.push(it)
    else groups.push({ day: it.date, items: [it] })
  }
  return (
    <div className="flex flex-col gap-4">
      {groups.map((g) => (
        <div key={g.day}>
          <div className="text-[12.5px] font-medium text-muted mb-1.5 pl-1">{dayLabel(g.day)}</div>
          <ol className="relative">
            <span className="absolute left-[17px] top-3 bottom-3 w-px bg-line" aria-hidden />
            {g.items.map((it) => (
              <li key={it.id}>
                <button
                  type="button"
                  onClick={it.onClick}
                  className={cn('relative w-full flex items-center gap-3 rounded-xl px-1 text-left transition-colors', dense ? 'py-1.5' : 'py-2', it.onClick && 'hover:bg-ink/[0.03] cursor-pointer')}
                >
                  <IconBox tone={it.tone} size="sm" className="relative z-[1] ml-[3px] ring-4 ring-surface">{it.icon}</IconBox>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[13px] text-ink truncate">{it.title}</span>
                    {it.sub && <span className="block text-[12px] text-muted truncate">{it.sub}</span>}
                  </span>
                  {it.badge}
                  {it.amount && <span className="text-[13px] font-medium tabular whitespace-nowrap">{it.amount}</span>}
                </button>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </div>
  )
}

// ───────────────────────── Medidor vertical (nivel) ─────────────────────────
export function LevelGauge({ value, max, min, color = POSITIVE, height = 96, width = 34 }: { value: number; max: number; min?: number; color?: string; height?: number; width?: number }) {
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0
  const minPct = min && max ? Math.min(1, min / max) : 0
  return (
    <div className="relative rounded-[10px] bg-ink/[0.045] overflow-hidden shrink-0" style={{ width, height }}>
      <div className="absolute inset-x-0 bottom-0 rounded-[10px] transition-[height] duration-700" style={{ height: `${pct * 100}%`, background: `linear-gradient(180deg, ${mix(color, 80)}, ${color})` }} />
      {minPct > 0 && <div className="absolute inset-x-0 border-t border-dashed border-negative/70" style={{ bottom: `${minPct * 100}%` }} title="Stock mínimo" />}
    </div>
  )
}

/** Fila de estadísticas compacta sin tarjetas (divisores verticales). */
export function StatStrip({ items, className }: { items: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'positive' | 'negative' | 'warning' }[]; className?: string }) {
  return (
    <div className={cn('grid grid-cols-2 md:grid-cols-4 gap-y-4', className)}>
      {items.map((it, i) => (
        <div key={it.label} className={cn('min-w-0 px-4 first:pl-0', i > 0 && 'md:border-l md:border-line', i % 2 === 1 && 'border-l border-line md:border-l', i === 2 && 'pl-0 md:pl-4')}>
          <div className="text-[12px] text-muted leading-snug line-clamp-2">{it.label}</div>
          <div className={cn('mt-1 text-[18px] font-semibold tabular tracking-[-0.01em] truncate', it.tone === 'positive' ? 'text-positive' : it.tone === 'negative' ? 'text-negative' : it.tone === 'warning' ? 'text-warning' : 'text-ink')}><FitValue value={it.value} /></div>
          {it.sub && <div className="text-[11.5px] text-faint leading-snug line-clamp-2 mt-0.5">{it.sub}</div>}
        </div>
      ))}
    </div>
  )
}
