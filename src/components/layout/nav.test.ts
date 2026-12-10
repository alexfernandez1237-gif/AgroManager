import { describe, expect, it } from 'vitest'
import { navFor } from './nav'

const labels = (r: Parameters<typeof navFor>[0]) => navFor(r).flatMap((s) => s.items.map((i) => i.label))

describe('menú según los roles del negocio', () => {
  it('sin roles elegidos muestra todo', () => {
    expect(labels([])).toContain('Tierras')
    expect(labels(undefined)).toContain('Riego')
  })
  it('un acopiador que no produce no ve los módulos de tierras', () => {
    const l = labels(['acopiador'])
    expect(l).not.toContain('Tierras')
    expect(l).not.toContain('Arrendamientos')
    expect(l).toContain('Compras')
  })
  it('un propietario ve tierras y arrendamientos', () => {
    expect(labels(['propietario'])).toEqual(expect.arrayContaining(['Tierras', 'Arrendamientos', 'Riego']))
  })
})
