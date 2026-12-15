import { describe, expect, it } from 'vitest'
import { upcoming, type DayForecast } from './weather'

const day = (date: string): DayForecast => ({ date, max: 25, min: 10, rain: 0, wind: 10, code: 1 })

describe('upcoming', () => {
  it('descarta del pronóstico guardado los días que ya pasaron (fecha local)', () => {
    const days = ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16'].map(day)
    expect(upcoming(days, new Date(2026, 11, 15, 23, 30)).map((d) => d.date)).toEqual(['2026-12-15', '2026-12-16'])
  })
  it('sin días por delante devuelve vacío', () => {
    expect(upcoming([day('2026-12-01')], new Date(2026, 11, 15))).toEqual([])
  })
})
