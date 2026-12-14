import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, BellRing, CheckCircle2, CloudSun, Settings2 } from 'lucide-react'
import { Popover } from '@/components/ui'
import { money } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useNotify } from './NotifyProvider'

const DOT = { critical: 'bg-negative ring-negative/15', warning: 'bg-warning ring-warning/15', info: 'bg-info ring-info/15' }

/** Campanita: todos los avisos en un lugar, con los nuevos marcados. */
export function NotificationBell() {
  const { alerts, weather, unseen, isNew, markSeen, prefs } = useNotify()
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const go = (to: string) => { markSeen(); setOpen(false); navigate(to, { viewTransition: true }) }
  const toggle = () => { if (open) markSeen(); setOpen(!open) }
  const close = () => { markSeen(); setOpen(false) }
  const list = alerts.slice(0, 40)
  return (
    <Popover
      open={open}
      onClose={close}
      className="w-[min(380px,calc(100vw-24px))] p-0 overflow-hidden"
      anchor={
        <button type="button" onClick={toggle} aria-expanded={open} aria-haspopup="dialog"
          aria-label={unseen ? `Avisos: ${unseen} nuevos` : 'Avisos'}
          className="relative size-9 grid place-items-center rounded-full border border-line text-muted hover:text-ink hover:border-line-strong transition-colors cursor-pointer">
          {unseen ? <BellRing className="size-[17px] text-ink" /> : <Bell className="size-[17px]" />}
          {unseen > 0 && <span aria-hidden className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-negative text-on-brand text-[10.5px] font-semibold grid place-items-center tabular ring-2 ring-surface">{unseen > 99 ? '99+' : unseen}</span>}
        </button>
      }
    >
      <div role="dialog" aria-label="Avisos">
        <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2.5 border-b border-line">
          <div>
            <h2 className="text-[15px] font-semibold text-ink">Avisos</h2>
            <p className="text-[12px] text-muted">{unseen ? `${unseen} nuevos desde la última vez` : 'Estás al día con lo nuevo'}</p>
          </div>
          <button type="button" onClick={() => go('/config/notificaciones')} aria-label="Configurar notificaciones" title="Configurar notificaciones"
            className="size-8 grid place-items-center rounded-full text-muted hover:text-ink hover:bg-ink/[0.05] cursor-pointer"><Settings2 className="size-4" /></button>
        </div>
        <div className="max-h-[min(60dvh,440px)] overflow-y-auto scrollbar-thin p-1.5">
          {weather.map((w) => (
            <button key={`${w.date}${w.kind}`} type="button" onClick={() => go('/')} className="w-full flex items-center gap-3 rounded-2xl px-2.5 py-2 text-left hover:bg-ink/[0.04] cursor-pointer">
              <span className="size-8 rounded-full bg-info-soft text-info grid place-items-center shrink-0"><CloudSun className="size-4" /></span>
              <span className="min-w-0">
                <span className="block text-[13.5px] font-medium text-ink truncate">{w.text}</span>
                <span className="block text-[12px] text-muted">Pronóstico para el {w.date.slice(8)}/{w.date.slice(5, 7)}</span>
              </span>
            </button>
          ))}
          {list.length === 0 && weather.length === 0 && (
            <div className="flex flex-col items-center text-center py-10 text-muted text-[13px]"><CheckCircle2 className="size-8 text-positive mb-2" />No hay pendientes.</div>
          )}
          {list.map((a) => {
            const fresh = isNew(a)
            return (
              <button key={a.id} type="button" onClick={() => go(a.to)} className={cn('w-full flex items-center gap-3 rounded-2xl px-2.5 py-2 text-left hover:bg-ink/[0.04] cursor-pointer', fresh && 'bg-brand-50/60')}>
                <span className="size-8 grid place-items-center shrink-0">
                  <span className={cn('size-2 rounded-full ring-4', DOT[a.severity])} role="img" aria-label={a.severity === 'critical' ? 'Urgente' : a.severity === 'warning' ? 'Atención' : 'Aviso'} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="text-[13.5px] font-medium text-ink truncate">{a.title}</span>
                    {fresh && <span className="shrink-0 rounded-full bg-brand-600 text-on-brand text-[10px] font-semibold px-1.5 py-px">Nuevo</span>}
                  </span>
                  <span className="block text-[12px] text-muted truncate">{a.detail}{a.amount !== undefined && <> · <span className="tabular text-ink-2">{money(a.amount)}</span></>}</span>
                </span>
              </button>
            )
          })}
          {alerts.length > list.length && <p className="px-3 py-2 text-[12px] text-muted">Y {alerts.length - list.length} avisos más en el inicio.</p>}
        </div>
        {!prefs.enabled && (
          <div className="border-t border-line p-3">
            <button type="button" onClick={() => go('/config/notificaciones')} className="w-full flex items-center gap-3 rounded-2xl bg-brand-50 px-3 py-2.5 text-left cursor-pointer hover:bg-brand-100/70">
              <BellRing className="size-4 text-brand-700 shrink-0" />
              <span className="min-w-0">
                <span className="block text-[13px] font-medium text-brand-700">Recibir los avisos en este celular</span>
                <span className="block text-[12px] text-muted">Te avisa de vencimientos, cheques y heladas aunque no estés mirando la app.</span>
              </span>
            </button>
          </div>
        )}
      </div>
    </Popover>
  )
}
