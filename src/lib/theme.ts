/** Tema de la app: claro por defecto; se puede elegir oscuro o que siga al sistema (por dispositivo).
 *  Las facturas y documentos impresos salen siempre en blanco. */
export type ThemePref = 'claro' | 'oscuro' | 'auto'
const KEY = 'agromanager:tema'
const COLORS = { light: '#eff0f7', dark: '#0b0c1e' } as const

export function getThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'oscuro' || v === 'auto' ? v : 'claro'
  } catch {
    return 'claro'
  }
}

const media = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null)

export function resolveTheme(pref: ThemePref = getThemePref()): 'light' | 'dark' {
  if (pref === 'auto') return media()?.matches ? 'dark' : 'light'
  return pref === 'oscuro' ? 'dark' : 'light'
}

export function applyTheme(pref: ThemePref = getThemePref()) {
  const t = resolveTheme(pref)
  document.documentElement.dataset.theme = t
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COLORS[t])
}

export function setThemePref(pref: ThemePref) {
  try { localStorage.setItem(KEY, pref) } catch { /* noop */ }
  applyTheme(pref)
}

// Si sigue al sistema, cambia solo cuando cambia el sistema.
media()?.addEventListener?.('change', () => { if (getThemePref() === 'auto') applyTheme('auto') })
