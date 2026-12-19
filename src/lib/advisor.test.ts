import { describe, expect, it } from 'vitest'
import { createSeed } from '@/data/seed'
import { normalize } from '@/data/normalize'
import { advisorContext } from './advisor-context'
import { costOf, looksLikeKey } from './advisor'

describe('asesor', () => {
  const today = '2026-12-19'
  const db = normalize(createSeed(today))

  it('arma el resumen del negocio con las secciones clave', () => {
    const t = advisorContext(db, today)
    for (const s of ['## Plata disponible', '## Deudas y compromisos', '## Stock actual', '## Lotes: rinde, costo y margen', '## Avisos pendientes de la app']) expect(t).toContain(s)
    expect(t).toContain('Cebollas Tiziano')
    expect(t).not.toMatch(/NaN|undefined/)
    // Que entre holgado en una consulta: menos de ~40 mil caracteres.
    expect(t.length).toBeLessThan(40_000)
  })

  it('calcula el costo de una consulta con los precios de lista', () => {
    const c = costOf({ input_tokens: 1_000_000, output_tokens: 100_000, cache_creation_input_tokens: 0, cache_read_input_tokens: 1_000_000, server_tool_use: { web_search_requests: 2, web_fetch_requests: 0 } })
    expect(c).toBeCloseTo(4 + 2 + 0.2 + 0.02, 5)
  })

  it('reconoce el formato de la clave', () => {
    expect(looksLikeKey('sk-ant-api03-' + 'a'.repeat(30))).toBe(true)
    expect(looksLikeKey('hola')).toBe(false)
  })
})
