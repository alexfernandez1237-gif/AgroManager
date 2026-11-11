/**
 * Colores para gráficos y elementos dibujados con SVG/JS (donde las variables CSS no llegan).
 * Son "live bindings": al cambiar el tema se reasignan y quien los importa ve el valor nuevo
 * (la pantalla se vuelve a dibujar en AppLayout al cambiar el tema).
 */
const LIGHT = {
  series: ['#1f8a5b', '#2a78d6', '#eb6834', '#6250d6', '#eda100', '#e87ba4'],
  other: '#b9bbbe', income: '#1f8a5b', expense: '#eda100',
  brand: '#1f6b47', positive: '#1f8a5b', negative: '#c8423b', warning: '#b86e14',
  heat: ['var(--color-line)', '#bfe3cd', '#7fc59f', '#3a9f6c', '#1f6b47'],
  dot: '#ffffff',
}
// Oscuro premium: acento lima y tonos claros que contrastan sobre casi negro.
const DARK = {
  series: ['#b8e06a', '#6cb4f5', '#ff9a62', '#a99cff', '#f2c14e', '#f28db8'],
  other: '#5d665e', income: '#b8e06a', expense: '#f2c14e',
  brand: '#b8e06a', positive: '#8fd47a', negative: '#ff8a7a', warning: '#f2c14e',
  heat: ['var(--color-line)', '#2c4219', '#4f7228', '#86ad45', '#b8e06a'],
  dot: '#0d110e',
}

export let SERIES = [...LIGHT.series]
export let OTHER = LIGHT.other
export let INCOME = LIGHT.income
export let EXPENSE = LIGHT.expense
export let BRAND = LIGHT.brand
export let POSITIVE = LIGHT.positive
export let NEGATIVE = LIGHT.negative
export let WARNING = LIGHT.warning
export let HEAT = [...LIGHT.heat]
/** Color de bordes y puntos que deben "recortar" sobre el fondo. */
export let DOT = LIGHT.dot

export const isDark = () => typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark'

export function syncPalette() {
  const p = isDark() ? DARK : LIGHT
  SERIES = [...p.series]; OTHER = p.other; INCOME = p.income; EXPENSE = p.expense
  BRAND = p.brand; POSITIVE = p.positive; NEGATIVE = p.negative; WARNING = p.warning
  HEAT = [...p.heat]; DOT = p.dot
}
