/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Gráficos que usan recharts. Este archivo se descarga aparte (pesa ~400 KB):
 * las páginas importan los envoltorios diferidos de ./index, no este archivo.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Sankey, Tooltip, XAxis, YAxis } from 'recharts'
import type { DB } from '@/data/types'
import type { Range } from '@/data/selectors'
import { moneyShort, money } from '@/lib/format'
import { EXPENSE, INCOME, OTHER, SERIES } from '@/lib/palette'
import { moneyFlows } from './money'

/** Sin animaciones de entrada si el sistema pide reducir el movimiento. */
const animate = () => !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

interface TipItem { name?: string | number; value?: number | string; color?: string; dataKey?: string | number; payload?: Record<string, unknown> }

export function ChartTooltip({ active, payload, label, format = money, labelFormat }: {
  active?: boolean; payload?: TipItem[]; label?: string | number; format?: (n: number) => string; labelFormat?: (l: string) => string
}) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-xl border border-line bg-surface/95 backdrop-blur shadow-pop px-3 py-2 text-[12.5px] min-w-[160px]">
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

const axis = { tickLine: false, axisLine: false, tickMargin: 8 } as const

export function BarsChart({ data, xKey, series, height = 260, xFormat, yFormat = moneyShort, valueFormat = money, stacked, allTicks, onBarClick }: {
  data: Record<string, any>[]; xKey: string; series: { key: string; label: string; color: string }[]; height?: number | `${number}%`
  xFormat?: (v: string) => string; yFormat?: (v: number) => string; valueFormat?: (v: number) => string; stacked?: boolean; allTicks?: boolean
  /** Al hacer clic en una barra recibe la fila (p. ej. para filtrar por ese mes). */
  onBarClick?: (row: Record<string, any>) => void
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barGap={2} barCategoryGap="24%">
        <CartesianGrid vertical={false} />
        <XAxis dataKey={xKey} {...axis} tickFormatter={xFormat} interval={allTicks ? 0 : 'preserveEnd'} minTickGap={8} />
        <YAxis {...axis} width={64} tickFormatter={yFormat} />
        <Tooltip cursor={{ fill: 'rgba(0,0,0,0.035)' }} content={<ChartTooltip format={valueFormat} labelFormat={xFormat} />} />
        {series.map((s) => (
          <Bar key={s.key} isAnimationActive={animate()} animationDuration={500} dataKey={s.key} name={s.label} fill={s.color} cursor={onBarClick ? 'pointer' : undefined} onClick={onBarClick ? (d: any) => onBarClick(d.payload ?? d) : undefined} radius={stacked ? [0, 0, 0, 0] : [6, 6, 6, 6]} stackId={stacked ? 'a' : undefined} maxBarSize={28} stroke="var(--color-surface)" strokeWidth={stacked ? 1 : 0} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  )
}

/** Eje ajustado a los datos con pasos redondos (1, 2, 2,5 o 5 × 10ⁿ), unas 4 o 5 marcas. */
export function niceTicks(values: number[], count = 4, minStep = 1): number[] | undefined {
  const v = values.filter((x) => Number.isFinite(x))
  if (!v.length) return undefined
  let min = Math.min(...v), max = Math.max(...v)
  const nonNegative = min >= 0
  if (min === max) { min -= Math.abs(min) * 0.1 || 1; max += Math.abs(max) * 0.1 || 1 }
  if (nonNegative) min = Math.max(0, min)
  const raw = (max - min) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = Math.max(minStep, [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw)!)
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step
  const out: number[] = []
  for (let t = lo; t <= hi + step / 2; t += step) out.push(Math.round(t / step) * step)
  return out
}

export function AreaTrend({ data, xKey, series, height = 260, xFormat, yFormat = moneyShort, valueFormat = money, fitDomain, hideY, labelFormat }: {
  data: Record<string, any>[]; xKey: string; series: { key: string; label: string; color: string }[]; height?: number | `${number}%`
  xFormat?: (v: string) => string; yFormat?: (v: number) => string; valueFormat?: (v: number) => string; fitDomain?: boolean; hideY?: boolean; labelFormat?: (v: string) => string
}) {
  const ticks = fitDomain ? niceTicks(data.flatMap((d) => series.map((s) => Number(d[s.key])))) : undefined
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
        <YAxis {...axis} width={hideY ? 0 : 76} hide={hideY} tickFormatter={yFormat} domain={ticks ? [ticks[0], ticks.at(-1)!] : undefined} ticks={ticks} />
        <Tooltip cursor={{ stroke: 'var(--color-line-strong)', strokeWidth: 1 }} content={<ChartTooltip format={valueFormat} labelFormat={labelFormat ?? xFormat} />} />
        {series.map((s) => (
          <Area baseValue={fitDomain ? 'dataMin' : undefined} key={s.key} isAnimationActive={animate()} animationDuration={500} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} fill={`url(#g-${s.key})`} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--color-surface)' }} />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  )
}

export function LinesChart({ data, xKey, series, height = 260, xFormat, yFormat = moneyShort, valueFormat = money, minTickGap = 8, labelFormat }: {
  data: Record<string, any>[]; xKey: string; series: { key: string; label: string; color: string; dashed?: boolean }[]; height?: number
  xFormat?: (v: string) => string; yFormat?: (v: number) => string; valueFormat?: (v: number) => string; minTickGap?: number; labelFormat?: (v: string) => string
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey={xKey} {...axis} tickFormatter={xFormat} interval="preserveStartEnd" minTickGap={minTickGap} />
        <YAxis {...axis} width={64} tickFormatter={yFormat} />
        <Tooltip cursor={{ stroke: 'var(--color-line-strong)', strokeWidth: 1 }} content={<ChartTooltip format={valueFormat} labelFormat={labelFormat ?? xFormat} />} />
        {series.map((s) => (
          <Line key={s.key} isAnimationActive={animate()} animationDuration={500} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? '4 4' : undefined} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--color-surface)' }} connectNulls />
        ))}
      </LineChart>
    </ResponsiveContainer>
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
        <XAxis dataKey={xKey} {...axis} tickFormatter={xFormat} interval="preserveEnd" minTickGap={8} />
        <YAxis {...axis} width={56} tickFormatter={(v: number) => yFormat(Math.abs(v))} />
        <Tooltip cursor={{ fill: 'rgba(0,0,0,0.035)' }} content={<ChartTooltip format={(n) => valueFormat(Math.abs(n))} labelFormat={xFormat} />} />
        <Bar dataKey={up.key} name={up.label} fill={up.color} stackId="m" radius={[6, 6, 0, 0]} maxBarSize={26} isAnimationActive={animate()} animationDuration={500} cursor={onBarClick ? 'pointer' : undefined} onClick={onBarClick ? (d: any) => onBarClick(d.payload ?? d, 'up') : undefined} />
        <Bar dataKey={`__${down.key}`} name={down.label} fill={down.color} stackId="m" radius={[6, 6, 0, 0]} maxBarSize={26} isAnimationActive={animate()} animationDuration={500} cursor={onBarClick ? 'pointer' : undefined} onClick={onBarClick ? (d: any) => onBarClick(d.payload ?? d, 'down') : undefined} />
      </BarChart>
    </ResponsiveContainer>
  )
}

export function MoneySankey({ db, range, height = 360 }: { db: DB; range: Range; height?: number }) {
  const data = useMemo(() => {
    const { ins, outs, totalIn, totalOut } = moneyFlows(db, range)
    const nodes: { name: string; kind: 'in' | 'hub' | 'out' | 'save' | 'deficit' }[] = []
    const links: { source: number; target: number; value: number }[] = []
    for (const [n] of ins) nodes.push({ name: n, kind: 'in' })
    if (totalOut > totalIn) nodes.push({ name: 'Saldo de las cuentas', kind: 'deficit' })
    const hub = nodes.length
    nodes.push({ name: 'Caja y bancos', kind: 'hub' })
    ins.forEach(([, v], i) => links.push({ source: i, target: hub, value: v }))
    if (totalOut > totalIn) links.push({ source: hub - 1, target: hub, value: totalOut - totalIn })
    for (const [n, v] of outs) { nodes.push({ name: n, kind: 'out' }); links.push({ source: hub, target: nodes.length - 1, value: v }) }
    if (totalIn > totalOut) { nodes.push({ name: 'Queda en cuentas', kind: 'save' }); links.push({ source: hub, target: nodes.length - 1, value: totalIn - totalOut }) }
    return { nodes, links, totalIn, totalOut }
  }, [db, range])

  const color = (k: string, i: number) => (k === 'in' ? INCOME : k === 'hub' ? 'var(--color-ink)' : k === 'save' ? SERIES[1] : k === 'deficit' ? 'var(--color-negative)' : [EXPENSE, SERIES[2], SERIES[3], SERIES[5], SERIES[4], OTHER][i % 6])
  // En pantallas angostas el diagrama no entra: se muestra como dos listas con barras.
  const box = useRef<HTMLDivElement>(null)
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const check = () => setNarrow(el.clientWidth < 560)
    check()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check)
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [data.links.length, narrow])
  if (!data.links.length) return <p className="text-[13px] text-muted py-10 text-center">Sin movimientos en el período.</p>
  if (narrow) {
    const ins = data.nodes.map((n, i) => ({ ...n, i })).filter((n) => n.kind === 'in')
    const deficit = data.nodes.findIndex((n) => n.kind === 'deficit')
    const outs = data.nodes.map((n, i) => ({ ...n, i })).filter((n) => n.kind === 'out' || n.kind === 'save')
    const val = (i: number) => data.links.find((l) => l.source === i || l.target === i)?.value ?? 0
    const max = Math.max(...[...ins, ...outs].map((n) => val(n.i)), 1)
    const group = (title: string, total: number, xs: typeof ins, colorOf: (n: (typeof ins)[number], k: number) => string) => (
      <div>
        <div className="flex items-baseline justify-between text-[13px] mb-2"><span className="font-semibold text-ink">{title}</span><span className="font-semibold tabular text-ink">{money(total)}</span></div>
        <ul className="grid gap-2.5">
          {xs.map((n, k) => (
            <li key={n.name}>
              <div className="flex items-baseline justify-between gap-3 text-[12.5px]"><span className="text-ink-2 min-w-0">{n.name}</span><span className="tabular text-muted shrink-0">{moneyShort(val(n.i))}</span></div>
              <div className="mt-1 h-2 rounded-full bg-ink/[0.05] overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.max(2, (val(n.i) / max) * 100)}%`, background: colorOf(n, k) }} /></div>
            </li>
          ))}
        </ul>
      </div>
    )
    return (
      <div ref={box} className="grid gap-5 py-1">
        {group('Entró a caja y bancos', ins.reduce((t, n) => t + val(n.i), 0), ins, () => INCOME)}
        {group('Salió', data.totalOut, outs, (n, k) => color(n.kind, k))}
        {deficit >= 0 && <p className="text-[12.5px] text-muted -mt-1">Salió más de lo que entró: <span className="font-medium text-negative tabular">{moneyShort(val(deficit))}</span> se pagaron con plata que ya había en las cuentas.</p>}
      </div>
    )
  }
  const outIndex = (name: string) => data.nodes.filter((x) => x.kind === 'out').findIndex((x) => x.name === name)
  const NodeShape = (p: any) => {
    const n = p.payload as { name: string; kind: string; value: number }
    if (!n) return null
    const left = n.kind === 'in' || n.kind === 'deficit'
    const hub = n.kind === 'hub'
    const lx = left ? p.x - 8 : p.x + p.width + 8
    return (
      <g>
        <rect x={p.x} y={p.y} width={p.width} height={Math.max(2, p.height)} rx={3} fill={color(n.kind, outIndex(n.name))} />
        {!hub && (
          <text x={lx} y={p.y + p.height / 2 - 6} textAnchor={left ? 'end' : 'start'} dominantBaseline="middle" style={{ fill: 'var(--color-ink-2)' }} fontSize={12}>
            <tspan fontWeight={500}>{n.name}</tspan>
            <tspan x={lx} dy={15} style={{ fill: 'var(--color-muted)' }} fontSize={11.5}>{moneyShort(n.value)}</tspan>
          </text>
        )}
        {hub && <text x={p.x + p.width / 2} y={p.y - 8} textAnchor="middle" fontSize={11.5} fontWeight={600} style={{ fill: 'var(--color-muted)' }}>Caja y bancos</text>}
      </g>
    )
  }
  const LinkShape = (p: any) => {
    const src = p.payload?.source
    const tgt = p.payload?.target
    if (!src || !tgt) return null
    const node = src.kind === 'hub' ? tgt : src
    const c = color(node.kind, outIndex(node.name))
    return (
      <path d={`M${p.sourceX},${p.sourceY} C${p.sourceControlX},${p.sourceY} ${p.targetControlX},${p.targetY} ${p.targetX},${p.targetY}`}
        fill="none" stroke={c} strokeOpacity={0.28} strokeWidth={Math.max(1, p.linkWidth)} className="transition-[stroke-opacity] hover:[stroke-opacity:0.55]" />
    )
  }
  return (
    <div ref={box}>
    <ResponsiveContainer width="100%" height={height}>
      <Sankey data={data} nodePadding={18} nodeWidth={10} margin={{ top: 22, right: 170, bottom: 10, left: 170 }} node={<NodeShape />} link={<LinkShape />} iterations={0} sort={false}>
        <Tooltip content={({ active, payload }: any) => {
          if (!active || !payload?.length) return null
          const pl = payload[0].payload
          const label = pl.source && pl.target ? `${pl.source.name} → ${pl.target.name}` : pl.name
          return <div className="rounded-xl border border-line bg-surface shadow-pop px-3 py-2 text-[12.5px]"><div className="text-muted">{label}</div><div className="font-semibold tabular">{money(pl.value)}</div></div>
        }} />
      </Sankey>
    </ResponsiveContainer>
    </div>
  )
}
