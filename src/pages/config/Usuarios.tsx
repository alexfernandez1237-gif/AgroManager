import { useEffect, useMemo, useState } from 'react'
import { Check, CloudOff, History, KeyRound, LogIn, LogOut, Pencil, Plus, RefreshCw, ShieldCheck, Smartphone, UserCog, X } from 'lucide-react'
import { useStore, PermissionError } from '@/data/store'
import type { Role, User } from '@/data/types'
import { AREAS, ROLE_AREAS, ROLE_INFO, ROLES, type Area } from '@/data/permissions'
import { normalizeUrl, probeServer } from '@/data/sync-client'
import { syncLabel, when } from '@/lib/sync-status'
import { Badge, Button, Card, CardHeader, Checkbox, Field, Input, Modal, PageHeader, Select, Tabs, useConfirm, useToast } from '@/components/ui'
import { MediaAvatar } from '@/components/media'
import { useForm } from '@/lib/useForm'
import { uid } from '@/lib/utils'
import { plural } from '@/lib/format'
import { useUI } from '@/components/layout/ui-state'

const ROLE_TONE: Record<Role, 'brand' | 'info' | 'warning' | 'neutral'> = { Administrador: 'brand', Administrativo: 'info', Encargado: 'warning', 'Solo lectura': 'neutral' }
const SERVER_KEY = 'agromanager:sync-url'
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim())

// ───────────────────────── Formulario de usuario ─────────────────────────
function UserForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const { db, insert, update } = useStore()
  const toast = useToast()
  const ex = db.users.find((u) => u.id === id)
  const f = useForm({ name: ex?.name ?? '', email: ex?.email ?? '', role: (ex?.role ?? 'Solo lectura') as Role, active: ex?.active ?? true })
  const v = f.values
  const save = () => {
    const email = v.email.trim().toLowerCase()
    if (!f.validate({
      name: (x) => (!String(x).trim() ? 'Ingresá el nombre' : undefined),
      email: (x) => (String(x).trim() && !isEmail(String(x)) ? 'Revisá el email' : db.users.some((u) => u.id !== id && u.email.trim().toLowerCase() === email && email) ? 'Ya hay otro usuario con ese email' : undefined),
    })) return
    const data = { name: v.name.trim(), email, role: v.role, active: v.active }
    try {
      if (ex) update('users', ex.id, data)
      else insert('users', { ...data, id: uid('u-'), lastAccess: '' })
    } catch (e) { if (e instanceof PermissionError) return; throw e }
    toast({ tone: 'success', title: ex ? 'Usuario actualizado' : 'Usuario creado', description: !ex && email ? 'Para que entre desde su celular, ponele una contraseña.' : undefined })
    onClose()
  }
  return (
    <Modal open onClose={onClose} size="sm" icon={<UserCog className="size-4.5" />} title={ex ? 'Editar usuario' : 'Nuevo usuario'} footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save}>Guardar</Button></>}>
      <div className="grid gap-4">
        <Field label="Nombre" required error={f.errors.name}><Input value={v.name} onChange={(e) => f.set('name', e.target.value)} placeholder="Ej.: Carlos Ferreyra" invalid={!!f.errors.name} autoFocus /></Field>
        <Field label="Email" error={f.errors.email} hint="Con este email entra desde otro dispositivo."><Input type="email" inputMode="email" autoComplete="off" value={v.email} onChange={(e) => f.set('email', e.target.value)} placeholder="nombre@ejemplo.com" invalid={!!f.errors.email} /></Field>
        <Field label="Rol" hint={ROLE_INFO[v.role]}>
          <Select value={v.role} onChange={(e) => f.set('role', e.target.value as Role)}>{ROLES.map((r) => <option key={r} value={r}>{r}</option>)}</Select>
        </Field>
        <Checkbox checked={v.active} onChange={(x) => f.set('active', x)} label="Activo" description="Un usuario dado de baja no puede entrar, pero lo que cargó queda registrado." />
      </div>
    </Modal>
  )
}

