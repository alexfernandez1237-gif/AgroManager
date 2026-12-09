import { describe, expect, it } from 'vitest'
import { createSeed } from './seed'
import { CURRENT_VERSION, MIGRATIONS, MigrationError, migrateTo, type RawData } from './migrations'
import { prepareImport, prepareLoaded } from './persist'

const TODAY = '2026-12-09'
const seed = () => createSeed(TODAY) as unknown as RawData

describe('migraciones', () => {
  it('cada versión tiene su migración, en orden', () => {
    MIGRATIONS.forEach((m, i) => expect(m.to).toBe(MIGRATIONS[0].to + i))
    expect(MIGRATIONS.at(-1)!.to).toBe(CURRENT_VERSION)
  })

  it('ida y vuelta sin perder datos (v4 → v3 → v4)', () => {
    const v4 = seed()
    const { data: v3 } = migrateTo(v4, 3)
    expect(v3.version).toBe(3)
    expect(v3.fxRates).toBeUndefined()
    expect((v3.settings as Record<string, unknown>).units).toBeUndefined()
    // Lo que existía en la v3 queda intacto
    expect(v3.movements).toEqual(v4.movements)
    const { data: back } = migrateTo(v3, 4)
    expect(back.version).toBe(4)
    expect(back.movements).toEqual(v4.movements)
    expect((back.settings as Record<string, unknown>).units).toEqual({ bolsa20Kg: 20, bolsa25Kg: 25, bigBagKg: 500 })
  })

  it('no modifica el objeto original', () => {
    const v4 = seed()
    const copy = structuredClone(v4)
    migrateTo(v4, 3)
    expect(v4).toEqual(copy)
  })

  it('conserva datos de la v3 que la v4 ya tuviera (no pisa)', () => {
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
    const p = prepareLoaded(null, TODAY)
    expect(p.db.version).toBe(CURRENT_VERSION)
    expect(p.backup).toBeUndefined()
  })

  it('datos v3: los migra y pide copia de cómo estaban', () => {
    const v3 = migrateTo(seed(), 3).data
    v3.movements = (v3.movements as unknown[]).slice(0, 5) // datos "del usuario"
    const p = prepareLoaded(v3, TODAY)
    expect(p.db.version).toBe(CURRENT_VERSION)
    expect(p.db.movements).toHaveLength(5)
    expect(p.db.fxRates).toEqual([])
    expect(p.backup?.data.version).toBe(3)
    expect(p.notice).toMatch(/copia de seguridad/)
  })

  it('datos de una versión más nueva: no se tocan ni se guardan', () => {
    const future = { ...seed(), version: CURRENT_VERSION + 1 }
    const p = prepareLoaded(future, TODAY)
    expect(p.readOnly).toMatch(/versión más nueva/)
    expect(p.db.version).toBe(CURRENT_VERSION + 1)
    expect(p.backup).toBeUndefined()
  })

  it('datos ilegibles: guarda copia antes de cargar la demo', () => {
    const p = prepareLoaded({ hola: 1 }, TODAY)
    expect(p.backup?.data).toEqual({ hola: 1 })
    expect(p.notice).toMatch(/copia de seguridad/)
  })

  it('importar una copia vieja la actualiza; una que no es de la app se rechaza', () => {
    const v3 = migrateTo(seed(), 3).data
    expect(prepareImport(v3).version).toBe(CURRENT_VERSION)
    expect(() => prepareImport({ algo: true })).toThrow(/No es una copia/)
  })
})
