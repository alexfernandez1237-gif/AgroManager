/** Marco de la vista simple: sin menú lateral ni barra de botones, sólo el nombre de la empresa y quién está mirando. */
import { ErrorBoundary } from '../ErrorBoundary'
import { lazy, Suspense, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ChevronLeft, LayoutGrid, RefreshCw, UserCheck } from 'lucide-react'
import { useStore } from '@/data/store'
import { MediaAvatar } from '@/components/media'
import { MenuItem, PageSkeleton, Popover, useToast } from '@/components/ui'
import { when } from '@/lib/sync-status'
import { BrandMark } from './Logo'
import { OverlayHost } from './OverlayHost'
import { NotificationBell } from '../notifications/NotificationBell'
import { useUI } from './ui-state'

const SimpleHome = lazy(() => import('@/pages/Simple').then((m) => ({ default: m.SimpleHome })))

function UserMenu() {
  const { user, sync, syncNow } = useStore()
  const { setSimple } = useUI()
  const navigate = useNavigate()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const status = !sync.on ? 'Datos de este dispositivo'
    : sync.phase === 'offline' ? `Sin internet · datos de ${when(sync.lastSync)}`
    : sync.phase === 'expired' ? 'Hay que volver a entrar'
    : sync.phase === 'syncing' ? 'Actualizando…'
    : `Datos al día · ${when(sync.lastSync)}`
  const bad = sync.on && (sync.phase === 'offline' || sync.phase === 'error' || sync.phase === 'expired' || sync.phase === 'outdated')
  const go = (to: string) => { setOpen(false); navigate(to) }
  return (
    <Popover open={open} onClose={() => setOpen(false)} className="w-72 p-1.5" anchor={
      <button type="button" onClick={() => setOpen(!open)} className="flex items-center gap-2.5 h-11 pl-1.5 pr-2.5 rounded-xl hover:bg-ink/[0.05] cursor-pointer">
        <span className="relative">
          <MediaAvatar kind="user" refId={user?.id ?? ''} name={user?.name ?? 'Usuario'} className="size-8 text-[12px]" />
          {sync.on && <span className={`absolute -bottom-0.5 -right-0.5 size-3 rounded-full ring-2 ring-canvas ${bad ? 'bg-warning' : 'bg-positive'}`} />}
        </span>
        <span className="sr-only">{user?.name ?? 'Usuario'}: {status}</span>
        <span aria-hidden className="hidden sm:flex flex-col items-start leading-tight">
          <span className="text-[14px] font-medium text-ink">{user?.name.split(' ')[0]}</span>
          <span className="text-[12px] text-muted">{status}</span>
        </span>
      </button>
    }>
      <div className="px-2.5 pt-1.5 pb-2">
        <div className="text-[14px] font-medium text-ink">{user?.name}</div>
        <div className={`text-[12.5px] ${bad ? 'text-warning' : 'text-muted'}`}>{status}</div>
      </div>
      {sync.on && sync.phase !== 'expired' && <MenuItem icon={<RefreshCw />} onClick={async () => { setOpen(false); try { await syncNow(); toast({ tone: 'success', title: 'Datos actualizados' }) } catch (e) { toast({ tone: 'error', title: 'No se pudo actualizar', description: e instanceof Error ? e.message : undefined }) } }}>Actualizar ahora</MenuItem>}
      <MenuItem icon={<UserCheck />} onClick={() => go('/config/usuarios')}>{sync.phase === 'expired' || !sync.on ? 'Entrar con mi usuario' : 'Mi usuario'}</MenuItem>
      <MenuItem icon={<LayoutGrid />} onClick={() => { setOpen(false); setSimple(false); navigate('/') }}>Ver la app completa</MenuItem>
    </Popover>
  )
}

export function SimpleShell() {
  const { db } = useStore()
  const { pathname } = useLocation()
  const home = pathname === '/'
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="sticky top-0 z-30 pt-3 px-3 print:hidden">
        <div className="max-w-2xl mx-auto h-14 pl-3 pr-2 flex items-center gap-3 rounded-full on-bar bg-bar border border-bar shadow-pop">
          {home ? (
            <div className="flex items-center gap-2.5 min-w-0">
              <BrandMark className="size-9 shrink-0" />
              <span className="text-[16px] font-semibold text-ink truncate">{db.settings.companyName.replace(/\s*\(demo\)\s*$/i, '')}</span>
            </div>
          ) : (
            <Link to="/" className="inline-flex items-center gap-1 h-11 pr-3 -ml-1 rounded-xl text-[16px] font-medium text-ink hover:bg-ink/[0.05]"><ChevronLeft className="size-6" />Volver al resumen</Link>
          )}
          <div className="flex-1" />
          <NotificationBell />
          <UserMenu />
        </div>
      </header>
      <main key={pathname} className={home ? 'px-4 pt-5 pb-16 animate-fade-in' : 'px-4 sm:px-6 lg:px-8 pt-6 pb-16 w-full max-w-[1440px] mx-auto animate-fade-in'}>
        <ErrorBoundary>{home ? <Suspense fallback={<PageSkeleton />}><SimpleHome /></Suspense> : <Outlet />}</ErrorBoundary>
      </main>
      <OverlayHost />
    </div>
  )
}
