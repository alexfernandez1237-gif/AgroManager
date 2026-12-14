/**
 * Colores para gráficos y elementos dibujados con SVG/JS.
 * Son variables CSS: cambian solas entre el tema claro y el oscuro (ver src/index.css).
 * Para transparencias usá `mix(color, 40)` en lugar de concatenar alfa en hexadecimal.
 */
export const SERIES = ['var(--color-s1)', 'var(--color-s2)', 'var(--color-s3)', 'var(--color-s4)', 'var(--color-s5)', 'var(--color-s6)']
export const OTHER = 'var(--color-faint)'
export const INCOME = 'var(--color-s1)'
export const EXPENSE = 'var(--color-s2)'
export const POSITIVE = 'var(--color-positive)'
export const NEGATIVE = 'var(--color-negative)'
export const WARNING = 'var(--color-warning)'
export const HEAT = ['var(--color-line)', 'var(--color-brand-200)', 'var(--color-brand-300)', 'var(--color-brand-400)', 'var(--color-brand-600)']
/** Color de bordes y puntos que deben "recortar" sobre el fondo. */
export const DOT = 'var(--color-surface)'
/** El color con un porcentaje de opacidad (funciona con variables CSS). */
export const mix = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`
