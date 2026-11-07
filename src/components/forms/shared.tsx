import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function SummaryBox({ rows }: { rows: { label: ReactNode; value: ReactNode; strong?: boolean; tone?: 'positive' | 'negative' | 'warning' | 'muted' }[] }) {
  return (
    <div className="rounded-xl border border-line bg-subtle px-4 py-3">
      {rows.map((r, i) => (
        <div key={i} className={cn('flex items-center justify-between gap-3 py-1.5 text-[13px]', r.strong && 'border-t border-line mt-1 pt-2.5')}>
          <span className={cn(r.strong ? 'text-ink font-medium' : 'text-muted')}>{r.label}</span>
          <span className={cn('tabular', r.strong ? 'text-[15px] font-semibold text-ink' : 'text-ink-2',
            r.tone === 'positive' && 'text-positive', r.tone === 'negative' && 'text-negative', r.tone === 'warning' && 'text-warning', r.tone === 'muted' && 'text-muted')}>
            {r.value}
          </span>
        </div>
      ))}
    </div>
  )
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <div className="sm:col-span-2 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-faint pt-1">{children}</div>
}
