import { describe, expect, it } from 'vitest'
import { createSeed } from './seed'
import { CURRENT_VERSION, MIGRATIONS, MIN_VERSION, MigrationError, migrateTo, type RawData } from './migrations'
import { prepareImport, prepareLoaded } from './persist'

const TODAY = '2026-12-09'
const seed = () => createSeed(TODAY) as unknown as RawData

describe('migraciones', () => {
  it('cada versión tiene su migración, en orden', () => {
    MIGRATIONS.forEach((m, i) => expect(m.to).toBe(MIGRATIONS[0].to + i))
    expect(MIGRATIONS.at(-1)!.to).toBe(CURRENT_VERSION)
  })

  it('cada migración: subir y bajar devuelve exactamente lo mismo', () => {
    for (const m of MIGRATIONS) {
      const before = migrateTo(seed(), m.to - 1).data
      const up = m.up(structuredClone(before))
      expect(up.version).toBe(m.to)
      expect(m.down(up)).toEqual(before)
    }
  })

  it('bajar a la versión mínima y volver conserva lo esencial', () => {
    const now = seed()
    const { data: v3 } = migrateTo(now, MIN_VERSION)
    expect(v3.version).toBe(MIN_VERSION)
    expect(v3.fxRates).toBeUndefined()
    expect(v3.cheques).toBeUndefined()
    const { data: back } = migrateTo(v3, CURRENT_VERSION)
    const core = (d: RawData) => (d.movements as { id: string; amount: number; date: string; accountId: string }[]).map((x) => [x.id, x.amount, x.date, x.accountId])
    expect(core(back)).toEqual(core(now))
    expect((back.sales as { kg: number }[]).map((x) => x.kg)).toEqual((now.sales as { kg: number }[]).map((x) => x.kg))
    expect((back.settings as Record<string, unknown>).units).toEqual({ bolsa20Kg: 20, bolsa25Kg: 25, bigBagKg: 500 })
  })

  it('la v5 agrega moneda a cuentas, movimientos y operaciones, y la cartera de cheques', () => {
    const v4 = migrateTo(seed(), 4).data
    const v5 = migrateTo(v4, 5).data
    expect((v5.accounts as { currency: string }[]).every((a) => a.currency)).toBe(true)
    expect((v5.accounts as { kind: string }[]).some((a) => a.kind === 'Valores')).toBe(true)
    expect((v5.sales as { currency: string; unit: string }[]).every((s) => s.currency === 'ARS' && s.unit === 'kg')).toBe(true)
    expect(v5.cheques).toEqual([])
  })

  it('no modifica el objeto original', () => {
    const v4 = seed()
    const copy = structuredClone(v4)
    migrateTo(v4, 3)
    expect(v4).toEqual(copy)
  })

  it('no pisa datos que ya existieran', () => {
    const v3 = { ...migrateTo(seed(), 3).data, fxRates: [{ id: 'x', date: '2026-01-01', rate: 1000, source: 'previo' }] }
    expect(migrateTo(v3, 4).data.fxRates).toEqual([{ id: 'x', date: '2026-01-01', rate: 1000, source: 'previo' }])
  })

  it('rechaza versiones desconocidas con mensajes claros', () => {
    expect(() => migrateTo({ version: 2 } as RawData)).toThrow(/demasiado vieja/)
    expect(() => migrateTo({ version: 99 } as RawData)).toThrow(/más nueva/)
    expect(() => migrateTo({} as RawData)).toThrow(MigrationError)
  })
})

describe('al abrir la app', () => {
  it('sin datos: carga la demostración, sin copia', () => {
    const p = prepareLoaded(null, TODAY, createSeed)
    expect(p.db.version).toBe(CURRENT_VERSION)
    expect(p.backup).toBeUndefined()
  })

  it('datos v3: los migra y pide copia de cómo estaban', () => {
    const v3 = migrateTo(seed(), 3).data
    v3.movements = (v3.movements as unknown[]).slice(0, 5) // datos "del usuario"
    const p = prepareLoaded(v3, TODAY, createSeed)
    expect(p.db.version).toBe(CURRENT_VERSION)
    expect(p.db.movements).toHaveLength(5)
    expect(p.db.fxRates).toEqual([])
    expect(p.db.cheques).toEqual([])
    expect(p.backup?.data.version).toBe(3)
    expect(p.notice).toMatch(/copia de seguridad/)
  })

  it('datos de una versión más nueva: no se tocan ni se guardan', () => {
    const future = { ...seed(), version: CURRENT_VERSION + 1 }
    const p = prepareLoaded(future, TODAY, createSeed)
    expect(p.readOnly).toMatch(/versión más nueva/)
    expect(p.db.version).toBe(CURRENT_VERSION + 1)
    expect(p.backup).toBeUndefined()
  })

  it('datos ilegibles: guarda copia antes de cargar la demo', () => {
    const p = prepareLoaded({ hola: 1 }, TODAY, createSeed)
    expect(p.backup?.data).toEqual({ hola: 1 })
    expect(p.notice).toMatch(/copia de seguridad/)
  })

  it('importar una copia vieja la actualiza; una que no es de la app se rechaza', () => {
    const v3 = migrateTo(seed(), 3).data
    expect(prepareImport(v3).version).toBe(CURRENT_VERSION)
    expect(() => prepareImport({ algo: true })).toThrow(/No es una copia/)
  })
})
