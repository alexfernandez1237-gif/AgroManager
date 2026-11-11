/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Visualizaciones "narrativas": mapa del dinero (Sankey), cascada del resultado,
 * calendario de calor y números animados.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Sankey, Tooltip, XAxis, YAxis } from 'recharts'
import type { DB } from '@/data/types'
import { crewJobTotal, inRange, isInternal, purchaseTotal, saleTotal, type Range } from '@/data/selectors'
import { addDays, date, money, moneyShort, parseDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Tip } from '@/components/ui'
import { EXPENSE, INCOME, OTHER, SERIES } from './index'

// ───────────────────────── Números animados ─────────────────────────
export function CountUp({ value, format = money, ms = 900 }: { value: number; format?: (n: number) => string; ms?: number }) {
  const [shown, setShown] = useState(value)
  const from = useRef(value)
  const first = useRef(true)
  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const start = first.current ? value * 0.6 : from.current
    first.current = false
    if (reduce || start === value) { setShown(value); from.current = value; return }
    let raf = 0
    const t0 = performance.now()
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / ms)
      const e = 1 - Math.pow(1 - k, 3)
      setShown(start + (value - start) * e)
      if (k < 1) raf = requestAnimationFrame(tick)
      else from.current = value
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, ms])
  return <>{format(Math.round(shown))}</>
}

// ───────────────────────── Mapa del dinero (Sankey) ─────────────────────────
export function moneyFlows(db: DB, r: Range) {
  const inc = new Map<string, number>()
  const exp = new Map<string, number>()
  for (const m of db.movements) {
    if (!inRange(m.date, r) || isInternal(m)) continue
    const name = db.categories.find((c) => c.id === m.categoryId)?.name ?? 'Otros'
    const map = m.type === 'ingreso' ? inc : exp
    map.set(name, (map.get(name) ?? 0) + m.amount)
  }
  const top = (m: Map<string, number>, n: number, other: string) => {
    const xs = [...m.entries()].sort((a, b) => b[1] - a[1])
    const head = xs.slice(0, n)
    const rest = xs.slice(n).reduce((s, [, v]) => s + v, 0)
    return rest > 0 ? [...head, [other, rest] as [string, number]] : head
  }
  const ins = top(inc, 4, 'Otros ingresos')
  const outs = top(exp, 6, 'Otros gastos')
  const totalIn = ins.reduce((s, [, v]) => s + v, 0)
  const totalOut = outs.reduce((s, [, v]) => s + v, 0)
  return { ins, outs, totalIn, totalOut }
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

  if (!data.links.length) return <p className="text-[13px] text-muted py-10 text-center">Sin movimientos en el período.</p>
  const color = (k: string, i: number) => (k === 'in' ? INCOME : k === 'hub' ? 'var(--color-ink)' : k === 'save' ? SERIES[1] : k === 'deficit' ? '#c8423b' : [EXPENSE, SERIES[2], SERIES[3], SERIES[5], '#b48a3c', OTHER][i % 6])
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
    <ResponsiveContainer width="100%" height={height}>
      <Sankey data={data} nodePadding={18} nodeWidth={10} margin={{ top: 22, right: 170, bottom: 10, left: 170 }} node={<NodeShape />} link={<LinkShape />} iterations={0} sort={false}>
        <Tooltip content={({ active, payload }: any) => {
          if (!active || !payload?.length) return null
          const pl = payload[0].payload
          const label = pl.source && pl.target ? `${pl.source.name} → ${pl.target.name}` : pl.name
          return <div className="rounded-lg border border-line bg-surface shadow-pop px-3 py-2 text-[12.5px]"><div className="text-muted">{label}</div><div className="font-semibold tabular">{money(pl.value)}</div></div>
        }} />
      </Sankey>
    </ResponsiveContainer>
  )
}

// ───────────────────────── Cascada del resultado ─────────────────────────
export function resultSteps(db: DB, r: Range) {
  const sales = db.sales.filter((s) => s.status !== 'Anulada' && inRange(s.date, r))
  const ventas = sales.reduce((s, x) => s + saleTotal(x), 0)
  const gastosVenta = sales.reduce((s, x) => s + (x.expenses || 0), 0)
  const compras = db.purchases.filter((p) => inRange(p.date, r)).reduce((s, p) => s + purchaseTotal(p), 0)
  const jornales = db.crewJobs.filter((j) => inRange(j.date, r)).reduce((s, j) => s + crewJobTotal(j), 0)
  let produccion = 0, estructura = 0, otros = 0
  for (const m of db.movements) {
    if (!inRange(m.date, r) || m.link || isInternal(m)) continue
    if (m.type === 'ingreso') otros += m.amount
    else if (m.activity === 'Producción propia') produccion += m.amount
    else estructura += m.amount
  }
  return [
    { label: 'Ventas', value: ventas, hint: 'Facturado en el período (devengado)' },
    { label: 'Otros ingresos', value: otros, hint: 'Servicios y otros ingresos no vinculados a ventas' },
    { label: 'Gastos de venta', value: -gastosVenta, hint: 'Fletes y comisiones a cargo de la empresa' },
    { label: 'Compras', value: -compras, hint: 'Mercadería comprada a terceros, con flete' },
    { label: 'Jornales', value: -jornales, hint: 'Trabajos de cuadrilla devengados' },
    { label: 'Producción', value: -produccion, hint: 'Insumos, riego, combustible y otros costos de campo' },
    { label: 'Estructura', value: -estructura, hint: 'Sueldos, impuestos y gastos administrativos' },
  ]
}

