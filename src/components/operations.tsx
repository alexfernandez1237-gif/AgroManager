import type { ReactNode } from 'react'
import { Badge, IconBox, Tip, type IconTone } from '@/components/ui'
import type { PayStatus } from '@/data/selectors'
import { date, kg, money, money2 } from '@/lib/format'
import { cn } from '@/lib/utils'

/** Fila visual de una operación comercial (compra o venta). */
export function OperationRow({ number, date: d, party, product, kgs, price, total, settled, balance, status, extra, icon, tone, onClick, settledLabel, voided }: {
  number: string; date: string; party: string; product: string; kgs: number; price: number; total: number; settled: number; balance: number
  status: PayStatus; extra?: ReactNode; icon: ReactNode; tone: IconTone; onClick: () => void; settledLabel: string; voided?: boolean
}) {
  const pct = total ? Math.min(100, (settled / total) * 100) : 0
  const barColor = status === 'Vencido' ? 'bg-negative' : pct >= 100 ? 'bg-positive' : 'bg-brand-500'
  return (
    <button type="button" onClick={onClick} className={cn('group w-full text-left grid grid-cols-[auto_1fr_auto] md:grid-cols-[36px_minmax(0,2fr)_minmax(0,1fr)_150px_170px] items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-black/[0.025] transition-colors cursor-pointer', voided && 'opacity-55')}>
      <IconBox tone={tone}>{icon}</IconBox>
      <div className="min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[13.5px] font-medium text-ink truncate">{party}</span>
          <span className="text-[12px] text-faint shrink-0">{number}</span>
        </div>
        <div className="text-[12px] text-muted truncate">{date(d)} · {product}</div>
      </div>
      <div className="hidden md:block min-w-0">
        <div className="text-[13px] text-ink-2 tabular">{kg(kgs)}</div>
        <div className="text-[12px] text-muted tabular">{money2(price)} / kg</div>
      </div>
      <div className="hidden md:block">
        {voided ? <span className="text-[12px] text-muted">Anulada</span> : (
          <Tip className="w-full" content={<>{settledLabel}: {money(settled)} de {money(total)}{balance > 0 && <> · saldo {money(balance)}</>}</>}>
            <div className="w-full">
              <div className="flex justify-between text-[11.5px] mb-1"><span className="text-muted">{settledLabel}</span><span className="tabular text-ink-2">{Math.round(pct)}%</span></div>
              <div className="h-1.5 rounded-full bg-black/[0.06] overflow-hidden"><div className={cn('h-full rounded-full transition-[width] duration-500', barColor)} style={{ width: `${pct}%` }} /></div>
            </div>
          </Tip>
        )}
      </div>
      <div className="text-right row-span-2 md:row-span-1">
        <div className={cn('text-[14px] font-semibold tabular whitespace-nowrap', voided ? 'line-through text-faint' : 'text-ink')}>{money(total)}</div>
        <div className="mt-0.5 flex justify-end gap-1">{extra}{!voided && status !== 'Pagado' && <Badge tone={status === 'Vencido' ? 'negative' : 'warning'}>{status === 'Pendiente' ? (settledLabel === 'Cobrado' ? 'A cobrar' : 'A pagar') : status}</Badge>}</div>
      </div>
    </button>
  )
}

export function ListShell({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="divide-y divide-line/70">
      {children}
      {footer}
    </div>
  )
}
