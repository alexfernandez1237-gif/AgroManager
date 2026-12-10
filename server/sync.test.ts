/** Fase 12: servidor de sincronización (contraseñas, sesiones, permisos por rol y revisiones). */
import { describe, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { createSyncStore, SyncError, type InChange } from './sync.ts'

const users = [
  { id: 'u-1', name: 'Martín', email: 'martin@ejemplo.com', role: 'Administrador', active: true, lastAccess: '' },
  { id: 'u-2', name: 'Laura', email: 'laura@ejemplo.com', role: 'Administrativo', active: true, lastAccess: '' },
  { id: 'u-3', name: 'Jorge', email: 'jorge@ejemplo.com', role: 'Encargado', active: true, lastAccess: '' },
  { id: 'u-5', name: 'Papá', email: 'papa@ejemplo.com', role: 'Solo lectura', active: true, lastAccess: '' },
]
const initial: InChange[] = [
  ...users.map((u) => ({ coll: 'users', id: u.id, data: u })),
  { coll: 'sales', id: 'sa-1', data: { id: 'sa-1', number: 'V-0001', total: 100 } },
  { coll: 'movements', id: 'mv-1', data: { id: 'mv-1', number: 'M-00001', amount: 100 } },
  { coll: 'harvests', id: 'hv-1', data: { id: 'hv-1', kg: 1000 } },
  { coll: 'settings', id: 'settings', data: { companyName: 'Demo SA' } },
]
const PASS = 'cebolla2026'

function fresh() {
  let t = Date.UTC(2026, 11, 10, 12)
  const store = createSyncStore(new DatabaseSync(':memory:'), () => new Date(t))
  const admin = store.setup({ userId: 'u-1', password: PASS, schema: 15, device: 'test', changes: initial })
  const auth = (token: string) => store.auth(token)
  for (const u of ['u-2', 'u-3', 'u-5']) store.setPassword(auth(admin.token), { userId: u, password: `${u}-clave-larga` })
  const login = (email: string, password: string) => store.login({ email, password })
  return { store, admin, auth, login, advance: (ms: number) => { t += ms } }
}
const err = (fn: () => unknown) => { try { fn() } catch (e) { return e as SyncError } throw new Error('no falló') }

describe('activar y entrar', () => {
  it('el primer dispositivo sube todo y queda como administrador', () => {
    const { store, admin } = fresh()
    expect(admin.user).toMatchObject({ id: 'u-1', role: 'Administrador' })
    expect(store.status()).toEqual({ enabled: true, rev: 1, schema: 15 })
    expect(err(() => store.setup({ userId: 'u-1', password: PASS, schema: 15, changes: initial })).status).toBe(409)
  })
  it('sólo un administrador activo con email puede activar', () => {
    const store = createSyncStore(new DatabaseSync(':memory:'))
    expect(err(() => store.setup({ userId: 'u-5', password: PASS, schema: 15, changes: initial })).status).toBe(403)
    expect(err(() => store.setup({ userId: 'u-1', password: 'corta', schema: 15, changes: initial })).message).toMatch(/al menos 8/)
    expect(store.status().enabled).toBe(false)
  })
  it('entrar con email (sin importar mayúsculas) y contraseña; error genérico si no', () => {
    const { login } = fresh()
    expect(login('PAPA@ejemplo.com ', 'u-5-clave-larga').user.role).toBe('Solo lectura')
    expect(err(() => login('papa@ejemplo.com', 'otra')).message).toBe('Email o contraseña incorrectos.')
    expect(err(() => login('nadie@ejemplo.com', 'u-5-clave-larga')).status).toBe(401)
  })
  it('un dispositivo nuevo recibe todos los datos', () => {
    const { store, login, auth } = fresh()
    const s = login('papa@ejemplo.com', 'u-5-clave-larga')
    const r = store.sync(auth(s.token), { since: 0, schema: 15, changes: [] })
    expect(r.records).toHaveLength(initial.length)
    expect(r.records.find((x) => x.coll === 'settings')?.data).toEqual({ companyName: 'Demo SA' })
  })
})

describe('sincronizar', () => {
  it('lo que carga uno le llega al otro, sólo lo nuevo', () => {
    const { store, admin, login, auth } = fresh()
    const papa = login('papa@ejemplo.com', 'u-5-clave-larga')
    const first = store.sync(auth(papa.token), { since: 0, schema: 15, changes: [] })
    const r1 = store.sync(auth(admin.token), { since: 1, schema: 15, changes: [{ coll: 'sales', id: 'sa-2', data: { id: 'sa-2', number: 'V-0002' } }] })
    expect(r1.rev).toBe(2)
    expect(r1.records.map((x) => x.id)).toEqual(['sa-2'])
    const r2 = store.sync(auth(papa.token), { since: first.rev, schema: 15, changes: [] })
    expect(r2.records).toEqual([expect.objectContaining({ coll: 'sales', id: 'sa-2', rev: 2, by: 'u-1' })])
    // Un borrado viaja como null.
    store.sync(auth(admin.token), { since: 2, schema: 15, changes: [{ coll: 'sales', id: 'sa-1', data: null }] })
    const r3 = store.sync(auth(papa.token), { since: r2.rev, schema: 15, changes: [] })
    expect(r3.records).toEqual([expect.objectContaining({ id: 'sa-1', data: null })])
    // Un dispositivo nuevo no recibe lo borrado.
    expect(store.sync(auth(papa.token), { since: 0, schema: 15, changes: [] }).records.some((x) => x.id === 'sa-1')).toBe(false)
  })
  it('solo lectura no puede modificar nada, aunque arme el pedido a mano', () => {
    const { store, login, auth } = fresh()
    const papa = login('papa@ejemplo.com', 'u-5-clave-larga')
    const r = store.sync(auth(papa.token), { since: 1, schema: 15, changes: [{ coll: 'sales', id: 'sa-1', data: { id: 'sa-1', number: 'V-0001', total: 1 } }] })
    expect(r.rejected).toEqual([expect.objectContaining({ id: 'sa-1', reason: expect.stringMatching(/Solo lectura/) })])
    expect(r.rev).toBe(1)
    // Vuelve el valor del servidor para que el dispositivo deshaga el cambio.
    expect(r.records).toEqual([expect.objectContaining({ id: 'sa-1', data: expect.objectContaining({ total: 100 }) })])
  })
  it('el encargado carga cosecha pero no plata; lo permitido entra igual', () => {
    const { store, login, auth } = fresh()
    const j = login('jorge@ejemplo.com', 'u-3-clave-larga')
    const r = store.sync(auth(j.token), { since: 1, schema: 15, changes: [
      { coll: 'harvests', id: 'hv-2', data: { id: 'hv-2', kg: 500 } },
      { coll: 'movements', id: 'mv-2', data: { id: 'mv-2', amount: -50 } },
    ] })
    expect(r.rejected.map((x) => x.id)).toEqual(['mv-2'])
    expect(r.records.find((x) => x.id === 'hv-2')).toBeTruthy()
    expect(r.records.find((x) => x.id === 'mv-2')?.data).toBeNull() // no existe en el servidor
  })
  it('el administrativo no puede cambiar usuarios (ni darse más permisos)', () => {
    const { store, login, auth } = fresh()
    const l = login('laura@ejemplo.com', 'u-2-clave-larga')
    const r = store.sync(auth(l.token), { since: 1, schema: 15, changes: [{ coll: 'users', id: 'u-2', data: { ...users[1], role: 'Administrador' } }] })
    expect(r.rejected).toHaveLength(1)
    expect(store.auth(l.token).role).toBe('Administrativo')
  })
  it('no se puede dejar sin administrador', () => {
    const { store, admin, auth } = fresh()
    const r = store.sync(auth(admin.token), { since: 1, schema: 15, changes: [{ coll: 'users', id: 'u-1', data: { ...users[0], active: false } }] })
    expect(r.rejected[0].reason).toMatch(/al menos un administrador/)
  })
  it('dar de baja a un usuario corta su acceso', () => {
    const { store, admin, login, auth } = fresh()
    const papa = login('papa@ejemplo.com', 'u-5-clave-larga')
    store.sync(auth(admin.token), { since: 1, schema: 15, changes: [{ coll: 'users', id: 'u-5', data: { ...users[3], active: false } }] })
    expect(err(() => auth(papa.token)).status).toBe(403)
    expect(err(() => login('papa@ejemplo.com', 'u-5-clave-larga')).status).toBe(403)
  })
  it('pedidos mal armados se rechazan', () => {
    const { store, admin, auth } = fresh()
    const u = auth(admin.token)
    expect(err(() => store.sync(u, { since: 1, schema: 15, changes: [{ coll: 'tablaRara', id: 'x', data: { id: 'x' } }] })).status).toBe(400)
    expect(err(() => store.sync(u, { since: 1, schema: 15, changes: [{ coll: 'sales', id: 'a', data: { id: 'b' } }] })).message).toMatch(/id no coincide/)
    expect(err(() => store.sync(u, { since: 1, schema: 15, changes: 'x' })).status).toBe(400)
  })
  it('una app vieja no puede escribir sobre datos de una versión más nueva', () => {
    const { store, admin, auth } = fresh()
    store.sync(auth(admin.token), { since: 1, schema: 16, changes: [] })
    const e = err(() => store.sync(auth(admin.token), { since: 1, schema: 15, changes: [] }))
    expect(e.status).toBe(426)
    expect(e.message).toMatch(/recargá la página/)
  })
})

describe('sesiones y contraseñas', () => {
  it('sin token o con token inválido: 401', () => {
    const { auth } = fresh()
    expect(err(() => auth('')).status).toBe(401)
    expect(err(() => auth('inventado')).status).toBe(401)
  })
  it('la sesión vence si no se usa por meses; salir la cierra', () => {
    const { store, login, auth, advance } = fresh()
    const s = login('laura@ejemplo.com', 'u-2-clave-larga')
    advance(30 * 86400000)
    expect(auth(s.token).id).toBe('u-2')
    advance(121 * 86400000)
    expect(err(() => auth(s.token)).status).toBe(401)
    const s2 = login('laura@ejemplo.com', 'u-2-clave-larga')
    store.logout(s2.token)
    expect(err(() => auth(s2.token)).status).toBe(401)
  })
  it('cada uno cambia su contraseña con la actual; sólo el administrador pone la de otros', () => {
    const { store, login, auth } = fresh()
    const l = login('laura@ejemplo.com', 'u-2-clave-larga')
    expect(err(() => store.setPassword(auth(l.token), { userId: 'u-3', password: 'nueva-clave-123' })).status).toBe(403)
    expect(err(() => store.setPassword(auth(l.token), { userId: 'u-2', password: 'nueva-clave-123', current: 'mal' })).status).toBe(403)
    store.setPassword(auth(l.token), { userId: 'u-2', password: 'nueva-clave-123', current: 'u-2-clave-larga' })
    expect(login('laura@ejemplo.com', 'nueva-clave-123').user.id).toBe('u-2')
    expect(store.credentialed().sort()).toEqual(['u-1', 'u-2', 'u-3', 'u-5'])
  })
  it('las contraseñas no se guardan en texto', () => {
    const db = new DatabaseSync(':memory:')
    const store = createSyncStore(db)
    store.setup({ userId: 'u-1', password: PASS, schema: 15, changes: initial })
    const row = db.prepare('SELECT * FROM sync_credentials').get() as Record<string, string>
    expect(JSON.stringify(row)).not.toContain(PASS)
    expect(row.hash).toHaveLength(128)
    const ses = db.prepare('SELECT * FROM sync_sessions').get() as Record<string, string>
    expect(ses.token_hash).toHaveLength(64)
  })
})