export function Waterfall({ db, range, height = 300 }: { db: DB; range: Range; height?: number }) {
  const rows = useMemo(() => {
    const steps = resultSteps(db, range)
    let acc = 0
    const out = steps.map((s) => {
      const start = acc
      acc += s.value
      return { ...s, base: Math.min(start, acc), size: Math.abs(s.value), kind: s.value >= 0 ? 'up' : 'down', end: acc }
    })
    out.push({ label: 'Resultado', value: acc, hint: 'Ventas y otros ingresos menos todos los costos', base: Math.min(0, acc), size: Math.abs(acc), kind: 'total', end: acc })
    return out
  }, [db, range])
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={rows} margin={{ top: 22, right: 8, left: 0, bottom: 0 }} barCategoryGap="22%">
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} interval={0} />
        <YAxis tickLine={false} axisLine={false} width={64} tickFormatter={moneyShort} />
        <Tooltip cursor={{ fill: 'rgba(0,0,0,0.035)' }} content={({ active, payload }: any) => {
          if (!active || !payload?.length) return null
          const r = payload[0].payload
          return <div className="rounded-lg border border-line bg-surface shadow-pop px-3 py-2 text-[12.5px] max-w-[240px]"><div className="font-medium text-ink">{r.label}</div><div className={cn('font-semibold tabular', r.value >= 0 ? 'text-positive' : 'text-ink')}>{r.value >= 0 ? '+' : '−'} {money(Math.abs(r.value))}</div><div className="text-muted mt-0.5">{r.hint}</div></div>
        }} />
        <Bar dataKey="base" stackId="w" fill="transparent" isAnimationActive={false} />
        <Bar dataKey="size" stackId="w" radius={[4, 4, 4, 4]} animationDuration={600}>
          {rows.map((r) => <Cell key={r.label} fill={r.kind === 'total' ? (r.value >= 0 ? SERIES[1] : '#c8423b') : r.kind === 'up' ? INCOME : EXPENSE} />)}
          <LabelList dataKey="value" position="top" formatter={(v: any) => (v ? moneyShort(Number(v)) : '')} style={{ fontSize: 11, fill: 'var(--color-muted)' }} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

// ───────────────────────── Calendario de calor ─────────────────────────
export function CalendarHeatmap({ values, today, weeks = 53, format = money, onDay, label = 'Ventas' }: {
  values: Map<string, number>; today: string; weeks?: number; format?: (n: number) => string; onDay?: (iso: string) => void; label?: string
}) {
  const end = parseDate(today)
  const endOffset = (end.getDay() + 6) % 7
  const start = addDays(today, -(weeks * 7 - 1) + (6 - endOffset))
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i))
  const max = Math.max(1, ...[...values.values()])
  const level = (v: number) => (v <= 0 ? 0 : v < max * 0.15 ? 1 : v < max * 0.35 ? 2 : v < max * 0.6 ? 3 : 4)
  const shades = ['var(--color-line)', '#bfe3cd', '#7fc59f', '#3a9f6c', '#1f6b47']
  const months: { col: number; label: string }[] = []
  for (let w = 0; w < weeks; w++) {
    const d = parseDate(days[w * 7])
    if (d.getDate() <= 7) months.push({ col: w, label: d.toLocaleDateString('es-AR', { month: 'short' }).replace('.', '') })
  }
  return (
    <div className="overflow-x-auto scrollbar-thin">
      <div className="inline-block min-w-full">
        <div className="relative h-4 ml-7 text-[10.5px] text-faint">
          {months.map((m) => <span key={m.col} className="absolute" style={{ left: m.col * 15 }}>{m.label}</span>)}
        </div>
        <div className="flex gap-[3px]">
          <div className="grid grid-rows-7 gap-[3px] text-[10px] text-faint pr-1 w-6">{['L', '', 'M', '', 'V', '', ''].map((d, i) => <span key={i} className="h-3 leading-3">{d}</span>)}</div>
          <div className="grid grid-flow-col grid-rows-7 gap-[3px]">
            {days.map((d) => {
              const v = values.get(d) ?? 0
              const future = d > today
              return (
                <Tip key={d} content={<>{date(d)}: <b>{v ? format(v) : 'sin ' + label.toLowerCase()}</b></>}>
                  <button type="button" disabled={future || !onDay} onClick={() => onDay?.(d)} aria-label={`${date(d)} ${v ? format(v) : ''}`}
                    className={cn('size-3 rounded-[3px] transition-transform hover:scale-125', future && 'opacity-30', onDay && !future && 'cursor-pointer')} style={{ background: shades[future ? 0 : level(v)] }} />
                </Tip>
              )
            })}
          </div>
        </div>
        <div className="flex items-center gap-1.5 justify-end mt-2 text-[11px] text-muted">Menos {shades.map((s, i) => <span key={i} className="size-3 rounded-[3px]" style={{ background: s }} />)} Más</div>
      </div>
    </div>
  )
}

