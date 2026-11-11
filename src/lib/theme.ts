import { useEffect, useState } from 'react'
import { syncPalette } from './palette'

export type ThemePref = 'light' | 'dark' | 'system'
const KEY = 'agromanager:theme-v2'

export function getPref(): ThemePref {
  try { return (localStorage.getItem(KEY) as ThemePref) || 'dark' } catch { return 'dark' }
}
export function applyTheme(pref: ThemePref = getPref()) {
  const dark = pref === 'dark' || (pref === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches)
  const next = dark ? 'dark' : 'light'
  const changed = document.documentElement.dataset.theme !== next
  document.documentElement.dataset.theme = next
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0d110e' : '#f6f6f2')
  syncPalette()
  // Sólo se avisa (y se redibuja la pantalla) si el tema cambió de verdad.
  if (changed) window.dispatchEvent(new Event('agm:theme'))
}

/** Preferencia de tema (claro, oscuro o según el sistema), guardada por navegador. */
export function useTheme() {
  const [pref, setPref] = useState<ThemePref>(getPref)
  useEffect(() => {
    applyTheme(pref)
    try { localStorage.setItem(KEY, pref) } catch { /* noop */ }
    if (pref !== 'system') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const on = () => applyTheme('system')
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [pref])
  const resolved = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
  return { pref, setPref, resolved }
}
