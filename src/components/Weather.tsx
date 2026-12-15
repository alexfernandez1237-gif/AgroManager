import { CloudRain, CloudSun, RefreshCw, Snowflake, Sun, ThermometerSun, Wind, CloudFog, CloudLightning, Cloud, Settings2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useStore } from '@/data/store'
import { alertsFor, describe, useForecast } from '@/lib/weather'
import { Button, Card, Skeleton, Tip } from '@/components/ui'
import { parseDate } from '@/lib/format'
import { cn } from '@/lib/utils'

function WxIcon({ code, className }: { code: number; className?: string }) {
  const C = code === 0 ? Sun : code <= 2 ? CloudSun : code === 3 ? Cloud : code <= 48 ? CloudFog : code <= 67 || (code >= 80 && code <= 82) ? CloudRain : code <= 77 ? Snowflake : CloudLightning
  return <C className={className} strokeWidth={1.7} />
}

/** Pronóstico de 7 días con alertas agrícolas para la ubicación del establecimiento. */
/** "hace 3 h", "hace 2 días"… para avisar qué tan viejo es el pronóstico guardado. */
function staleAgo(t: number) {
  const h = Math.round((Date.now() - t) / 3_600_000)
  return h < 1 ? 'hace menos de una hora' : h < 24 ? `hace ${h}\u00a0h` : `hace ${Math.round(h / 24)} día${Math.round(h / 24) === 1 ? '' : 's'}`
}

export function WeatherCard({ compact = false }: { compact?: boolean }) {
  const { db } = useStore()
  const loc = db.settings.location
  const { days, error, loading, reload, staleSince } = useForecast(loc?.lat, loc?.lng)
  const alerts = alertsFor(days)
  return (
    <Card padded>
      <div className="flex items-start justify-between gap-2 mb-3">
        <div>
          <h2 className="text-[15px] font-semibold text-ink flex items-center gap-2"><CloudSun className="size-4 text-info" />Clima en el campo</h2>
          <p className="text-[12px] text-muted mt-0.5">{loc?.label ?? 'Sin ubicación'} · próximos 7 días</p>
        </div>
        <div className="flex gap-1">
          <Button size="icon-sm" variant="ghost" aria-label="Actualizar pronóstico" onClick={reload}><RefreshCw className={cn('size-3.5', loading && 'animate-spin')} /></Button>
          <Link to="/config/general#ubicacion" aria-label="Cambiar ubicación" className="size-8 grid place-items-center rounded-full text-ink-2 hover:bg-ink/[0.04]"><Settings2 className="size-3.5" /></Link>
        </div>
      </div>
      {loading && !days.length ? (
        <div className="grid grid-cols-7 gap-1.5">{Array.from({ length: 7 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
      ) : error ? (
        <div className="rounded-xl border border-dashed border-line-strong/80 px-3 py-4 text-[12.5px] text-muted text-center">
          {error}
          <div className="mt-2"><Button size="sm" onClick={reload}>Reintentar</Button></div>
        </div>
      ) : (
        <>
          {staleSince && <p className="mb-2 rounded-lg bg-warning-soft px-2.5 py-1.5 text-[12px] text-warning">Sin conexión: es el pronóstico guardado {staleAgo(staleSince)}.</p>}
          <div className={cn('grid gap-1.5', compact ? 'grid-cols-4 sm:grid-cols-7' : 'grid-cols-7')}>
            {days.map((d, i) => {
              const frost = d.min <= 0
              return (
                <Tip key={d.date} className="w-full" content={<>{describe(d.code)} · {Math.round(d.rain)} mm · viento {Math.round(d.wind)} km/h</>}>
                  <div className={cn('w-full rounded-xl px-1 py-2 text-center', i === 0 ? 'bg-info-soft' : 'bg-subtle', frost && 'ring-1 ring-info/50')}>
                    <div className="text-[11px] text-muted capitalize">{i === 0 ? 'Hoy' : parseDate(d.date).toLocaleDateString('es-AR', { weekday: 'short' }).replace('.', '')}</div>
                    <WxIcon code={d.code} className="size-5 mx-auto my-1 text-ink-2" />
                    <div className="text-[12.5px] font-semibold tabular text-ink">{Math.round(d.max)}°</div>
                    <div className={cn('text-[11px] tabular', frost ? 'text-info font-semibold' : 'text-muted')}>{Math.round(d.min)}°</div>
                    {d.rain >= 1 && <div className="text-[10px] text-info tabular">{Math.round(d.rain)} mm</div>}
                  </div>
                </Tip>
              )
            })}
          </div>
          {alerts.length > 0 ? (
            <ul className="mt-3 flex flex-col gap-1.5">
              {alerts.slice(0, 3).map((a, i) => (
                <li key={i} className={cn('flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-[12.5px]', a.kind === 'helada' ? 'bg-info-soft text-info' : a.kind === 'calor' ? 'bg-negative-soft text-negative' : 'bg-warning-soft text-warning')}>
                  {a.kind === 'helada' ? <Snowflake className="size-3.5" /> : a.kind === 'viento' ? <Wind className="size-3.5" /> : a.kind === 'calor' ? <ThermometerSun className="size-3.5" /> : <CloudRain className="size-3.5" />}
                  <span className="font-medium">{parseDate(a.date).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric' })}:</span> {a.text}
                </li>
              ))}
            </ul>
          ) : <p className="mt-3 text-[12px] text-muted">Sin alertas de helada, lluvia fuerte ni viento para la semana.</p>}
          <p className="mt-2 text-[10.5px] text-faint">Datos: Open-Meteo</p>
        </>
      )}
    </Card>
  )
}
