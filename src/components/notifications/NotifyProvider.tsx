import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useStore } from '@/data/store'
import type { Alert } from '@/data/selectors'
import { DEFAULT_PREFS, type NotifyPrefs } from '@/lib/notify-core'
import { deliver, readState, savePrefs, saveSchedule } from '@/lib/notify-device'
import { alertsFor, useForecast, type WeatherAlert } from '@/lib/weather'

interface NotifyCtx {
  /** Avisos de todas las áreas, del más urgente al menos. */
  alerts: Alert[]
  weather: WeatherAlert[]
  /** Avisos urgentes o de atención que todavía no se vieron en la campanita. */
  unseen: number
  isNew: (a: Alert) => boolean
  markSeen: () => void
  prefs: NotifyPrefs
  setPrefs: (p: NotifyPrefs) => Promise<void>
}

const Ctx = createContext<NotifyCtx | null>(null)
const SEEN_KEY = 'agromanager:avisos-vistos'
const sig = (a: Alert) => `${a.id}:${a.severity}`
const readSeen = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]')) } catch { return new Set() } }

export function NotifyProvider({ children }: { children: ReactNode }) {
  const { db, today } = useStore()
  const loc = db.settings.location
  const { days } = useForecast(loc?.lat, loc?.lng)
  const weather = useMemo(() => alertsFor(days), [days])
  // El cálculo de avisos se carga aparte, después de mostrar la pantalla (no suma peso al abrir la app).
  const [mod, setMod] = useState<typeof import('@/lib/notify') | null>(null)
  useEffect(() => { import('@/lib/notify').then(setMod).catch(() => {}) }, [])
  const alerts = useMemo(() => (mod ? mod.collectAlerts(db, today) : []), [mod, db, today])
  const [seen, setSeen] = useState(readSeen)
  const [prefs, setPrefsState] = useState<NotifyPrefs>(DEFAULT_PREFS)

  useEffect(() => { readState().then((s) => setPrefsState(s.prefs)) }, [])

  // Guarda la agenda cada vez que cambian los datos y muestra lo que corresponda.
  useEffect(() => {
    if (!mod) return
    const t = setTimeout(() => {
      saveSchedule(mod.buildSchedule(db, today, alerts, weather)).then(() => deliver(today)).catch(() => {})
    }, 1500)
    return () => clearTimeout(t)
  }, [mod, db, today, alerts, weather])

  // Al volver a la app y cada media hora con la app abierta.
  useEffect(() => {
    const run = () => { if (document.visibilityState === 'visible') deliver().catch(() => {}) }
    document.addEventListener('visibilitychange', run)
    const i = setInterval(run, 30 * 60 * 1000)
    return () => { document.removeEventListener('visibilitychange', run); clearInterval(i) }
  }, [])

  const urgent = useMemo(() => alerts.filter((a) => a.severity !== 'info'), [alerts])
  const isNew = useCallback((a: Alert) => a.severity !== 'info' && !seen.has(sig(a)), [seen])
  const unseen = urgent.filter(isNew).length
  const markSeen = useCallback(() => {
    const next = new Set(urgent.map(sig))
    try { localStorage.setItem(SEEN_KEY, JSON.stringify([...next])) } catch { /* sin almacenamiento */ }
    setSeen(next)
  }, [urgent])
  const setPrefs = useCallback(async (p: NotifyPrefs) => {
    setPrefsState(p)
    await savePrefs(p)
    if (p.enabled) await deliver()
  }, [])

  const value = useMemo(() => ({ alerts, weather, unseen, isNew, markSeen, prefs, setPrefs }), [alerts, weather, unseen, isNew, markSeen, prefs, setPrefs])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useNotify() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useNotify fuera de NotifyProvider')
  return c
}
