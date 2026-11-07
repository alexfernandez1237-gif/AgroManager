import { useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface KanbanColumn { id: string; title: string; hint?: string; tone: 'warning' | 'info' | 'positive' | 'neutral'; footer?: ReactNode }

const toneBar = { warning: 'bg-warning', info: 'bg-info', positive: 'bg-positive', neutral: 'bg-faint' }

/**
 * Tablero de columnas con arrastrar y soltar (HTML5). En pantallas táctiles cada
 * tarjeta ofrece un selector "Mover a…" como alternativa.
 */
export function Kanban<T extends { id: string }>({ columns, items, columnOf, renderCard, onMove, emptyText = 'Sin elementos' }: {
  columns: KanbanColumn[]
  items: T[]
  columnOf: (item: T) => string
  renderCard: (item: T) => ReactNode
  onMove: (item: T, toColumn: string) => void
  emptyText?: string
}) {
  const [dragId, setDragId] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const drop = (col: string) => {
    const it = items.find((x) => x.id === dragId)
    setDragId(null)
    setOver(null)
    if (it && columnOf(it) !== col) onMove(it, col)
  }
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3">
      {columns.map((c) => {
        const list = items.filter((x) => columnOf(x) === c.id)
        return (
          <div
            key={c.id}
            onDragOver={(e) => { e.preventDefault(); setOver(c.id) }}
            onDragLeave={() => setOver((o) => (o === c.id ? null : o))}
            onDrop={(e) => { e.preventDefault(); drop(c.id) }}
            className={cn('rounded-2xl bg-subtle border border-line/80 flex flex-col min-h-[220px] transition-colors', over === c.id && dragId && 'border-brand-400 bg-brand-50/60')}
          >
            <div className="px-3 pt-3 pb-2">
              <div className="flex items-center gap-2">
                <span className={cn('size-2 rounded-full', toneBar[c.tone])} />
                <span className="text-[13px] font-semibold text-ink">{c.title}</span>
                <span className="text-[11.5px] text-muted tabular ml-auto">{list.length}</span>
              </div>
              {c.hint && <div className="text-[11.5px] text-muted mt-0.5">{c.hint}</div>}
            </div>
            <div className="flex-1 flex flex-col gap-2 px-2 pb-2 max-h-[520px] overflow-y-auto scrollbar-thin">
              {list.map((it) => (
                <div
                  key={it.id}
                  draggable
                  onDragStart={(e) => { setDragId(it.id); e.dataTransfer.effectAllowed = 'move' }}
                  onDragEnd={() => { setDragId(null); setOver(null) }}
                  className={cn('rounded-xl bg-surface border border-line/80 shadow-card cursor-grab active:cursor-grabbing transition-opacity', dragId === it.id && 'opacity-40')}
                >
                  {renderCard(it)}
                  <div className="md:hidden border-t border-line/70 px-3 py-1.5">
                    <select aria-label="Mover a" value={c.id} onChange={(e) => onMove(it, e.target.value)} className="w-full bg-transparent text-[12px] text-muted outline-none">
                      {columns.map((x) => <option key={x.id} value={x.id}>{x.id === c.id ? 'Mover a…' : x.title}</option>)}
                    </select>
                  </div>
                </div>
              ))}
              {!list.length && <div className="flex-1 grid place-items-center rounded-xl border border-dashed border-line-strong/70 text-[12px] text-faint py-8 px-3 text-center">{dragId ? 'Soltá acá' : emptyText}</div>}
            </div>
            {c.footer && <div className="px-3 py-2 border-t border-line/70 text-[12px] text-muted">{c.footer}</div>}
          </div>
        )
      })}
    </div>
  )
}
