import { Sprout } from 'lucide-react'
import { useStore } from '@/data/store'
import { CROP_GROUPS, type CropGroup } from '@/data/types'
import { Button, Checkbox, Field, Input, Modal, NumberInput, Select, useToast } from '@/components/ui'
import { useForm, num, required } from '@/lib/useForm'
import { uid } from '@/lib/utils'

/** Alta y edición de un producto o cultivo. */
export function ProductForm({ id, onClose, onCreated, defaultOwn = true }: { id?: string; onClose: () => void; onCreated?: (id: string) => void; defaultOwn?: boolean }) {
  const { db, insert, update } = useStore()
  const toast = useToast()
  const ex = db.products.find((p) => p.id === id)
  const f = useForm({ name: ex?.name ?? '', variety: ex?.variety ?? '', crop: ex?.crop ?? ('Hortaliza' as CropGroup), own: ex?.own ?? defaultOwn, minStockKg: (ex?.minStockKg ?? '') as number | '', ivaRate: (ex?.ivaRate ?? 10.5) as number | '' })
  const v = f.values
  const save = () => {
    const dup = db.products.some((p) => p.id !== ex?.id && `${p.name} ${p.variety}`.trim().toLowerCase() === `${v.name} ${v.variety}`.trim().toLowerCase())
    if (!f.validate({ name: (x) => required('El nombre')(String(x).trim()) || (dup ? 'Ya existe ese producto con esa variedad' : undefined) })) return
    const data = { name: v.name.trim(), variety: v.variety.trim(), crop: v.crop, line: v.crop === 'Cebolla' ? ('Cebolla' as const) : ('Otros' as const), own: v.own, minStockKg: num(v.minStockKg), ivaRate: v.ivaRate === '' ? undefined : num(v.ivaRate) }
    if (ex) update('products', ex.id, data)
    else { const nid = uid('p-'); insert('products', { ...data, id: nid }); onCreated?.(nid) }
    toast({ tone: 'success', title: ex ? 'Producto actualizado' : 'Producto creado', description: `${data.name} ${data.variety}`.trim() })
    onClose()
  }
  return (
    <Modal open onClose={onClose} size="sm" icon={<Sprout className="size-4.5" />} title={ex ? 'Editar producto' : 'Nuevo producto o cultivo'}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save}>Guardar</Button></>}>
      <div className="grid gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Nombre" required error={f.errors.name}><Input value={v.name} onChange={(e) => f.set('name', e.target.value)} placeholder="Ej.: Trigo" invalid={!!f.errors.name} autoFocus /></Field>
          <Field label="Variedad / tipo"><Input value={v.variety} onChange={(e) => f.set('variety', e.target.value)} placeholder="Ej.: Pan, Valenciana…" /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tipo de cultivo"><Select value={v.crop} onChange={(e) => f.set('crop', e.target.value as CropGroup)}>{CROP_GROUPS.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="IVA"><Select value={String(v.ivaRate)} onChange={(e) => f.set('ivaRate', Number(e.target.value))}><option value="10.5">10,5 %</option><option value="21">21 %</option><option value="0">0 %</option></Select></Field>
        </div>
        <Field label="Stock mínimo" hint="Avisa cuando queda menos (0 = sin aviso)."><NumberInput value={v.minStockKg} onChange={(x) => f.set('minStockKg', x)} suffix="kg" /></Field>
        <Checkbox checked={v.own} onChange={(x) => f.set('own', x)} label="Lo producimos" description="Aparece para sembrar en los lotes." />
      </div>
    </Modal>
  )
}
