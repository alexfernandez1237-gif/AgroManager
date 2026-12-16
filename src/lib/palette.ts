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

/** Color de cada cultivo en mapas y planos: fijo para los de la demo, de la paleta (según el orden del producto) para el resto. */
const CROP_FIXED: Record<string, string> = { 'p-val': '#1f8a5b', 'p-mor': '#6250d6', 'p-zap': '#eda100', 'p-tri': '#c2853a', 'p-gis': '#3b82c4' }
const CROP_PALETTE = ['#1f8a5b', '#6250d6', '#eda100', '#3b82c4', '#c2853a', '#d0505f', '#1aa3a3', '#a35bc4']
export const cropColor = (productIds: string[], pid: string) => CROP_FIXED[pid] ?? CROP_PALETTE[Math.max(0, productIds.indexOf(pid)) % CROP_PALETTE.length]

/**
 * Segmentos de una barra de composición: los primeros `n` con color propio y el resto juntos
 * en "Otros". Si sobra uno solo, se muestra con su nombre (agruparlo no ahorra nada).
 */
export function topSegments<T extends { label: string; value: number }>(items: T[], n: number, other = 'Otros'): (T & { color: string })[] {
  const keep = items.length === n + 1 ? n + 1 : n
  const head = items.slice(0, keep).map((x, i) => ({ ...x, color: SERIES[i] ?? OTHER }))
  if (items.length <= keep) return head
  return [...head, { label: other, value: items.slice(keep).reduce((s, x) => s + x.value, 0), color: OTHER } as T & { color: string }]
}
