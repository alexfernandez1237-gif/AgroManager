import { useEffect, useMemo, useState } from 'react'
import { BellOff, BellRing, CalendarClock, Smartphone } from 'lucide-react'
import { useStore } from '@/data/store'
import { Badge, Button, Card, CardHeader, Checkbox, PageHeader, useToast } from '@/components/ui'
import { useNotify } from '@/components/notifications/NotifyProvider'
import { buildSchedule, GROUPS } from '@/lib/notify'
import { requestPermission, support, testNotification, type Support } from '@/lib/notify-device'
import { date, diffDays } from '@/lib/format'

export function Notificaciones() {
  const { db, today } = useStore()
  const { alerts, weather, prefs, setPrefs } = useNotify()
  const toast = useToast()
  const [sup, setSup] = useState<Support | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { support().then(setSup) }, [])
  const refresh = () => support().then(setSup)

  // Próximas notificaciones (desde mañana), para que se vea qué va a llegar.
  const upcoming = useMemo(() => buildSchedule(db, today, alerts, weather).filter((s) => s.on > today && prefs.groups[s.group] !== false).sort((a, b) => a.on.localeCompare(b.on)).slice(0, 8), [db, today, alerts, weather, prefs])

  const enable = async () => {
    setBusy(true)
    try {
      const ok = await requestPermission()
      await refresh()
      if (!ok) { toast({ tone: 'warning', title: 'El navegador no dio permiso', description: 'Habilitalo desde el candado de la barra de direcciones o en los ajustes de la app.' }); return }
      await setPrefs({ ...prefs, enabled: true })
      toast({ tone: 'success', title: 'Notificaciones activadas en este dispositivo' })
    } finally { setBusy(false) }
  }
  const disable = async () => { await setPrefs({ ...prefs, enabled: false }); toast({ tone: 'info', title: 'Notificaciones desactivadas en este dispositivo' }) }

  const denied = sup?.permission === 'denied'
  const on = prefs.enabled && sup?.permission === 'granted'

  return (
    <div className="flex flex-col gap-5 max-w-3xl [&>:first-child]:mb-3">
      <PageHeader title="Notificaciones" description="Avisos en el celular de vencimientos, cheques, stock y clima. Se configuran en cada dispositivo." />

      <Card padded>
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <span className={`size-12 rounded-full grid place-items-center shrink-0 ${on ? 'bg-positive-soft text-positive' : 'bg-ink/[0.05] text-muted'}`}>
            {on ? <BellRing className="size-5" /> : <BellOff className="size-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold text-ink flex items-center gap-2 flex-wrap">
              {on ? 'Activadas en este dispositivo' : 'Desactivadas en este dispositivo'}
              {on && sup?.background && <Badge tone="positive">También con la app cerrada</Badge>}
            </h2>
            <p className="text-[13px] text-muted mt-0.5">
              {sup === null ? 'Revisando el navegador…'
                : sup.needsInstall ? 'En iPhone primero agregá AgroManager a la pantalla de inicio (Compartir → Agregar a inicio) y abrila desde ahí.'
                : !sup.ok ? 'Este navegador no permite notificaciones. Probá con Chrome en Android o instalando la app.'
                : denied ? 'Las bloqueaste en el navegador. Para volver a activarlas, tocá el candado de la barra de direcciones → Notificaciones → Permitir.'
                : on ? (sup.background ? 'Te llegan aunque no tengas la app abierta (el celular revisa unas veces por día).' : 'Te llegan al abrir la app y mientras la tengas abierta. Instalala en el celular para recibirlas también con la app cerrada.')
                : 'Activalas para que el celular te avise el día anterior a cada vencimiento y cuando haya algo urgente.'}
            </p>
          </div>
          <div className="flex gap-2 shrink-0">
            {on && <Button onClick={() => testNotification().catch(() => toast({ tone: 'error', title: 'No se pudo mostrar la prueba' }))}>Probar</Button>}
            {on ? <Button variant="ghost" onClick={disable}>Desactivar</Button>
              : <Button variant="primary" icon={<Smartphone className="size-4" />} disabled={busy || !sup?.ok || denied} onClick={enable}>Activar</Button>}
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="Qué te avisa" subtitle="Elegí los temas. Lo urgente llega el mismo día y los vencimientos el día anterior." />
        <div className="px-6 pb-6 grid sm:grid-cols-2 gap-x-6 gap-y-4">
          {GROUPS.map((g) => (
            <Checkbox key={g.key} label={g.label} description={g.hint} checked={prefs.groups[g.key] !== false}
              onChange={(v) => setPrefs({ ...prefs, groups: { ...prefs.groups, [g.key]: v } })} />
          ))}
        </div>
      </Card>

      <Card>
        <CardHeader title="Próximos avisos" subtitle="Lo que te va a llegar en los próximos días con estos temas." />
        <div className="px-3 pb-3">
          {upcoming.length === 0 && <p className="px-3 pb-3 text-[13px] text-muted">No hay vencimientos en las próximas dos semanas.</p>}
          {upcoming.map((s) => (
            <div key={s.id} className="flex items-center gap-3 rounded-2xl px-3 py-2.5 border-b border-line/60 last:border-0">
              <span className="self-start size-8 rounded-full bg-ink/[0.05] text-muted grid place-items-center shrink-0"><CalendarClock className="size-4" /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-medium text-ink leading-snug line-clamp-2">{s.title}</span>
                <span className="block text-[12px] text-muted line-clamp-2">{s.body.replace(/\$ /g, '$\u00a0')}</span>
              </span>
              <span className="self-start mt-0.5 text-[12px] text-muted whitespace-nowrap tabular" title={date(s.on)}>{((d) => (d <= 0 ? 'Hoy' : d === 1 ? 'Mañana' : `${s.on.slice(8, 10)}/${s.on.slice(5, 7)}`))(diffDays(s.on, today))}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}
