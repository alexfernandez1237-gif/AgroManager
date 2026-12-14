import { useMemo, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface Column<T> {
  key: string
  header: ReactNode
  cell: (row: T) => ReactNode
  sort?: (row: T) => string | number
  align?: 'left' | 'right' | 'center'
  className?: string
  /** oculta la columna debajo de este breakpoint */
  hideBelow?: 'sm' | 'md' | 'lg' | 'xl' | '2xl'
  width?: string
}

const hide = { sm: 'hidden sm:table-cell', md: 'hidden md:table-cell', lg: 'hidden lg:table-cell', xl: 'hidden xl:table-cell', '2xl': 'hidden 2xl:table-cell' }

export function DataTable<T extends { id: string }>({
  rows, columns, onRowClick, pageSize = 12, defaultSort, empty, footer, dense, rowClassName, initialPage = 0,
}: {
  rows: T[]
  columns: Column<T>[]
  onRowClick?: (row: T) => void
  pageSize?: number
  defaultSort?: { key: string; dir: 'asc' | 'desc' }
  empty?: ReactNode
  footer?: ReactNode
  dense?: boolean
  rowClassName?: (row: T) => string | undefined
  initialPage?: number
}) {
  const [sort, setSort] = useState(defaultSort ?? null)
  const [page, setPage] = useState(initialPage)

  const sorted = useMemo(() => {
    if (!sort) return rows
    const col = columns.find((c) => c.key === sort.key)
    if (!col?.sort) return rows
    const f = col.sort
    const out = [...rows].sort((a, b) => {
      const va = f(a)
      const vb = f(b)
      const r = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'es')
      return sort.dir === 'asc' ? r : -r
    })
    return out
  }, [rows, sort, columns])

  const pages = Math.max(1, Math.ceil(sorted.length / pageSize))
  const p = Math.min(page, pages - 1)
  const view = sorted.slice(p * pageSize, p * pageSize + pageSize)

  const toggle = (key: string) => {
    setPage(0)
    setSort((s) => (s?.key === key ? (s.dir === 'desc' ? { key, dir: 'asc' } : null) : { key, dir: 'desc' }))
  }

  return (
    <div className="min-w-0">
      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full text-[13px] border-separate border-spacing-0">
          <thead>
            <tr>
              {columns.map((c) => (
                <th
                  key={c.key}
                  style={{ width: c.width }}
                  className={cn(
                    'sticky top-0 bg-subtle text-[12px] font-medium text-muted border-b border-line whitespace-nowrap',
                    dense ? 'px-3 py-2' : 'px-4 py-2.5',
                    c.align === 'right' ? 'text-right' : c.align === 'center' ? 'text-center' : 'text-left',
                    c.hideBelow && hide[c.hideBelow],
                    c.className,
                  )}
                >
                  {c.sort ? (
                    <button type="button" onClick={() => toggle(c.key)} className={cn('inline-flex items-center gap-1 hover:text-ink cursor-pointer', c.align === 'right' && 'flex-row-reverse')}>
                      {c.header}
                      {sort?.key === c.key ? (sort.dir === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />) : <ChevronsUpDown className="size-3 opacity-40" />}
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {view.map((row) => (
              <tr
                key={row.id}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={cn('group transition-colors', onRowClick && 'cursor-pointer hover:bg-brand-50/40', rowClassName?.(row))}
              >
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={cn(
                      'border-b border-line/70 text-ink-2 align-middle',
                      dense ? 'px-3 py-2' : 'px-4 py-3',
                      c.align === 'right' ? 'text-right tabular' : c.align === 'center' ? 'text-center' : 'text-left',
                      c.hideBelow && hide[c.hideBelow],
                      c.className,
                    )}
                  >
                    {c.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {footer && view.length > 0 && <tfoot>{footer}</tfoot>}
        </table>
      </div>
      {rows.length === 0 && <div className="py-14">{empty ?? <p className="text-center text-muted text-[13px]">Sin resultados.</p>}</div>}
      {rows.length > pageSize && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 text-[12.5px] text-muted">
          <span className="tabular">
            {p * pageSize + 1}–{Math.min(sorted.length, (p + 1) * pageSize)} de {sorted.length}
          </span>
          <div className="flex items-center gap-1">
            <button type="button" aria-label="Página anterior" disabled={p === 0} onClick={() => setPage(p - 1)} className="size-8 grid place-items-center rounded-full border border-line bg-surface hover:bg-subtle disabled:opacity-40 cursor-pointer disabled:cursor-default">
              <ChevronLeft className="size-4" />
            </button>
            <span className="px-2 tabular">{p + 1} / {pages}</span>
            <button type="button" aria-label="Página siguiente" disabled={p >= pages - 1} onClick={() => setPage(p + 1)} className="size-8 grid place-items-center rounded-full border border-line bg-surface hover:bg-subtle disabled:opacity-40 cursor-pointer disabled:cursor-default">
              <ChevronRight className="size-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
