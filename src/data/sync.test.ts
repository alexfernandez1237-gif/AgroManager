/** Fase 12: permisos por rol, sincronización por registros y registro de actividad. */
import { describe, expect, it } from 'vitest'
import { createSeed } from './seed'
import type { DB } from './types'
import { AREA_OF, ROLES, SYNC_COLLECTIONS, canEdit, canWrite, deniedChange } from './permissions'
import { applyRecords, checkChange, dbFromRecords, diffDB, mergeResponse, recordOf, restoreOrder, summarize, withLog, MAX_LOG } from './sync'
import { CURRENT_VERSION } from './migrations'
import { localUser } from './store'
import { uniqueIds } from './normalize'

const TODAY = '2026-12-10'
const demo = createSeed(TODAY)
const admin = { id: 'u-1', name: 'Alex Fernandez' }

describe('permisos por rol', () => {
  it('todas las tablas de los datos tienen área asignada', () => {
    const lists = Object.entries(demo).filter(([, v]) => Array.isArray(v)).map(([k]) => k)
    for (const k of lists) expect(AREA_OF[k], k).toBeDefined()
    expect(SYNC_COLLECTIONS).not.toContain('settings')
    expect(SYNC_COLLECTIONS).toContain('changeLog')
  })
  it('administrador puede todo; solo lectura, nada', () => {
    for (const c of [...SYNC_COLLECTIONS, 'settings']) {
      expect(canEdit('Administrador', c)).toBe(true)
      expect(canEdit('Solo lectura', c)).toBe(false)
    }
    expect(canWrite('Solo lectura')).toBe(false)
    expect(canWrite('Administrativo')).toBe(true)
  })
  it('administrativo no toca usuarios ni configuración; encargado no toca plata ni ventas', () => {
    expect(canEdit('Administrativo', 'sales')).toBe(true)
    expect(canEdit('Administrativo', 'users')).toBe(false)
    expect(canEdit('Administrativo', 'settings')).toBe(false)
    expect(canEdit('Encargado', 'harvests')).toBe(true)
    expect(canEdit('Encargado', 'crewJobs')).toBe(true)
    expect(canEdit('Encargado', 'movements')).toBe(false)
    expect(canEdit('Encargado', 'sales')).toBe(false)
    expect(canEdit('Encargado', 'changeLog')).toBe(true)
  })
  it('rol desconocido o tabla desconocida: no se puede', () => {
    expect(canEdit('Dueño', 'sales')).toBe(false)
    expect(canEdit(undefined, 'sales')).toBe(false)
    expect(canEdit('Administrativo', 'tablaNueva')).toBe(false)
    expect(ROLES).toHaveLength(4)
  })
  it('el motivo se explica en castellano', () => {
    expect(deniedChange('Solo lectura', ['sales'])?.message).toMatch(/solo lectura/)
    expect(deniedChange('Encargado', ['harvests', 'movements'])?.message).toBe('Tu usuario (Encargado) no puede modificar finanzas.')
    expect(deniedChange('Administrativo', ['sales', 'movements'])).toBeUndefined()
  })
})

describe('qué cambió (diff por registros)', () => {
  it('sin base, todo es nuevo (incluida la configuración)', () => {
    const ch = diffDB(null, demo)
    const total = SYNC_COLLECTIONS.reduce((n, c) => n + ((demo as unknown as Record<string, unknown[]>)[c]?.length ?? 0), 0)
    expect(ch.length).toBe(total + 1)
    expect(ch.find((c) => c.coll === 'settings')).toBeTruthy()
  })
  it('detecta altas, cambios y bajas, y nada más', () => {
    const sale = demo.sales[0]
    const next: DB = {
      ...demo,
      sales: demo.sales.map((s) => (s.id === sale.id ? { ...s, notes: 'Cambiada' } : s)),
      clients: [...demo.clients.slice(1), { ...demo.clients[0], id: 'cl-nuevo', name: 'Cliente nuevo' }],
    }
    const ch = diffDB(demo, next)
    expect(ch).toHaveLength(3)
    expect(ch).toContainEqual({ coll: 'sales', id: sale.id, data: expect.objectContaining({ notes: 'Cambiada' }) })
    expect(ch).toContainEqual({ coll: 'clients', id: demo.clients[0].id, data: null })
    expect(ch).toContainEqual({ coll: 'clients', id: 'cl-nuevo', data: expect.objectContaining({ name: 'Cliente nuevo' }) })
  })
  it('cada registro tiene un id propio (en la demo y al cargar datos viejos)', () => {
    for (const [k, v] of Object.entries(demo)) if (Array.isArray(v)) expect(new Set(v.map((r: { id: string }) => r.id)).size, k).toBe(v.length)
    const old = { ...demo, marketPrices: [demo.marketPrices[0], demo.marketPrices[0], demo.marketPrices[1]] } as DB
    expect(uniqueIds(old).marketPrices.map((r) => r.id)).toEqual([demo.marketPrices[0].id, `${demo.marketPrices[0].id}-2`, demo.marketPrices[1].id])
  })
  it('una copia idéntica (structuredClone) no tiene cambios', () => {
    expect(diffDB(demo, structuredClone(demo))).toEqual([])
  })
  it('aplicar los cambios a la base da lo mismo que el original', () => {
    const next: DB = { ...demo, sales: demo.sales.slice(2), movements: [...demo.movements, { ...demo.movements[0], id: 'mv-x', number: 'M-99999' }], settings: { ...demo.settings, companyName: 'Otra SA' } }
    const out = applyRecords(demo, diffDB(demo, next))
    expect(diffDB(next, out)).toEqual([])
    expect(out.settings.companyName).toBe('Otra SA')
    expect(demo.sales.length).toBeGreaterThan(out.sales.length) // no toca el original
  })
  it('arma los datos completos desde los registros del servidor', () => {
    const recs = diffDB(null, demo)
    const empty = { ...demo, sales: [], clients: [] } as DB
    const db = dbFromRecords(empty, recs, CURRENT_VERSION)
    expect(diffDB(demo, db)).toEqual([])
    expect(db.version).toBe(CURRENT_VERSION)
  })
})

