import { lazy, Suspense, type ComponentProps, type ComponentType, type ReactNode } from 'react'
import { money } from '@/lib/format'
import { cn } from '@/lib/utils'

// La paleta cambia con el tema (claro / oscuro): ver src/lib/palette.ts.
import { EXPENSE, INCOME, OTHER, SERIES } from '@/lib/palette'
export { EXPENSE, INCOME, OTHER, SERIES }

// ───────────── Gráficos diferidos ─────────────
// recharts pesa ~400 KB: se descarga recién cuando una pantalla muestra un gráfico.
// Mientras tanto se ve un esqueleto del mismo alto, así la página no salta.
type Charts = typeof import('./recharts')
type ChartName = 'BarsChart' | 'AreaTrend' | 'LinesChart' | 'MirrorBars' | 'MoneySankey'
const load = () => import('./recharts')

function deferred<K extends ChartName>(name: K, defaultHeight: number) {
  type P = ComponentProps<Charts[K]>
  const Inner = lazy(() => load().then((m) => ({ default: m[name] as unknown as ComponentType<object> })))
  function Chart(props: P) {
    const h = (props as { height?: number | string }).height ?? defaultHeight
    return (
      <Suspense fallback={<div className="skeleton w-full" style={{ height: h }} aria-hidden />}>
        <Inner {...(props as object)} />
      </Suspense>
    )
  }
  Chart.displayName = name
  return Chart
}

export const BarsChart = deferred('BarsChart', 260)
export const AreaTrend = deferred('AreaTrend', 260)
export const LinesChart = deferred('LinesChart', 260)
export const MirrorBars = deferred('MirrorBars', 220)
export const MoneySankey = deferred('MoneySankey', 360)
/** Descarga los gráficos por adelantado (por ejemplo, al pasar el mouse por un enlace). */
export const preloadCharts = () => { void load() }

export function Legend({ items, className }: { items: { label: string; color: string; value?: ReactNode }[]; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12.5px] text-muted', className)}>
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ background: i.color }} />
          {i.label}
          {i.value !== undefined && <span className="text-ink font-medium tabular">{i.value}</span>}
        </span>
      ))}
    </div>
  )
}

/** Barras horizontales simples en HTML (para rankings). */
export function HBarList({ items, format = money, color = SERIES[0] }: { items: { label: ReactNode; value: number; sub?: ReactNode; key: string }[]; format?: (n: number) => string; color?: string }) {
  const max = Math.max(1, ...items.map((i) => i.value))
  return (
    <ul className="flex flex-col gap-3">
      {items.map((i) => (
        <li key={i.key} className="group">
          <div className="flex items-baseline justify-between gap-3 text-[13px] mb-1.5">
            <span className="text-ink-2 truncate">{i.label}</span>
            <span className="text-ink font-medium tabular shrink-0">{format(i.value)}</span>
          </div>
          <div className="h-1.5 rounded-full bg-ink/[0.05] overflow-hidden" title={format(i.value)}>
            <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${(i.value / max) * 100}%`, background: color }} />
          </div>
          {i.sub && <div className="text-[11.5px] text-muted mt-1">{i.sub}</div>}
        </li>
      ))}
    </ul>
  )
}