// ───────────────────────── Contraseña ─────────────────────────
function PasswordForm({ user, own, onClose, onDone }: { user: User; own: boolean; onClose: () => void; onDone: () => void }) {
  const { syncSetPassword } = useStore()
  const toast = useToast()
  const f = useForm({ current: '', password: '', repeat: '' })
  const [busy, setBusy] = useState(false)
  const save = async () => {
    if (!f.validate({
      current: (x) => (own && !x ? 'Ingresá tu contraseña actual' : undefined),
      password: (x) => (String(x).length < 8 ? 'Al menos 8 caracteres' : undefined),
      repeat: (x, all) => (x !== all.password ? 'No coincide' : undefined),
    })) return
    setBusy(true)
    try {
      await syncSetPassword(user.id, f.values.password, own ? f.values.current : undefined)
      toast({ tone: 'success', title: 'Contraseña guardada', description: own ? undefined : `${user.name} ya puede entrar con ${user.email}.` })
      onDone()
      onClose()
    } catch (e) { toast({ tone: 'error', title: 'No se guardó la contraseña', description: errText(e) }) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} size="sm" icon={<KeyRound className="size-4.5" />} title={own ? 'Cambiar mi contraseña' : `Contraseña de ${user.name}`}
      description={own ? undefined : `Con esta contraseña y el email ${user.email} entra desde su celular o su computadora. Pasásela en persona o por un mensaje privado.`}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save} disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</Button></>}>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void save() }}>
        {own && <Field label="Contraseña actual" error={f.errors.current}><Input type="password" autoComplete="current-password" value={f.values.current} onChange={(e) => f.set('current', e.target.value)} invalid={!!f.errors.current} /></Field>}
        <Field label="Contraseña nueva" error={f.errors.password} hint="Al menos 8 caracteres."><Input type="password" autoComplete="new-password" value={f.values.password} onChange={(e) => f.set('password', e.target.value)} invalid={!!f.errors.password} /></Field>
        <Field label="Repetila" error={f.errors.repeat}><Input type="password" autoComplete="new-password" value={f.values.repeat} onChange={(e) => f.set('repeat', e.target.value)} invalid={!!f.errors.repeat} /></Field>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  )
}

