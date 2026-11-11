/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import type { ReactNode } from 'react'
import { moneyShort, money } from '@/lib/format'
import { cn } from '@/lib/utils'

/** Paleta categórica validada (orden fijo, nunca ciclada). */
// La paleta cambia con el tema (claro / oscuro premium): ver src/lib/palette.ts.
import { EXPENSE, INCOME, OTHER, SERIES } from '@/lib/palette'
export { EXPENSE, INCOME, OTHER, SERIES }

interface TipItem { name?: string | number; value?: number | string; color?: string; dataKey?: string | number; payload?: Record<string, unknown> }

export function ChartTooltip({ active, payload, label, format = money, labelFormat }: {
  active?: boolean; payload?: TipItem[]; label?: string | number; format?: (n: number) => string; labelFormat?: (l: string) => string
}) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-lg border border-line bg-surface/95 backdrop-blur shadow-pop px-3 py-2 text-[12.5px] min-w-[160px]">
      {label !== undefined && <div className="text-muted mb-1.5 font-medium">{labelFormat ? labelFormat(String(label)) : label}</div>}
      <div className="flex flex-col gap-1">
        {payload.map((p) => (
          <div key={String(p.dataKey ?? p.name)} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-ink-2">
              <span className="size-2 rounded-sm" style={{ background: p.color }} />
              {p.name}
            </span>
            <span className="font-medium text-ink tabular">{format(Number(p.value))}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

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

const axis = { tickLine: false, axisLine: false, tickMargin: 8 } as const

export function BarsChart({ data, xKey, series, height = 260, xFormat, yFormat = moneyShort, valueFormat = money, stacked, allTicks, onBarClick }: {
  data: Record<string, any>[]; xKey: string; series: { key: string; label: string; color: string }[]; height?: number
  xFormat?: (v: string) => string; yFormat?: (v: number) => string; valueFormat?: (v: number) => string; stacked?: boolean; allTicks?: boolean
  /** Al hacer clic en una barra recibe la fila (p. ej. para filtrar por ese mes). */
  onBarClick?: (row: Record<string, any>) => void
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barGap={2} barCategoryGap="24%">
        <CartesianGrid vertical={false} />
        <XAxis dataKey={xKey} {...axis} tickFormatter={xFormat} interval={allTicks ? 0 : 'preserveStartEnd'} minTickGap={8} />
        <YAxis {...axis} width={64} tickFormatter={yFormat} />
        <Tooltip cursor={{ fill: 'rgba(0,0,0,0.035)' }} content={<ChartTooltip format={valueFormat} labelFormat={xFormat} />} />
        {series.map((s) => (
          <Bar key={s.key} animationDuration={500} dataKey={s.key} name={s.label} fill={s.color} cursor={onBarClick ? 'pointer' : undefined} onClick={onBarClick ? (d: any) => onBarClick(d.payload ?? d) : undefined} radius={stacked ? [0, 0, 0, 0] : [4, 4, 0, 0]} stackId={stacked ? 'a' : undefined} maxBarSize={28} stroke="#fff" strokeWidth={stacked ? 1 : 0} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  )
}

export function AreaTrend({ data, xKey, series, height = 260, xFormat, yFormat = moneyShort, valueFormat = money, fitDomain, hideY, labelFormat }: {
  data: Record<string, any>[]; xKey: string; series: { key: string; label: string; color: string }[]; height?: number
  xFormat?: (v: string) => string; yFormat?: (v: number) => string; valueFormat?: (v: number) => string; fitDomain?: boolean; hideY?: boolean; labelFormat?: (v: string) => string
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
        <defs>
          {series.map((s) => (
            <linearGradient key={s.key} id={`g-${s.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity={0.16} />
              <stop offset="100%" stopColor={s.color} stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid vertical={false} />
        <XAxis dataKey={xKey} {...axis} tickFormatter={xFormat} interval="preserveStartEnd" minTickGap={24} />
        <YAxis {...axis} width={hideY ? 0 : 76} hide={hideY} tickFormatter={yFormat} domain={fitDomain ? [(min: number) => min - (Math.abs(min) * 0.08), (max: number) => max * 1.04] : undefined} />
        <Tooltip cursor={{ stroke: '#d9d9d3', strokeWidth: 1 }} content={<ChartTooltip format={valueFormat} labelFormat={labelFormat ?? xFormat} />} />
        {series.map((s) => (
          <Area baseValue={fitDomain ? 'dataMin' : undefined} key={s.key} animationDuration={500} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} fill={`url(#g-${s.key})`} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }} />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  )
}

export function LinesChart({ data, xKey, series, height = 260, xFormat, yFormat = moneyShort, valueFormat = money }: {
  data: Record<string, any>[]; xKey: string; series: { key: string; label: string; color: string; dashed?: boolean }[]; height?: number
  xFormat?: (v: string) => string; yFormat?: (v: number) => string; valueFormat?: (v: number) => string
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey={xKey} {...axis} tickFormatter={xFormat} interval="preserveStartEnd" minTickGap={8} />
        <YAxis {...axis} width={64} tickFormatter={yFormat} />
        <Tooltip cursor={{ stroke: '#d9d9d3', strokeWidth: 1 }} content={<ChartTooltip format={valueFormat} labelFormat={xFormat} />} />
        {series.map((s) => (
          <Line key={s.key} animationDuration={500} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? '4 4' : undefined} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }} connectNulls />
        ))}
      </LineChart>
    </ResponsiveContainer>
  )
}

/** Dona con leyenda-tabla al costado (valores visibles = alivio de contraste). Más de 6 categorías se agrupan en "Otros". */
export function Donut({ data, height = 200, format = money, centerLabel, centerValue, stacked = false }: {
  data: { name: string; value: number }[]; height?: number; format?: (n: number) => string; centerLabel?: string; centerValue?: string; stacked?: boolean
}) {
  const sorted = [...data].filter((d) => d.value > 0).sort((a, b) => b.value - a.value)
  const top = sorted.slice(0, 5)
  const rest = sorted.slice(5).reduce((s, d) => s + d.value, 0)
  const items = rest > 0 ? [...top, { name: 'Otros', value: rest }] : top
  const total = items.reduce((s, d) => s + d.value, 0)
  const colorOf = (i: number, name: string) => (name === 'Otros' ? OTHER : SERIES[i])
  return (
    <div className={cn('flex flex-col items-center gap-5', !stacked && 'sm:flex-row')}>
      <div className="relative shrink-0" style={{ width: height, height }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={items} dataKey="value" nameKey="name" innerRadius="66%" outerRadius="100%" paddingAngle={1.5} stroke="#fff" strokeWidth={2} isAnimationActive={false}>
              {items.map((d, i) => <Cell key={d.name} fill={colorOf(i, d.name)} />)}
            </Pie>
            <Tooltip content={<ChartTooltip format={format} />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 grid place-items-center pointer-events-none text-center">
          <div>
            <div className="text-[11.5px] text-muted">{centerLabel ?? 'Total'}</div>
            <div className="text-[15px] font-semibold text-ink tabular">{centerValue ?? moneyShort(total)}</div>
          </div>
        </div>
      </div>
      <ul className="flex-1 w-full min-w-0 flex flex-col gap-2">
        {items.map((d, i) => (
          <li key={d.name} className="flex items-center gap-2.5 text-[12.5px]">
            <span className="size-2.5 rounded-[3px] shrink-0" style={{ background: colorOf(i, d.name) }} />
            <span className="text-ink-2 truncate flex-1">{d.name}</span>
            <span className="text-muted tabular">{total ? Math.round((d.value / total) * 100) : 0}%</span>
            <span className="text-ink font-medium tabular text-right whitespace-nowrap">{format(d.value)}</span>
          </li>
        ))}
      </ul>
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

/** Barras espejadas: una serie hacia arriba y otra hacia abajo (ej. ventas vs. compras). */
export function MirrorBars({ data, xKey, up, down, height = 220, xFormat, yFormat, valueFormat, onBarClick }: {
  data: Record<string, any>[]; xKey: string; up: { key: string; label: string; color: string }; down: { key: string; label: string; color: string }
  height?: number; xFormat?: (v: string) => string; yFormat: (v: number) => string; valueFormat: (v: number) => string
  onBarClick?: (row: Record<string, any>, which: 'up' | 'down') => void
}) {
  const rows = data.map((d) => ({ ...d, [`__${down.key}`]: -Math.abs(d[down.key] ?? 0) }))
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={rows} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} stackOffset="sign" barCategoryGap="28%">
        <CartesianGrid vertical={false} />
        <XAxis dataKey={xKey} {...axis} tickFormatter={xFormat} interval="preserveStartEnd" minTickGap={8} />
        <YAxis {...axis} width={56} tickFormatter={(v: number) => yFormat(Math.abs(v))} />
        <Tooltip cursor={{ fill: 'rgba(0,0,0,0.035)' }} content={<ChartTooltip format={(n) => valueFormat(Math.abs(n))} labelFormat={xFormat} />} />
        <Bar dataKey={up.key} name={up.label} fill={up.color} stackId="m" radius={[4, 4, 0, 0]} maxBarSize={26} animationDuration={500} cursor={onBarClick ? 'pointer' : undefined} onClick={onBarClick ? (d: any) => onBarClick(d.payload ?? d, 'up') : undefined} />
        <Bar dataKey={`__${down.key}`} name={down.label} fill={down.color} stackId="m" radius={[4, 4, 0, 0]} maxBarSize={26} animationDuration={500} cursor={onBarClick ? 'pointer' : undefined} onClick={onBarClick ? (d: any) => onBarClick(d.payload ?? d, 'down') : undefined} />
      </BarChart>
    </ResponsiveContainer>
  )
}
