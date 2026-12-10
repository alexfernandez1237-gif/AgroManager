/** Textos del estado de la sincronización (barra superior y Configuración → Usuarios). */
import type { SyncInfo } from '@/data/sync-engine'

/** "hace 3 min", "hoy 14:05", "12/11 09:30". */
export function when(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return 'nunca'
  const t = new Date(iso).getTime()
  const s = Math.round((now - t) / 1000)
  if (s > -60 && s < 45) return 'recién'
  if (s > 0 && s < 3600) return `hace ${Math.max(1, Math.round(s / 60))} min`
  const d = new Date(iso)
  const hm = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })
  if (new Date(now).toDateString() === d.toDateString()) return `hoy ${hm}`
  return `${d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })} ${hm}`
}

export function syncLabel(s: SyncInfo): { text: string; tone: 'positive' | 'warning' | 'negative' | 'neutral' | 'info' } {
  if (!s.on) return { text: 'Solo en este dispositivo', tone: 'neutral' }
  switch (s.phase) {
    case 'syncing': return { text: 'Sincronizando…', tone: 'info' }
    case 'offline': return { text: s.pending ? `Sin conexión · ${s.pending} cambio${s.pending === 1 ? '' : 's'} sin subir` : 'Sin conexión', tone: 'warning' }
    case 'expired': return { text: 'Hay que volver a entrar', tone: 'negative' }
    case 'outdated': return { text: 'Actualizá la app', tone: 'negative' }
    case 'error': return { text: 'Error al sincronizar', tone: 'negative' }
    default: return { text: s.lastSync ? `Sincronizado ${when(s.lastSync)}` : 'Conectado', tone: 'positive' }
  }
}