// ───────────────────────── Sincronización ─────────────────────────
function SyncCard() {
  const { db, user, sync, syncNow, syncSetup, syncLogin, syncLogout } = useStore()
  const toast = useToast()
  const confirm = useConfirm()
  const [url, setUrl] = useState(() => { try { return localStorage.getItem(SERVER_KEY) ?? '' } catch { return '' } })
  const [probe, setProbe] = useState<{ url: string; enabled: boolean } | null | 'checking' | 'none'>(null)
  const [mode, setMode] = useState<'entrar' | 'activar'>('entrar')
  const [busy, setBusy] = useState(false)
  const f = useForm({ email: '', password: '', repeat: '' })

  // Si la app la sirve el mismo servidor de AgroManager, la dirección se completa sola.
  useEffect(() => {
    if (sync.on || url || import.meta.env.VITE_STATIC === '1') return
    const here = window.location.origin
    void probeServer(here).then((r) => { if (r) { setUrl(here); setProbe({ url: here, enabled: r.enabled }); setMode(r.enabled ? 'entrar' : 'activar') } })
  }, [sync.on, url])
  useEffect(() => {
    if (sync.on) return
    const u = normalizeUrl(url)
    if (!u) { setProbe(null); return }
    setProbe('checking')
    const t = setTimeout(() => { void probeServer(u).then((r) => { setProbe(r ? { url: u, enabled: r.enabled } : 'none'); if (r) setMode(r.enabled ? 'entrar' : 'activar') }) }, 500)
    return () => clearTimeout(t)
  }, [url, sync.on])

  const remember = (u: string) => { try { localStorage.setItem(SERVER_KEY, u) } catch { /* noop */ } }
  const activate = async () => {
    if (!user || user.role !== 'Administrador') { toast({ tone: 'error', title: 'Solo un administrador puede activar la sincronización' }); return }
    if (!isEmail(user.email)) { toast({ tone: 'error', title: 'Te falta el email', description: 'Cargá tu email en tu usuario (abajo) para poder entrar desde otros dispositivos.' }); return }
    if (!f.validate({ password: (x) => (String(x).length < 8 ? 'Al menos 8 caracteres' : undefined), repeat: (x, all) => (x !== all.password ? 'No coincide' : undefined) })) return
    if (!await confirm({ title: 'Activar la sincronización', description: `Se suben todos los datos de este dispositivo (${plural(db.sales.length, 'venta', 'ventas')}, ${plural(db.movements.length, 'movimiento', 'movimientos')}…) al servidor. Desde ahí los ven los usuarios que entren con su contraseña. Las fotos y adjuntos quedan sólo en este dispositivo.`, confirmLabel: 'Activar' })) return
    setBusy(true)
    try {
      await syncSetup(url, user, f.values.password)
      remember(normalizeUrl(url))
      f.setValues({ email: '', password: '', repeat: '' })
      toast({ tone: 'success', title: 'Sincronización activada', description: `Entrás con ${user.email} y la contraseña que pusiste.` })
    } catch (e) { toast({ tone: 'error', title: 'No se pudo activar', description: errText(e) }) } finally { setBusy(false) }
  }
  const login = async (reentry = false) => {
    const email = reentry ? (user?.email ?? f.values.email) : f.values.email
    if (!f.validate({ email: () => (!isEmail(email) ? 'Revisá el email' : undefined), password: (x) => (!x ? 'Ingresá la contraseña' : undefined) })) return
    if (!reentry && !await confirm({ title: 'Entrar con tu usuario', description: 'Los datos de este dispositivo se reemplazan por los del servidor. Antes se guarda una copia de seguridad de lo que hay acá (Configuración → General).', confirmLabel: 'Entrar' })) return
    setBusy(true)
    try {
      const target = reentry ? (sync.url ?? url) : url
      await syncLogin(target, email, f.values.password)
      remember(normalizeUrl(target))
      f.setValues({ email: '', password: '', repeat: '' })
      toast({ tone: 'success', title: reentry ? 'Listo, sesión renovada' : 'Entraste', description: reentry ? undefined : 'Ya tenés los datos del servidor en este dispositivo.' })
    } catch (e) { toast({ tone: 'error', title: 'No se pudo entrar', description: errText(e) }) } finally { setBusy(false) }
  }
  const logout = async () => {
    const pend = sync.pending
    if (!await confirm({ title: 'Salir de la sincronización', description: `Los datos quedan en este dispositivo, pero ya no se actualizan con los demás.${pend ? ` Hay ${pend} cambio${pend === 1 ? '' : 's'} que todavía no se subieron: si salís, no llegan al servidor.` : ''}`, confirmLabel: 'Salir', danger: pend > 0 })) return
    await syncLogout()
    toast({ tone: 'info', title: 'Saliste de la sincronización' })
  }
  const now = async () => {
    try { await syncNow(); toast({ tone: 'success', title: 'Sincronizado' }) } catch (e) { toast({ tone: 'error', title: 'No se pudo sincronizar', description: errText(e) }) }
  }

  const st = syncLabel(sync)
  const pw = (label: string, auto: string, key: 'password' | 'repeat') => (
    <Field label={label} error={f.errors[key]}><Input type="password" autoComplete={auto} value={f.values[key]} onChange={(e) => f.set(key, e.target.value)} invalid={!!f.errors[key]} /></Field>
  )
  return (
    <Card id="sincronizacion">
      <CardHeader title={<span className="flex flex-wrap items-center gap-x-2 gap-y-1.5"><RefreshCw className="size-4 text-muted" />Sincronización entre dispositivos<Badge tone={st.tone} dot>{st.text}</Badge></span>}
        subtitle="Para que lo que cargás acá lo vean al instante los demás (por ejemplo, el dueño en su celular). Sin señal todo sigue funcionando y se sube cuando vuelve." />
      <div className="px-5 pb-5">
        {sync.on ? (
          <div className="grid gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[13px]">
              <div className="rounded-xl border border-line px-3.5 py-3 min-w-0"><div className="text-muted text-[12px]">Servidor</div><div className="font-medium mt-0.5 truncate" title={sync.url}>{sync.url?.replace(/^https?:\/\//, '')}</div></div>
              <div className="rounded-xl border border-line px-3.5 py-3"><div className="text-muted text-[12px]">Entraste como</div><div className="font-medium mt-0.5 truncate">{user?.name ?? '—'}</div></div>
              <div className="rounded-xl border border-line px-3.5 py-3"><div className="text-muted text-[12px]">Última sincronización</div><div className="font-medium mt-0.5">{when(sync.lastSync)}{sync.pending > 0 && <span className="text-warning"> · {sync.pending} sin subir</span>}</div></div>
            </div>
            {sync.message && sync.phase !== 'ok' && sync.phase !== 'syncing' && <p className="text-[13px] text-negative">{sync.message}</p>}
            {sync.notice && <p className="text-[13px] text-warning">{sync.notice}</p>}
            {sync.phase === 'expired' && (
              <form className="grid sm:grid-cols-[1fr_auto] gap-3 items-end" onSubmit={(e) => { e.preventDefault(); void login(true) }}>
                {pw(`Contraseña de ${user?.email ?? 'tu usuario'}`, 'current-password', 'password')}
                <Button type="submit" variant="primary" icon={<LogIn className="size-4" />} disabled={busy}>Volver a entrar</Button>
              </form>
            )}
            {sync.phase === 'outdated' && <Button variant="primary" onClick={() => window.location.reload()}>Recargar la app</Button>}
            <div className="flex flex-wrap gap-2">
              <Button icon={<RefreshCw className={`size-4 ${sync.phase === 'syncing' ? 'animate-spin' : ''}`} />} onClick={now} disabled={sync.phase === 'syncing'}>Sincronizar ahora</Button>
              <Button variant="ghost" icon={<LogOut className="size-4" />} onClick={logout}>Salir en este dispositivo</Button>
            </div>
          </div>
        ) : (
          <div className="grid gap-4">
            <Field label="Dirección del servidor" hint={probe === 'checking' ? 'Buscando el servidor…' : probe === 'none' ? 'No se encontró un servidor de AgroManager en esa dirección.' : probe && typeof probe === 'object' ? (probe.enabled ? 'Servidor encontrado: entrá con tu email y contraseña.' : 'Servidor encontrado, todavía sin datos: activalo desde el dispositivo del administrador.') : 'La dirección donde está instalado el servidor de AgroManager (ver README → Sincronización).'}>
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://agro.tuempresa.com.ar" inputMode="url" autoCapitalize="off" autoCorrect="off" />
            </Field>
            {probe && typeof probe === 'object' && (
              <>
                {!probe.enabled && <Tabs value={mode} onChange={setMode} items={[{ value: 'activar', label: 'Activar (primera vez)' }, { value: 'entrar', label: 'Entrar' }]} />}
                {mode === 'activar' && !probe.enabled ? (
                  <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void activate() }}>
                    <p className="text-[13px] text-muted">Se suben los datos de este dispositivo y quedás como administrador ({user?.email || 'cargá tu email abajo'}). Después ponés la contraseña de cada usuario.</p>
                    <div className="grid sm:grid-cols-2 gap-4">{pw('Tu contraseña nueva', 'new-password', 'password')}{pw('Repetila', 'new-password', 'repeat')}</div>
                    <div><Button type="submit" variant="primary" icon={<ShieldCheck className="size-4" />} disabled={busy}>{busy ? 'Activando…' : 'Activar sincronización'}</Button></div>
                  </form>
                ) : (
                  <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void login() }}>
                    <div className="grid sm:grid-cols-2 gap-4">
                      <Field label="Email" error={f.errors.email}><Input type="email" inputMode="email" autoComplete="username" value={f.values.email} onChange={(e) => f.set('email', e.target.value)} invalid={!!f.errors.email} /></Field>
                      {pw('Contraseña', 'current-password', 'password')}
                    </div>
                    <div><Button type="submit" variant="primary" icon={<LogIn className="size-4" />} disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</Button></div>
                  </form>
                )}
              </>
            )}
            {!url && import.meta.env.VITE_STATIC === '1' && (
              <p className="text-[12.5px] text-muted flex gap-2"><CloudOff className="size-4 shrink-0 mt-0.5" />Esta versión publicada guarda los datos sólo en este dispositivo. Para compartirlos con otros hace falta instalar el servidor de AgroManager en internet y poner su dirección acá.</p>
            )}
          </div>
        )}
      </div>
    </Card>
  )
}

