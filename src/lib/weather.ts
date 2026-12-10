/**
 * Pronóstico del tiempo con Open-Meteo (gratuito, sin clave).
 * Se guarda en caché 1 hora por ubicación. La ubicación se configura en
 * Configuración general → Ubicación del establecimiento.
 */
import { useCallback, useEffect, useState } from 'react'

export interface DayForecast { date: string; max: number; min: number; rain: number; wind: number; code: number }
export interface WeatherAlert { date: string; kind: 'helada' | 'lluvia' | 'viento' | 'calor'; text: string }

const TTL = 60 * 60 * 1000

export function describe(code: number) {
  if (code === 0) return 'Despejado'
  if (code <= 2) return 'Parcialmente nublado'
  if (code === 3) return 'Nublado'
  if (code <= 48) return 'Niebla'
  if (code <= 57) return 'Llovizna'
  if (code <= 67) return 'Lluvia'
  if (code <= 77) return 'Nieve'
  if (code <= 82) return 'Chaparrones'
  return 'Tormenta'
}

/** Umbrales de alerta agrícola (ajustables). */
export const THRESHOLDS = { frost: 0, rain: 15, wind: 50, heat: 35 }

export function alertsFor(days: DayForecast[]): WeatherAlert[] {
  const out: WeatherAlert[] = []
  for (const d of days) {
    if (d.min <= THRESHOLDS.frost) out.push({ date: d.date, kind: 'helada', text: `Riesgo de helada (mín. ${Math.round(d.min)} °C)` })
    if (d.rain >= THRESHOLDS.rain) out.push({ date: d.date, kind: 'lluvia', text: `Lluvia fuerte (${Math.round(d.rain)} mm)` })
    if (d.wind >= THRESHOLDS.wind) out.push({ date: d.date, kind: 'viento', text: `Viento fuerte (${Math.round(d.wind)} km/h)` })
    if (d.max >= THRESHOLDS.heat) out.push({ date: d.date, kind: 'calor', text: `Calor extremo (${Math.round(d.max)} °C)` })
  }
  return out
}

export function useForecast(lat?: number, lng?: number) {
  const [state, setState] = useState<{ days: DayForecast[]; error: string | null; loading: boolean }>({ days: [], error: null, loading: true })
  const load = useCallback(async (force = false) => {
    if (lat === undefined || lng === undefined) { setState({ days: [], error: 'Configurá la ubicación del establecimiento.', loading: false }); return }
    const key = `agromanager:wx:${lat.toFixed(2)},${lng.toFixed(2)}`
    try {
      const cached = sessionStorage.getItem(key)
      if (cached && !force) {
        const c = JSON.parse(cached) as { t: number; days: DayForecast[] }
        if (Date.now() - c.t < TTL) { setState({ days: c.days, error: null, loading: false }); return }
      }
    } catch { /* noop */ }
    setState((s) => ({ ...s, loading: true, error: null }))
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max,weather_code&timezone=auto&forecast_days=7`
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), 8000)
      const r = await fetch(url, { signal: ctrl.signal })
      clearTimeout(timer)
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const j = await r.json()
      const d = j.daily
      const days: DayForecast[] = d.time.map((t: string, i: number) => ({ date: t, max: d.temperature_2m_max[i], min: d.temperature_2m_min[i], rain: d.precipitation_sum[i] ?? 0, wind: d.wind_speed_10m_max[i] ?? 0, code: d.weather_code[i] ?? 0 }))
      try { sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), days })) } catch { /* noop */ }
      setState({ days, error: null, loading: false })
    } catch {
      setState({ days: [], error: 'No se pudo obtener el pronóstico (sin conexión con Open-Meteo).', loading: false })
    }
  }, [lat, lng])
  useEffect(() => { load() }, [load])
  return { ...state, reload: () => load(true) }
}
