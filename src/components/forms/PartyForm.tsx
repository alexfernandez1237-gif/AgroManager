import { useState } from 'react'
import { Building2 } from 'lucide-react'
import { useStore } from '@/data/store'
import { IVA_CONDITIONS, type IvaCondition, type Party } from '@/data/types'
import { Button, Field, Input, Modal, Select, Textarea, useToast } from '@/components/ui'
import { useForm } from '@/lib/useForm'
import { uid } from '@/lib/utils'
import { CLIENT_TYPES, SUPPLIER_TYPES, typeFromName } from '@/lib/commercial'


export function PartyForm({ kind, id, onClose, onCreated }: { kind: 'client' | 'supplier'; id?: string; onClose: () => void; onCreated?: (id: string, party: Party) => void }) {
  const { db, insert, update } = useStore()
  const toast = useToast()
  const list = kind === 'client' ? db.clients : db.suppliers
  const existing = id ? list.find((x) => x.id === id) : undefined
  const base = kind === 'client' ? CLIENT_TYPES : SUPPLIER_TYPES
  // Un tipo cargado antes que ya no está en la lista se conserva.
  const types = existing?.type && !base.includes(existing.type) ? [existing.type, ...base] : base
  // Mientras no se elija a mano, el tipo sigue al nombre ("Verdulería Sur" → minorista, "Transportes…" → fletes).
  const [typeTouched, setTypeTouched] = useState(!!existing)
  const f = useForm({
    name: existing?.name ?? '',
    cuit: existing?.cuit ?? '',
    type: existing?.type ?? types[0],
    city: existing?.city ?? '',
    phone: existing?.phone ?? '',
    email: existing?.email ?? '',
    notes: existing?.notes ?? '',
    ivaCondition: (existing?.ivaCondition ?? '') as IvaCondition | '',
  })
  const v = f.values
  const label = kind === 'client' ? 'cliente' : 'proveedor'

  const save = () => {
    const ok = f.validate({
      name: (x) => (String(x).trim().length < 3 ? 'Ingresá la razón social o nombre (mín. 3 caracteres)' : list.some((p) => p.id !== existing?.id && p.name.toLowerCase() === String(x).trim().toLowerCase()) ? `Ya existe un ${label} con ese nombre` : undefined),
      cuit: (x) => (x && !/^\d{2}-?\d{8}-?\d$/.test(String(x).trim()) ? 'Formato de CUIT inválido (ej.: 30-12345678-9)' : undefined),
      email: (x) => (x && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(x)) ? 'Email inválido' : undefined),
    })
    if (!ok) {
      toast({ tone: 'error', title: 'Revisá los datos' })
      return
    }
    const cuit = v.cuit.replace(/^(\d{2})-?(\d{8})-?(\d)$/, '$1-$2-$3')
    const data = { ...v, name: v.name.trim(), cuit, ivaCondition: v.ivaCondition || undefined }
    const key = kind === 'client' ? 'clients' : 'suppliers'
    if (existing) {
      update(key, existing.id, data)
      toast({ tone: 'success', title: `${kind === 'client' ? 'Cliente' : 'Proveedor'} actualizado` })
    } else {
      const created = insert(key, { ...data, id: uid(kind === 'client' ? 'cl-' : 'pr-'), createdAt: new Date().toISOString() } as Party)
      toast({ tone: 'success', title: `${kind === 'client' ? 'Cliente' : 'Proveedor'} creado`, description: data.name })
      onCreated?.(created.id, created as Party)
    }
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      icon={<Building2 className="size-4.5" />}
      title={existing ? `Editar ${label}` : `Nuevo ${label}`}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={save}>{existing ? 'Guardar cambios' : `Crear ${label}`}</Button>
        </>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Razón social / Nombre" required error={f.errors.name} className="sm:col-span-2">
          <Input value={v.name} onChange={(e) => { f.set('name', e.target.value); if (!typeTouched) { const t = typeFromName(kind, e.target.value); if (t && types.includes(t)) f.set('type', t) } }} invalid={!!f.errors.name} autoFocus />
        </Field>
        <Field label="CUIT" error={f.errors.cuit}>
          <Input value={v.cuit} onChange={(e) => f.set('cuit', e.target.value)} placeholder="30-12345678-9" invalid={!!f.errors.cuit} />
        </Field>
        <Field label="Tipo">
          <Select value={v.type} onChange={(e) => { setTypeTouched(true); f.set('type', e.target.value) }}>
            {types.map((t) => <option key={t}>{t}</option>)}
          </Select>
        </Field>
        <Field label="Condición frente al IVA" hint="Define si se le emite factura A o B.">
          <Select value={v.ivaCondition} onChange={(e) => f.set('ivaCondition', e.target.value as IvaCondition | '')} placeholder="Sin especificar">
            {IVA_CONDITIONS.map((c) => <option key={c}>{c}</option>)}
          </Select>
        </Field>
        <Field label="Localidad">
          <Input value={v.city} onChange={(e) => f.set('city', e.target.value)} placeholder="Ciudad, provincia" />
        </Field>
        <Field label="Teléfono">
          <Input value={v.phone} onChange={(e) => f.set('phone', e.target.value)} />
        </Field>
        <Field label="Email" error={f.errors.email} className="sm:col-span-2">
          <Input type="email" value={v.email} onChange={(e) => f.set('email', e.target.value)} invalid={!!f.errors.email} />
        </Field>
        <Field label="Observaciones" className="sm:col-span-2">
          <Textarea rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} />
        </Field>
      </div>
    </Modal>
  )
}
