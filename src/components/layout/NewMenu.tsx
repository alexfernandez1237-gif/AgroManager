import { useState } from 'react'
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Beef, CircleDollarSign, Container, FileCheck2, Hammer, LineChart, Package, Plus, Receipt, ShoppingCart, SprayCan, Tractor, UserPlus, Wallet } from 'lucide-react'
import { useUI, type Overlay } from './ui-state'
import { useStore } from '@/data/store'
import type { BusinessRole, CollectionKey } from '@/data/types'
import { IconBox, Popover, type IconTone } from '@/components/ui'

export const ITEMS: { label: string; hint: string; icon: React.ReactNode; tone: IconTone; o: Overlay; key: string; coll: CollectionKey; roles?: BusinessRole[] }[] = [
  { key: 'v', coll: 'sales', label: 'Venta', hint: 'Descuenta stock', icon: <Receipt />, tone: 'brand', o: { kind: 'sale' } },
  { key: 'f', coll: 'invoices', label: 'Factura', hint: 'Electrónica, ARCA', icon: <FileCheck2 />, tone: 'brand', o: { kind: 'invoice' } },
  { key: 'c', coll: 'purchases', label: 'Compra', hint: 'Suma stock', icon: <ShoppingCart />, tone: 'info', o: { kind: 'purchase' } },
  { key: 'i', coll: 'movements', label: 'Ingreso', hint: 'Entrada de dinero', icon: <ArrowDownLeft />, tone: 'positive', o: { kind: 'movement', type: 'ingreso' } },
  { key: 'e', coll: 'movements', label: 'Egreso', hint: 'Salida de dinero', icon: <ArrowUpRight />, tone: 'warning', o: { kind: 'movement', type: 'egreso' } },
  { key: 't', coll: 'movements', label: 'Transferencia', hint: 'Entre cuentas propias', icon: <ArrowLeftRight />, tone: 'transfer', o: { kind: 'movement', type: 'transferencia' } },
  { key: 'cb', coll: 'movements', label: 'Cobro', hint: 'De un cliente', icon: <CircleDollarSign />, tone: 'positive', o: { kind: 'payment', mode: 'cobro' } },
  { key: 'pg', coll: 'movements', label: 'Pago', hint: 'A un proveedor', icon: <Wallet />, tone: 'warning', o: { kind: 'payment', mode: 'pago' } },
  { key: 'co', coll: 'harvests', label: 'Cosecha', hint: 'Kilos al depósito', icon: <Tractor />, tone: 'brand', o: { kind: 'harvest' }, roles: ['productor'] },
  { key: 'lb', coll: 'fieldTasks', label: 'Labor', hint: 'Siembra, pulverización…', icon: <SprayCan />, tone: 'positive', o: { kind: 'task' }, roles: ['productor'] },
  { key: 'em', coll: 'packRuns', label: 'Empaque', hint: 'Partida del galpón', icon: <Package />, tone: 'info', o: { kind: 'packRun' }, roles: ['empacador'] },
  { key: 'hc', coll: 'herdMoves', label: 'Hacienda', hint: 'Altas, bajas, ventas', icon: <Beef />, tone: 'warning', o: { kind: 'herd' }, roles: ['ganadero'] },
  { key: 'cg', coll: 'loads', label: 'Carga', hint: 'Camión y papeles', icon: <Container />, tone: 'neutral', o: { kind: 'load' } },
  { key: 'pm', coll: 'marketPrices', label: 'Precios', hint: 'Precio del día', icon: <LineChart />, tone: 'info', o: { kind: 'price' } },
  { key: 'j', coll: 'crewJobs', label: 'Jornales', hint: 'Cuadrilla o empleado', icon: <Hammer />, tone: 'info', o: { kind: 'crewJob' } },
  { key: 'cl', coll: 'clients', label: 'Cliente', hint: 'Nuevo registro', icon: <UserPlus />, tone: 'neutral', o: { kind: 'client' } },
]
/** Accesos de "Nuevo registro" según los roles del negocio (como el menú) y lo que el usuario puede cargar. */
export function useNewItems() {
  const { db, can } = useStore()
  const roles = db.settings.businessRoles
  return ITEMS.filter((i) => can(i.coll) && (!i.roles || !roles?.length || i.roles.some((r) => roles.includes(r))))
}

/** Botón "Registrar" con las operaciones frecuentes, accesible desde cualquier pantalla. */
export function NewMenu({ align = 'right' }: { variant?: 'pill'; align?: 'left' | 'right' }) {
  const { open } = useUI()
  const [show, setShow] = useState(false)
  const items = useNewItems()
  if (!items.length) return null
  return (
    <Popover
      open={show}
      onClose={() => setShow(false)}
      align={align}
      className="w-[380px] max-w-[calc(100vw-16px)] p-2"
      anchor={
        <button
          type="button"
          onClick={() => setShow(!show)}
          aria-expanded={show}
          aria-label="Registrar"
          className="h-9 inline-flex items-center gap-1.5 rounded-full bg-lime text-bar font-semibold text-[13.5px] px-2.5 xl:px-4 hover:brightness-95 active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
        >
          <Plus className="size-4" strokeWidth={2.4} />
          <span className="max-xl:hidden">Registrar</span>
        </button>
      }
    >
      <div className="px-2 pt-1 pb-2 text-[12px] font-medium text-faint">¿Qué querés registrar?</div>
      <div className="grid grid-cols-2 gap-1">
        {items.map((it) => (
          <button
            key={it.key}
            type="button"
            onClick={() => { setShow(false); open(it.o) }}
            className="flex items-center gap-2.5 rounded-2xl px-2 py-2 text-left hover:bg-ink/[0.04] transition-colors cursor-pointer"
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
