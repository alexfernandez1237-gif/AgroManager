import { useState } from 'react'
import { Plus, Shield, UserPlus } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUndoableRemove } from '@/lib/useUndo'
import type { Role, User } from '@/data/types'
import { Badge, Button, Card, Checkbox, DataTable, Field, Input, Modal, PageHeader, Select, useConfirm, useToast, type Column } from '@/components/ui'
import { useForm } from '@/lib/useForm'
import { MediaAvatar, SinglePhoto } from '@/components/media'
import { date } from '@/lib/format'
import { uid } from '@/lib/utils'

const ROLES: { role: Role; desc: string }[] = [
  { role: 'Administrador', desc: 'Acceso total, incluida la configuración.' },
  { role: 'Encargado', desc: 'Producción, stock, cuadrillas y ventas.' },
  { role: 'Administrativo', desc: 'Finanzas, compras, ventas y clientes.' },
  { role: 'Solo lectura', desc: 'Consulta de informes y estadísticas.' },
]

function UserForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const { db, insert, update, today } = useStore()
  const toast = useToast()
  const ex = db.users.find((u) => u.id === id)
  const f = useForm({ name: ex?.name ?? '', email: ex?.email ?? '', role: (ex?.role ?? 'Administrativo') as Role, active: ex?.active ?? true })
  const v = f.values
  const save = () => {
    if (!f.validate({
      name: (x) => (String(x).trim().length < 3 ? 'Ingresá el nombre completo' : undefined),
      email: (x) => (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(x)) ? 'Email inválido' : db.users.some((u) => u.id !== id && u.email === x) ? 'Ya existe un usuario con ese email' : undefined),
    })) return
    if (ex) update('users', ex.id, v)
    else insert('users', { ...v, id: uid('u-'), lastAccess: today } as User)
    toast({ tone: 'success', title: ex ? 'Usuario actualizado' : 'Usuario invitado', description: ex ? v.name : `Se enviaría una invitación a ${v.email} (demo).` })
    onClose()
  }
  return (
    <Modal open onClose={onClose} icon={<UserPlus className="size-4.5" />} title={ex ? 'Editar usuario' : 'Invitar usuario'} footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save}>{ex ? 'Guardar' : 'Invitar'}</Button></>}>
      <div className="grid gap-4">
        <Field label="Nombre completo" required error={f.errors.name}><Input value={v.name} onChange={(e) => f.set('name', e.target.value)} invalid={!!f.errors.name} /></Field>
        <Field label="Email" required error={f.errors.email}><Input type="email" value={v.email} onChange={(e) => f.set('email', e.target.value)} invalid={!!f.errors.email} /></Field>
        <Field label="Rol" hint={ROLES.find((r) => r.role === v.role)?.desc}><Select value={v.role} onChange={(e) => f.set('role', e.target.value as Role)}>{ROLES.map((r) => <option key={r.role}>{r.role}</option>)}</Select></Field>
        <Checkbox checked={v.active} onChange={(x) => f.set('active', x)} label="Usuario activo" description="Los usuarios inactivos no pueden ingresar." />
        {ex && <Field label="Foto de perfil"><SinglePhoto kind="user" refId={ex.id} name={ex.name} /></Field>}
      </div>
    </Modal>
  )
}

export function Usuarios() {
  const { db } = useStore()
  const confirm = useConfirm()
  const undoRemove = useUndoableRemove()

  const [form, setForm] = useState<{ id?: string } | null>(null)
  const cols: Column<User>[] = [
    { key: 'name', header: 'Usuario', sort: (u) => u.name, cell: (u) => <div className="flex items-center gap-3"><MediaAvatar kind="user" refId={u.id} name={u.name} /><div><div className="text-ink font-medium">{u.name}</div><div className="text-[12px] text-muted">{u.email}</div></div></div> },
    { key: 'role', header: 'Rol', sort: (u) => u.role, cell: (u) => <Badge tone={u.role === 'Administrador' ? 'brand' : 'neutral'}>{u.role}</Badge> },
    { key: 'last', header: 'Último acceso', sort: (u) => u.lastAccess, cell: (u) => <span className="text-muted">{date(u.lastAccess)}</span>, hideBelow: 'md' },
    { key: 'st', header: 'Estado', cell: (u) => <Badge tone={u.active ? 'positive' : 'neutral'} dot>{u.active ? 'Activo' : 'Inactivo'}</Badge> },
    { key: 'a', header: '', align: 'right', cell: (u) => u.id === db.users[0]?.id ? <span className="text-[12px] text-faint">Vos</span> : (
      <Button size="sm" variant="ghost" onClick={async (e) => { e.stopPropagation(); if (await confirm({ title: 'Eliminar usuario', description: <>Se quitará el acceso de <b>{u.name}</b>.</>, danger: true, confirmLabel: 'Eliminar' })) { undoRemove('users', u.id, 'Usuario eliminado') } }}>Quitar</Button>
    ) },
  ]
  return (
    <div>
      <PageHeader title="Usuarios" description="Personas con acceso al sistema y sus permisos. En la preview no hay inicio de sesión real." actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setForm({})}>Invitar usuario</Button>} />
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <Card className="xl:col-span-2 overflow-hidden"><DataTable rows={db.users} columns={cols} onRowClick={(u) => setForm({ id: u.id })} /></Card>
        <Card padded>
          <div className="flex items-center gap-2 text-[14px] font-semibold text-ink mb-3"><Shield className="size-4 text-brand-600" /> Roles y permisos</div>
          <ul className="flex flex-col gap-3">
            {ROLES.map((r) => (
              <li key={r.role} className="text-[13px]"><div className="font-medium text-ink flex justify-between">{r.role}<span className="text-muted font-normal">{db.users.filter((u) => u.role === r.role).length}</span></div><div className="text-muted">{r.desc}</div></li>
            ))}
          </ul>
        </Card>
      </div>
      {form && <UserForm id={form.id} onClose={() => setForm(null)} />}
    </div>
  )
}
