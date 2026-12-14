import { useMemo } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { useStore } from '@/data/store'
import { productLabel, stockAt, stockLevels } from '@/data/selectors'
import { Button, Field, Input, Modal, NumberInput, Select, Tabs, useToast } from '@/components/ui'
import { kg } from '@/lib/format'
import { uid } from '@/lib/utils'
import { useForm, num, required } from '@/lib/useForm'

/** Ajuste manual de stock: merma, descarte, diferencia de inventario o la existencia inicial. */
export function StockAdjustForm({ productId, locationId, kg: kgPreset, direction, reason, onClose }: {
  productId?: string; locationId?: string; kg?: number; direction?: 'in' | 'out'; reason?: string; onClose: () => void
}) {
  const { db, insert, today } = useStore()
  const toast = useToast()
  const levels = useMemo(() => stockLevels(db), [db])
  // Arranca en el producto y la ubicación con más stock; al cambiar de producto, va a donde más hay.
  const locFor = (pid: string) => [...db.locations].sort((a, b) => stockAt(levels, pid, b.id) - stockAt(levels, pid, a.id))[0]?.id ?? ''
  const pidBest = [...db.products].sort((a, b) => Math.max(...db.locations.map((l) => stockAt(levels, b.id, l.id)), 0) - Math.max(...db.locations.map((l) => stockAt(levels, a.id, l.id)), 0))[0]?.id ?? ''
  const pid0 = productId ?? pidBest
  const f = useForm({ productId: pid0, locationId: locationId ?? locFor(pid0), direction: (direction ?? 'out') as 'in' | 'out', kg: (kgPreset ?? '') as number | '', reason: reason ?? '', date: today })
  const v = f.values
  const available = stockAt(levels, v.productId, v.locationId)
  const save = () => {
    const ok = f.validate({
      kg: (x) => (num(x) <= 0 ? 'Ingresá una cantidad mayor a cero' : v.direction === 'out' && num(x) > available ? `No podés descontar más de ${kg(available)}` : undefined),
      reason: required('El motivo'),
    })
    if (!ok) return
    insert('adjustments', { id: uid('aj-'), date: v.date, productId: v.productId, locationId: v.locationId, kg: v.direction === 'in' ? num(v.kg) : -num(v.kg), reason: v.reason.trim() })
    toast({ tone: 'success', title: 'Ajuste de stock registrado', description: `${v.direction === 'in' ? '+' : '−'}${kg(num(v.kg))} · ${productLabel(db.products.find((p) => p.id === v.productId))}` })
    onClose()
  }
  return (
    <Modal open onClose={onClose} title="Ajuste de stock" description="Registrá la mercadería que ya tenés (existencia inicial), mermas, descartes o diferencias de inventario." icon={<SlidersHorizontal className="size-4.5" />}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save}>Registrar ajuste</Button></>}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Producto"><Select value={v.productId} onChange={(e) => { f.set('productId', e.target.value); if (stockAt(levels, e.target.value, v.locationId) <= 0) f.set('locationId', locFor(e.target.value)) }}>{db.products.map((p) => <option key={p.id} value={p.id}>{productLabel(p)}</option>)}</Select></Field>
        <Field label="Ubicación" hint={`Disponible: ${kg(available)}`}><Select value={v.locationId} onChange={(e) => f.set('locationId', e.target.value)}>{db.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
        <Field label="Tipo de ajuste">
          <Tabs value={v.direction} onChange={(x) => f.set('direction', x)} items={[{ value: 'out', label: 'Salida (merma)' }, { value: 'in', label: 'Entrada' }]} />
        </Field>
        <Field label="Cantidad" required error={f.errors.kg}><NumberInput value={v.kg} onChange={(x) => f.set('kg', x)} suffix="kg" invalid={!!f.errors.kg} /></Field>
        <Field label="Fecha"><Input type="date" value={v.date} max={today} onChange={(e) => f.set('date', e.target.value)} /></Field>
        <Field label="Motivo" required error={f.errors.reason}><Input value={v.reason} onChange={(e) => f.set('reason', e.target.value)} placeholder="Ej.: Descarte por podredumbre" invalid={!!f.errors.reason} /></Field>
      </div>
    </Modal>
  )
}
