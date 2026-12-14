import { describe, expect, it } from 'vitest'
import { cn } from './utils'

describe('cn: une clases y la última gana si chocan', () => {
  it('omite valores vacíos', () => {
    expect(cn('a', false, null, undefined, 'b')).toBe('a b')
  })
  it('el alto y el relleno pasados pisan los del componente', () => {
    expect(cn('h-10 px-4 rounded-full', 'h-8 px-3')).toBe('rounded-full h-8 px-3')
  })
  it('distingue tamaño de letra y color propios del tema', () => {
    expect(cn('text-[13px] text-ink', 'text-muted')).toBe('text-[13px] text-muted')
    expect(cn('text-ink', 'text-[15px]')).toBe('text-ink text-[15px]')
  })
  it('las sombras del tema se reemplazan entre sí', () => {
    expect(cn('shadow-card', 'shadow-pop')).toBe('shadow-pop')
  })
  it('los fondos de marca se reemplazan entre sí', () => {
    expect(cn('bg-brand-600 text-on-brand', 'bg-negative')).toBe('text-on-brand bg-negative')
  })
})
