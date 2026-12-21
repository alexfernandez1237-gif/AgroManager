import type { ReactNode } from 'react'
import { Badge, IconBox, Tip, type IconTone } from '@/components/ui'
import type { PayStatus } from '@/data/selectors'
import type { TradeTerms } from '@/data/types'
import { date, kg, money, money2 } from '@/lib/format'
import { cn } from '@/lib/utils'

/** Fila visual de una operación comercial (compra o venta). */
/** `op` (opcional): la operación, para mostrar la cantidad en su unidad y el precio en su moneda. */
export function OperationRow({ number, date: d, party, product, kgs, price, total, settled, balance, status, extra, icon, tone, onClick, settledLabel, voided, inline, op, hideStatus }: {
  number: string; date: string; party: string; product: string; kgs: number; price: number; total: number; settled: number; balance: number
  status: PayStatus; extra?: ReactNode; icon: ReactNode; tone: IconTone; onClick: () => void; settledLabel: string; voided?: boolean
  /** Control editable en línea (p. ej. estado), se muestra debajo del cliente/proveedor. */
  inline?: ReactNode
  /** Oculta la etiqueta de cobro/pago (p. ej. consignación sin liquidar, que todavía no tiene importe a cobrar). */
  hideStatus?: boolean
  op?: Pick<TradeTerms, 'unit' | 'unitKg' | 'currency' | 'fxRate'> & { kg: number; pricePerKg: number }
}) {
  const usd = op?.currency === 'USD'
  const pct = total ? Math.min(100, (settled / total) * 100) : 0
  const barColor = status === 'Vencido' ? 'bg-negative' : pct >= 100 ? 'bg-positive' : 'bg-brand-500'
  return (
    <div className={cn('group relative w-full text-left grid grid-cols-[auto_1fr_auto] md:grid-cols-[36px_minmax(0,2fr)_minmax(0,1fr)_150px_170px] items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-ink/[0.025] transition-colors has-[button:focus-visible]:bg-ink/[0.025]', voided && 'opacity-55')}>
      <IconBox tone={tone}>{icon}</IconBox>
      <div className="min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          {/* El botón cubre toda la fila (::after): un solo control enfocable, sin anidar el selector de estado. */}
          <button type="button" onClick={onClick} className="text-[13.5px] font-medium text-ink truncate text-left cursor-pointer outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-brand-400/60">{party}</button>
          <span className="text-[12px] text-faint shrink-0">{number}</span>
        </div>
        <div className="text-[12px] text-muted truncate">{date(d)} · {product}</div>
        {inline && <div className="mt-1 relative z-10 w-fit">{inline}</div>}
      </div>
      <div className="hidden md:block min-w-0">
        <div className="text-[13px] text-ink-2 tabular">{op && op.unit !== 'kg' ? qtyText(op) : kg(kgs)}</div>
        <div className="text-[12px] text-muted tabular">{usd ? `US$\u00a0${op!.pricePerKg.toLocaleString('es-AR', { maximumFractionDigits: 3 })}` : money2(price)} / kg</div>
      </div>
      <div className="hidden md:block">
        {voided ? <span className="text-[12px] text-muted">Anulada</span> : (
          <Tip className="w-full relative z-10" content={<>{settledLabel}: {money(settled)} de {money(total)}{balance > 0 && <> · saldo {money(balance)}</>}</>}>
            <div className="w-full cursor-pointer" onClick={onClick}>
              <div className="flex justify-between text-[11.5px] mb-1"><span className="text-muted">{settledLabel}</span><span className="tabular text-ink-2">{Math.round(pct)}%</span></div>
              <div className="h-1.5 rounded-full bg-ink/[0.06] overflow-hidden"><div className={cn('h-full rounded-full transition-[width] duration-500', barColor)} style={{ width: `${pct}%` }} /></div>
            </div>
          </Tip>
        )}
      </div>
      <div className="text-right row-span-2 md:row-span-1">
        <div className={cn('text-[14px] font-semibold tabular whitespace-nowrap', voided ? 'line-through text-faint' : 'text-ink')}>{money(total)}</div>
        <div className="mt-0.5 flex flex-wrap justify-end gap-1 max-w-[7.5rem] ml-auto md:max-w-none">{usd && <Badge tone="info">US$ {Math.round(op!.kg * op!.pricePerKg).toLocaleString('es-AR')}</Badge>}{extra}{!voided && !hideStatus && status !== 'Pagado' && <Badge tone={status === 'Vencido' ? 'negative' : 'warning'}>{status === 'Pendiente' ? (settledLabel === 'Cobrado' ? 'A cobrar' : 'A pagar') : status}</Badge>}</div>
      </div>
    </div>
  )
}


/** Selector compacto con aspecto de etiqueta, para editar un estado sin abrir el formulario. */
export function InlineSelect<T extends string>({ value, options, onChange, tone = 'neutral', label }: {
  value: T; options: readonly T[]; onChange: (v: T) => void; tone?: 'neutral' | 'positive' | 'warning' | 'info' | 'negative'; label: string
}) {
  const tones = { neutral: 'bg-ink/[0.05] text-ink-2', positive: 'bg-positive-soft text-positive', warning: 'bg-warning-soft text-warning', info: 'bg-info-soft text-info', negative: 'bg-negative-soft text-negative' }
  return (
    <select
      aria-label={label}
      title={`${label}: cambiar`}
      value={value}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => onChange(e.target.value as T)}
      className={cn('h-6 rounded-full pl-2 pr-5 text-[11.5px] font-medium cursor-pointer appearance-none outline-none focus:ring-2 focus:ring-brand-400/40 bg-[length:12px_12px] bg-[position:right_4px_center] bg-no-repeat', tones[tone])}
      style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%239ca19a' stroke-width='2.5'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }}
    >
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  )
}

/** "1.200 bolsas de 20 kg" con el peso guardado en la operación. */
function qtyText(op: Pick<TradeTerms, 'unit' | 'unitKg'> & { kg: number }) {
  const n = op.kg / (op.unitKg || 1)
  const name = op.unit === 'bolsa20' ? 'bolsas de 20' : op.unit === 'bolsa25' ? 'bolsas de 25' : op.unit === 'bigbag' ? 'big bags' : op.unit === 't' ? 't' : 'kg'
  return `${n.toLocaleString('es-AR', { maximumFractionDigits: op.unit === 't' ? 2 : 1 })} ${name}`
}
