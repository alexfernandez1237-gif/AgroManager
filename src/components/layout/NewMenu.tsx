import { useState } from 'react'
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, CircleDollarSign, Hammer, Plus, Receipt, ShoppingCart, Tractor, UserPlus, Wallet } from 'lucide-react'
import { useUI, type Overlay } from './ui-state'
import { IconBox, Popover, type IconTone } from '@/components/ui'
import { cn } from '@/lib/utils'

export const ITEMS: { label: string; hint: string; icon: React.ReactNode; tone: IconTone; o: Overlay; key: string }[] = [
  { key: 'v', label: 'Venta', hint: 'Descuenta stock', icon: <Receipt />, tone: 'brand', o: { kind: 'sale' } },
  { key: 'c', label: 'Compra', hint: 'Suma stock', icon: <ShoppingCart />, tone: 'info', o: { kind: 'purchase' } },
  { key: 'i', label: 'Ingreso', hint: 'Entrada de dinero', icon: <ArrowDownLeft />, tone: 'positive', o: { kind: 'movement', type: 'ingreso' } },
  { key: 'e', label: 'Egreso', hint: 'Salida de dinero', icon: <ArrowUpRight />, tone: 'warning', o: { kind: 'movement', type: 'egreso' } },
  { key: 't', label: 'Transferencia', hint: 'Entre cuentas propias', icon: <ArrowLeftRight />, tone: 'transfer', o: { kind: 'movement', type: 'transferencia' } },
  { key: 'cb', label: 'Cobro', hint: 'De un cliente', icon: <CircleDollarSign />, tone: 'positive', o: { kind: 'payment', mode: 'cobro' } },
  { key: 'pg', label: 'Pago', hint: 'A un proveedor', icon: <Wallet />, tone: 'warning', o: { kind: 'payment', mode: 'pago' } },
  { key: 'co', label: 'Cosecha', hint: 'Kilos al depósito', icon: <Tractor />, tone: 'brand', o: { kind: 'harvest' } },
  { key: 'j', label: 'Jornales', hint: 'Trabajo de cuadrilla', icon: <Hammer />, tone: 'info', o: { kind: 'crewJob' } },
  { key: 'cl', label: 'Cliente', hint: 'Nuevo registro', icon: <UserPlus />, tone: 'neutral', o: { kind: 'client' } },
]

/** Botón "Nuevo" con las operaciones frecuentes, accesible desde cualquier pantalla. */
export function NewMenu({ collapsed, align = 'left' }: { collapsed?: boolean; align?: 'left' | 'right' }) {
  const { open } = useUI()
  const [show, setShow] = useState(false)
  return (
    <Popover
      open={show}
      onClose={() => setShow(false)}
      align={align}
      className="w-[340px] max-w-[calc(100vw-16px)] p-2"
      anchor={
        <button
          data-tour="new"
          onClick={() => setShow(!show)}
          title={collapsed ? 'Nuevo' : undefined}
          className={cn(
            'flex items-center gap-2 rounded-xl bg-brand-600 text-on-brand font-medium text-[13.5px] shadow-xs hover:bg-brand-700 active:scale-[0.98] transition-all cursor-pointer',
            collapsed ? 'size-9 justify-center mx-auto' : 'h-9 w-full px-3',
          )}
        >
          <Plus className="size-4" strokeWidth={2.4} />
          {!collapsed && <span className="flex-1 text-left">Nuevo registro</span>}
        </button>
      }
    >
      <div className="px-2 pt-1 pb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">Registrar</div>
      <div className="grid grid-cols-2 gap-1">
        {ITEMS.map((it) => (
          <button
            key={it.key}
            onClick={() => { setShow(false); open(it.o) }}
            className="flex items-center gap-2.5 rounded-xl px-2 py-2 text-left hover:bg-ink/[0.04] transition-colors cursor-pointer"
          >
            <IconBox tone={it.tone} size="sm">{it.icon}</IconBox>
            <span className="min-w-0">
              <span className="block text-[13px] font-medium text-ink leading-tight">{it.label}</span>
              <span className="block text-[11.5px] text-muted truncate">{it.hint}</span>
            </span>
          </button>
        ))}
      </div>
    </Popover>
  )
}