// ───────────────────────── Página ─────────────────────────
export function Usuarios() {
  const { db, user, can, sync, setDeviceUser, syncCredentialed } = useStore()
  const { simple, setSimple } = useUI()
  const [form, setForm] = useState<{ id?: string } | null>(null)
  const [pass, setPass] = useState<{ user: User; own: boolean } | null>(null)
  const [creds, setCreds] = useState<Set<string> | null>(null)
  const [who, setWho] = useState('')
  const editUsers = can('users')
  const loadCreds = () => { if (sync.on && sync.phase !== 'expired') syncCredentialed().then((c) => setCreds(new Set(c))).catch(() => setCreds(null)) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(loadCreds, [sync.on, sync.lastSync])
  const log = useMemo(() => [...(db.changeLog ?? [])].filter((l) => !who || l.userId === who).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40), [db.changeLog, who])
  const areas = Object.keys(AREAS) as Area[]

  return (
    <div className="max-w-4xl">
      <PageHeader title="Usuarios y sincronización" description="Quién usa la app, qué puede hacer cada uno y cómo se comparten los datos entre dispositivos."
        actions={editUsers ? <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setForm({})}>Nuevo usuario</Button> : undefined} />
      <div className="flex flex-col gap-6">
        <Card padded>
          <div className="flex items-start gap-3">
            <MediaAvatar kind="user" refId={user?.id ?? ''} name={user?.name ?? 'Usuario'} className="size-11 text-[14px]" />
            <div className="min-w-0 flex-1">
              <div className="text-[12px] text-muted">Estás usando la app como</div>
              <div className="flex flex-wrap items-center gap-2 mt-0.5"><span className="text-[16px] font-semibold text-ink">{user?.name ?? 'Sin usuario'}</span>{user && <Badge tone={ROLE_TONE[user.role]}>{user.role}</Badge>}</div>
              {user && <p className="text-[13px] text-muted mt-1">{ROLE_INFO[user.role]}</p>}
            </div>
          </div>
          <div className="mt-4 pt-4 border-t border-line">
            <Checkbox checked={simple} onChange={setSimple} label="Vista simple en este dispositivo"
              description="Una sola pantalla con lo principal explicado con palabras (cómo venimos, la plata, ventas, deudas, galpón y campo). Es la que ven por defecto los usuarios de solo lectura." />
          </div>
          {!sync.on && db.users.filter((u) => u.active).length > 1 && (
            <div className="mt-4 pt-4 border-t border-line grid sm:grid-cols-[1fr_1.4fr] gap-3 items-center">
              <label htmlFor="device-user" className="text-[13px] text-ink-2 flex items-center gap-2"><Smartphone className="size-4 text-muted" />Usar este dispositivo como</label>
              <Select id="device-user" value={user?.id ?? ''} onChange={(e) => setDeviceUser(e.target.value)}>
                {db.users.filter((u) => u.active).map((u) => <option key={u.id} value={u.id}>{u.name} · {u.role}</option>)}
              </Select>
              <p className="sm:col-span-2 text-[12px] text-muted">Sin sincronización es sólo una comodidad (por ejemplo, dejar el celular del dueño en modo consulta). Con la sincronización activa, cada uno entra con su email y contraseña y el servidor controla los permisos.</p>
            </div>
          )}
        </Card>

        <SyncCard />

        <Card>
          <CardHeader title={<span className="flex items-center gap-2"><UserCog className="size-4 text-muted" />Usuarios</span>} subtitle={editUsers ? 'Sólo el administrador puede agregar usuarios, cambiar roles y poner contraseñas.' : 'Sólo el administrador puede cambiar los usuarios.'} />
          <div className="divide-y divide-line border-t border-line">
            {db.users.map((u) => {
              const me = u.id === user?.id
              const hasPass = creds?.has(u.id)
              return (
                <div key={u.id} className={`px-5 py-3.5 flex items-center gap-3 ${u.active ? '' : 'opacity-60'}`}>
                  <MediaAvatar kind="user" refId={u.id} name={u.name} className="size-9 text-[12px]" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-[14px] font-medium text-ink">{u.name}</span>
                      {me && <Badge tone="positive">Vos</Badge>}
                      <Badge tone={ROLE_TONE[u.role]}>{u.role}</Badge>
                      {!u.active && <Badge tone="negative">De baja</Badge>}
                      {sync.on && creds && (hasPass ? <Badge tone="positive" dot>Con contraseña</Badge> : <Badge tone="neutral" dot>Sin contraseña</Badge>)}
                    </div>
                    <div className="text-[12.5px] text-muted truncate">{u.email || 'Sin email'}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {sync.on && u.active && u.email && (editUsers || me) && (
                      <Button size="sm" variant="ghost" icon={<KeyRound className="size-3.5" />} onClick={() => setPass({ user: u, own: me && !editUsers })}><span className="hidden sm:inline">{me && !editUsers ? 'Mi contraseña' : 'Contraseña'}</span></Button>
                    )}
                    {editUsers && <Button size="icon-sm" variant="ghost" aria-label={`Editar ${u.name}`} onClick={() => setForm({ id: u.id })}><Pencil className="size-3.5" /></Button>}
                  </div>
                </div>
              )
            })}
          </div>
        </Card>

        <Card>
          <CardHeader title={<span className="flex items-center gap-2"><ShieldCheck className="size-4 text-muted" />Qué puede hacer cada rol</span>} subtitle="Todos pueden ver todo (inicio, reportes, análisis). Lo que cambia es qué pueden cargar o modificar. El servidor vuelve a controlar cada cambio." />
          <div className="overflow-x-auto border-t border-line">
            <table className="w-full text-[13px]">
              <thead><tr className="text-left text-muted text-[12px]"><th className="pl-5 pr-2 py-2.5 font-medium">Rol</th>{areas.map((a) => <th key={a} className="px-1.5 sm:px-3 py-2.5 font-medium text-center text-[11px] sm:text-[12px]" title={AREAS[a].hint}>{a === 'config' ? <><span className="sm:hidden">Config.</span><span className="hidden sm:inline">{AREAS[a].label}</span></> : a === 'produccion' ? <><span className="sm:hidden">Produc.</span><span className="hidden sm:inline">{AREAS[a].label}</span></> : AREAS[a].label}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {ROLES.map((r) => (
                  <tr key={r}>
                    <td className="pl-5 pr-2 py-2.5 whitespace-nowrap"><Badge tone={ROLE_TONE[r]}>{r}</Badge></td>
                    {areas.map((a) => <td key={a} className="px-1.5 sm:px-3 py-2.5 text-center">{ROLE_AREAS[r].includes(a) ? <Check className="size-4 text-positive inline" aria-label="Puede" /> : <X className="size-4 text-faint inline" aria-label="No puede" />}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-5 py-3 border-t border-line text-[12px] text-muted grid sm:grid-cols-2 gap-x-6 gap-y-1">{areas.map((a) => <div key={a}><span className="font-medium text-ink-2">{AREAS[a].label}:</span> {AREAS[a].hint}.</div>)}</div>
        </Card>

        <Card id="actividad">
          <CardHeader title={<span className="flex items-center gap-2"><History className="size-4 text-muted" />Actividad reciente</span>} subtitle="Quién cargó o cambió qué, y cuándo (se guardan las últimas 400 acciones)." />
          <div className="px-5 pb-3"><Select aria-label="Filtrar por usuario" value={who} onChange={(e) => setWho(e.target.value)} className="h-8 text-[12.5px] w-full sm:w-56"><option value="">Todos los usuarios</option>{db.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></div>
          {log.length ? (
            <ul className="divide-y divide-line border-t border-line">
              {log.map((l) => (
                <li key={l.id} className="px-5 py-2.5 flex items-baseline gap-3 text-[13px]">
                  <span className="text-muted tabular w-[92px] shrink-0 text-[12px]">{when(l.at)}</span>
                  <span className="min-w-0 flex-1"><span className="font-medium text-ink">{l.userName}</span> <span className="text-ink-2">· {l.summary}</span></span>
                </li>
              ))}
            </ul>
          ) : <p className="px-5 pb-5 text-[13px] text-muted">Todavía no hay actividad registrada. Cada vez que alguien cargue o cambie algo, aparece acá.</p>}
        </Card>
      </div>
      {form && <UserForm id={form.id} onClose={() => setForm(null)} />}
      {pass && <PasswordForm user={pass.user} own={pass.own} onClose={() => setPass(null)} onDone={loadCreds} />}
    </div>
  )
}
