import { HEAT } from '@/lib/palette'
/**
 * Visualizaciones "narrativas": mapa del dinero (Sankey), cascada del resultado,
 * calendario de calor y números animados.
 */
import { useEffect, useRef, useState } from 'react'
import type { DB } from '@/data/types'
import { inRange, isInternal, mvARS, type Range } from '@/data/selectors'
import { addDays, date, money, parseDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Tip } from '@/components/ui'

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
    map.set(name, (map.get(name) ?? 0) + mvARS(m))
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
  const shades = HEAT
  const months: { col: number; label: string }[] = []
  for (let w = 0; w < weeks; w++) {
    const d = parseDate(days[w * 7])
    if (d.getDate() <= 7) months.push({ col: w, label: d.toLocaleDateString('es-AR', { month: 'short' }).replace('.', '') })
  }
  return (
    // En pantallas angostas arranca mostrando lo más reciente (a la derecha), no lo de hace un año.
    <div className="overflow-x-auto scrollbar-thin" ref={(el) => { if (el && !el.dataset.scrolled) { el.scrollLeft = Math.max(0, ((el.firstElementChild as HTMLElement | null)?.offsetWidth ?? 0) - el.clientWidth); el.dataset.scrolled = '1' } }}>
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


export { MoneySankey } from './index'
