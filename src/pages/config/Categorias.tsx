import { useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, Pencil, Plus, Tags, Trash2 } from 'lucide-react'
import { useStore } from '@/data/store'
import { mvARS } from '@/data/selectors'
import { useUndoableRemove } from '@/lib/useUndo'
import type { MovementType } from '@/data/types'
import { Button, Card, CardHeader, Field, Input, Modal, PageHeader, Select, useConfirm, useToast } from '@/components/ui'
import { money, plural } from '@/lib/format'
import { cn, uid } from '@/lib/utils'
import { useForm } from '@/lib/useForm'

function CategoryForm({ id, type, onClose }: { id?: string; type?: MovementType; onClose: () => void }) {
  const { db, insert, update } = useStore()
  const toast = useToast()
  const ex = db.categories.find((c) => c.id === id)
  const f = useForm({ name: ex?.name ?? '', type: (ex?.type ?? type ?? 'egreso') as MovementType })
  const save = () => {
    if (!f.validate({ name: (x) => (!String(x).trim() ? 'Ingresá un nombre' : db.categories.some((c) => c.id !== id && c.name.toLowerCase() === String(x).trim().toLowerCase()) ? 'Ya existe esa categoría' : undefined) })) return
    if (ex) update('categories', ex.id, { name: f.values.name.trim() })
    else insert('categories', { id: uid('c-'), name: f.values.name.trim(), type: f.values.type })
    toast({ tone: 'success', title: ex ? 'Categoría actualizada' : 'Categoría creada' })
    onClose()
  }
  return (
    <Modal open onClose={onClose} size="sm" icon={<Tags className="size-4.5" />} title={ex ? 'Editar categoría' : 'Nueva categoría'} footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save}>Guardar</Button></>}>
      <div className="grid gap-4">
        <Field label="Nombre" required error={f.errors.name}><Input value={f.values.name} onChange={(e) => f.set('name', e.target.value)} autoFocus invalid={!!f.errors.name} /></Field>
        <Field label="Tipo" hint={ex ? 'El tipo no se puede cambiar.' : undefined}><Select disabled={!!ex} value={f.values.type} onChange={(e) => f.set('type', e.target.value as MovementType)}><option value="ingreso">Ingreso</option><option value="egreso">Egreso</option></Select></Field>
      </div>
    </Modal>
  )
}

export function Categorias() {
  const { db } = useStore()
  const confirm = useConfirm()
  const undoRemove = useUndoableRemove()
  const toast = useToast()
  const [form, setForm] = useState<{ id?: string; type?: MovementType } | null>(null)
  const usage = (id: string) => db.movements.filter((m) => m.categoryId === id)
  const del = async (id: string, name: string) => {
    const n = usage(id).length
    if (n) { toast({ tone: 'error', title: 'No se puede eliminar', description: `"${name}" tiene ${plural(n, 'movimiento', 'movimientos')} asociados.` }); return }
    if (await confirm({ title: 'Eliminar categoría', description: <>Se eliminará <b>{name}</b>.</>, danger: true, confirmLabel: 'Eliminar' })) { undoRemove('categories', id, 'Categoría eliminada') }
  }
  return (
    <div>
      <PageHeader title="Categorías" description="Clasificación de ingresos y egresos usada en movimientos, informes y gráficos." actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setForm({})}>Nueva categoría</Button>} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {(['ingreso', 'egreso'] as const).map((t) => (
          <Card key={t} className="overflow-hidden">
            <CardHeader title={<span className="flex items-center gap-2">{t === 'ingreso' ? <ArrowDownLeft className="size-4 text-positive" /> : <ArrowUpRight className="size-4 text-warning" />}{t === 'ingreso' ? 'Categorías de ingreso' : 'Categorías de egreso'}</span>} actions={<Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setForm({ type: t })}>Agregar</Button>} />
            <ul className="divide-y divide-line border-t border-line">
              {db.categories.filter((c) => c.type === t).map((c) => {
                const u = usage(c.id)
                return (
                  <li key={c.id} className="group flex items-center gap-3 px-5 py-2.5 hover:bg-subtle">
                    <span className={cn('size-2 shrink-0 rounded-full', t === 'ingreso' ? 'bg-positive' : 'bg-warning')} />
                    <span className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center sm:gap-3">
                      <span className="flex-1 text-[13.5px] text-ink">{c.name}</span>
                      <span className="text-[12px] text-muted tabular">{u.length} mov. · {money(u.reduce((s, m) => s + mvARS(m), 0))}</span>
                    </span>
                    <Button size="icon-sm" variant="ghost" aria-label="Editar" onClick={() => setForm({ id: c.id })}><Pencil className="size-3.5" /></Button>
                    <Button size="icon-sm" variant="ghost" aria-label="Eliminar" onClick={() => del(c.id, c.name)}><Trash2 className="size-3.5 text-negative" /></Button>
                  </li>
                )
              })}
            </ul>
          </Card>
        ))}
      </div>
      {form && <CategoryForm id={form.id} type={form.type} onClose={() => setForm(null)} />}
    </div>
  )
}