describe('juntar la respuesta del servidor', () => {
  const base = demo
  it('aplica lo que cargaron otros y no pisa lo que se tocó mientras tanto', () => {
    const sale = demo.sales[0]
    const sent: DB = { ...base, sales: base.sales.map((s) => (s.id === sale.id ? { ...s, notes: 'enviado' } : s)) }
    // Mientras viajaba el pedido, la persona volvió a cambiar la misma venta.
    const latest: DB = { ...sent, sales: sent.sales.map((s) => (s.id === sale.id ? { ...s, notes: 'retocado' } : s)) }
    const fromOther = { ...demo.clients[0], name: 'Cambiado en otro celular' }
    const recs = [
      { coll: 'sales', id: sale.id, data: sent.sales.find((s) => s.id === sale.id) },
      { coll: 'clients', id: fromOther.id, data: fromOther },
    ]
    const m = mergeResponse(base, sent, latest, recs)
    expect(m.kept).toBe(1)
    expect(m.applied).toBe(1)
    expect((recordOf(m.local, 'sales', sale.id) as { notes: string }).notes).toBe('retocado')
    expect((recordOf(m.local, 'clients', fromOther.id) as { name: string }).name).toBe('Cambiado en otro celular')
    expect((recordOf(m.base, 'sales', sale.id) as { notes: string }).notes).toBe('enviado')
    // Queda pendiente sólo el retoque.
    expect(diffDB(m.base, m.local)).toEqual([{ coll: 'sales', id: sale.id, data: expect.objectContaining({ notes: 'retocado' }) }])
  })
  it('un cambio rechazado vuelve a como está en el servidor', () => {
    const mv = demo.movements[0]
    const sent: DB = { ...base, movements: base.movements.filter((x) => x.id !== mv.id) }
    const m = mergeResponse(base, sent, sent, [{ coll: 'movements', id: mv.id, data: mv }])
    expect(recordOf(m.local, 'movements', mv.id)).toEqual(mv)
    expect(diffDB(m.base, m.local)).toEqual([])
  })
  it('lo propio que vuelve igual no genera cambios', () => {
    const sent: DB = { ...base, clients: base.clients.map((c, i) => (i === 0 ? { ...c, phone: '2914000000' } : c)) }
    const m = mergeResponse(base, sent, sent, diffDB(base, sent))
    expect(m.applied).toBe(0)
    expect(m.local).toBe(sent)
  })
})

describe('registro de actividad', () => {
  it('resume en castellano, con género y plural', () => {
    const sale = { ...demo.sales[0], id: 'sa-n', number: 'V-0301' }
    const next: DB = { ...demo, sales: [...demo.sales, sale], movements: [...demo.movements, { ...demo.movements[0], id: 'a' }, { ...demo.movements[0], id: 'b' }] }
    expect(summarize(demo, diffDB(demo, next)).summary).toBe('Venta V-0301 nueva, con 2 cobros')
    // un cobro de una venta que ya existía (dividido: parte a la venta y el resto a cuenta)
    const s0 = demo.sales[0]
    const cobro = { ...demo.movements[0], id: 'c1', type: 'ingreso' as const, link: { kind: 'sale' as const, id: s0.id } }
    const pay: DB = { ...demo, movements: [...demo.movements, cobro] }
    expect(summarize(demo, diffDB(demo, pay)).summary).toBe(`Cobro de la venta ${s0.number}`)
    const split: DB = { ...demo, sales: demo.sales.map((x) => (x.id === s0.id ? { ...x, status: 'Cerrada' as const } : x)), movements: [...demo.movements, cobro, { ...cobro, id: 'c2', link: { kind: 'onAccount' as const, id: s0.clientId } }] }
    expect(summarize(demo, diffDB(demo, split)).summary).toBe(`Cobro de la venta ${s0.number}, y el resto a cuenta`)
    // el pago de una labor de contratista
    const t0 = demo.fieldTasks.find((t) => t.mode === 'contratista')!
    const labor: DB = { ...demo, movements: [...demo.movements, { ...demo.movements[0], id: 'p1', type: 'egreso' as const, link: { kind: 'task' as const, id: t0.id } }] }
    expect(summarize(demo, diffDB(demo, labor)).summary).toBe(`Pago de la labor ${t0.kind.toLowerCase()} del ${t0.date.split('-').reverse().slice(0, 2).join('/')}`)
    const del: DB = { ...demo, lots: demo.lots.slice(1) }
    expect(summarize(demo, diffDB(demo, del)).summary).toMatch(/^Lote .+ borrado$/)
    const cfg: DB = { ...demo, settings: { ...demo.settings, companyName: 'X' } }
    expect(summarize(demo, diffDB(demo, cfg)).summary).toBe('Configuración modificada')
  })
  it('anota quién y cuándo; los retoques seguidos del mismo registro van juntos', () => {
    const start = { ...demo, changeLog: [] }
    const c0 = start.clients[0]
    const step = (db: DB, name: string, at: string) => {
      const next = { ...db, clients: db.clients.map((c) => (c.id === c0.id ? { ...c, name } : c)) }
      return withLog(next, db, diffDB(db, next), admin, at)
    }
    let db = step(start, 'A', '2026-12-10T10:00:00.000Z')
    db = step(db, 'AB', '2026-12-10T10:00:05.000Z')
    db = step(db, 'ABC', '2026-12-10T10:00:09.000Z')
    expect(db.changeLog).toHaveLength(1)
    expect(db.changeLog[0]).toMatchObject({ userId: 'u-1', userName: 'Alex Fernandez', at: '2026-12-10T10:00:09.000Z' })
    db = step(db, 'ABCD', '2026-12-10T11:00:00.000Z')
    expect(db.changeLog).toHaveLength(2)
  })
  it('no crece sin límite', () => {
    let db: DB = { ...demo, changeLog: [] }
    for (let i = 0; i < MAX_LOG + 20; i++) {
      const next = { ...db, movements: [...db.movements, { ...demo.movements[0], id: `mv-l${i}` }] }
      db = withLog(next, db, diffDB(db, next), admin, new Date(Date.UTC(2026, 11, 10, 0, i)).toISOString())
    }
    expect(db.changeLog).toHaveLength(MAX_LOG)
  })
  it('no deja quedarse sin administrador', () => {
    const next = { ...demo, users: demo.users.map((u) => (u.role === 'Administrador' ? { ...u, role: 'Solo lectura' as const } : u)) }
    expect(checkChange('Administrador', diffDB(demo, next), next)?.message).toMatch(/al menos un administrador/)
    expect(checkChange('Encargado', diffDB(demo, next), next)?.message).toMatch(/no puede modificar configuración/)
  })
})

describe('usuario de este dispositivo', () => {
  it('sin elección, el primer administrador activo; una elección válida se respeta', () => {
    expect(localUser(demo.users, null)?.role).toBe('Administrador')
    const ro = demo.users.find((u) => u.role === 'Solo lectura')!
    expect(localUser(demo.users, ro.id)?.id).toBe(ro.id)
    expect(localUser(demo.users.map((u) => (u.id === ro.id ? { ...u, active: false } : u)), ro.id)?.role).toBe('Administrador')
  })
})

describe('deshacer', () => {
  it('vuelve a poner los registros restaurados en su lugar', () => {
    const base = structuredClone(createSeed('2026-12-10'))
    const victim = base.irrigationTurns[1]
    const removed = { ...base, irrigationTurns: base.irrigationTurns.filter((t) => t.id !== victim.id) }
    const recs = [{ coll: 'irrigationTurns', id: victim.id, data: recordOf(base, 'irrigationTurns', victim.id) }]
    const back = restoreOrder(applyRecords(removed, recs), base, recs)
    expect(back.irrigationTurns.map((t) => t.id)).toEqual(base.irrigationTurns.map((t) => t.id))
  })
})
