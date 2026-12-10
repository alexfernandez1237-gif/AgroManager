import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { CalendarDays, ChevronDown, CloudOff, Eye, Menu, Search, Settings, Check } from 'lucide-react'
import { MediaAvatar } from '@/components/media'
import { findNav, findSection } from './nav'
import { useUI } from './ui-state'
import { useStore } from '@/data/store'
import { PERIODS } from '@/data/selectors'
import { MenuItem, Popover } from '@/components/ui'
import { longToday } from '@/lib/format'
import { syncLabel } from '@/lib/sync-status'

function PeriodPicker() {
  const { period, setPeriod } = useUI()
  const [open, setOpen] = useState(false)
  const current = PERIODS.find((p) => p.key === period)!
  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      anchor={
        <button onClick={() => setOpen(!open)} className="h-9 inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-3 text-[13px] text-ink-2 hover:border-line-strong shadow-xs cursor-pointer">
          <CalendarDays className="size-4 text-muted" />
          <span className="hidden sm:inline">{current.label}</span>
          <span className="sm:hidden">{current.short}</span>
          <ChevronDown className="size-3.5 text-faint" />
        </button>
      }
    >
      <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">Período</div>
      {PERIODS.map((p) => (
        <MenuItem key={p.key} onClick={() => { setPeriod(p.key); setOpen(false) }} icon={p.key === period ? <Check className="text-brand-600" /> : <span className="size-4" />}>
          {p.label}
        </MenuItem>
      ))}
    </Popover>
  )
}



/** Usuario activo (lleva a Usuarios y sincronización), con un punto de color que muestra el estado de la sincronización. */
function Profile() {
  const { user, sync, canWrite } = useStore()
  const navigate = useNavigate()
  const st = syncLabel(sync)
  const dot = { positive: 'bg-positive', warning: 'bg-warning', negative: 'bg-negative', info: 'bg-info animate-pulse', neutral: 'bg-faint' }[st.tone]
  return (
    <div className="flex items-center gap-1.5">
      {!canWrite && (
        <span className="inline-flex items-center gap-1 h-7 rounded-full bg-info-soft text-info px-2 text-[12px] font-medium" title="Tu usuario es de solo lectura: podés ver todo pero no cargar ni modificar.">
          <Eye className="size-3.5" /><span className="hidden sm:inline">Modo consulta</span>
        </span>
      )}
      <button onClick={() => navigate('/config/usuarios')} title={`${user?.name ?? 'Usuario'}${user ? ` · ${user.role}` : ''} — ${st.text}`} className="flex items-center gap-2 rounded-lg pl-1 pr-1.5 sm:pr-2 h-9 hover:bg-ink/[0.04] cursor-pointer" aria-label={`Usuario y sincronización: ${st.text}`}>
        <span className="relative">
          <MediaAvatar kind="user" refId={user?.id ?? ''} name={user?.name ?? 'Usuario'} className="size-7 text-[11px]" />
          {sync.on && <span className={`absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-canvas ${dot}`} />}
        </span>
        <span className="hidden xl:flex flex-col items-start leading-tight">
          <span className="text-[12.5px] font-medium text-ink">{user?.name}</span>
          {sync.on && <span className="text-[11px] text-muted">{st.text}</span>}
        </span>
        {sync.on && (sync.phase === 'offline' || sync.phase === 'error' || sync.phase === 'expired') ? <CloudOff className="hidden sm:block xl:hidden size-3.5 text-warning" /> : <Settings className="hidden sm:block size-3.5 text-faint" />}
      </button>
    </div>
  )
}

export function Topbar() {
  const { pathname } = useLocation()
  const { setMobileNav, setSearchOpen } = useUI()
  const nav = findNav(pathname)
  const section = findSection(pathname)
  const showPeriod = nav?.period
  return (
    <header className="sticky top-0 z-30 h-[60px] bg-canvas/80 backdrop-blur-md border-b border-line/70">
      <div className="h-full flex items-center gap-2 sm:gap-3 px-3 sm:px-6">
        <button onClick={() => setMobileNav(true)} className="lg:hidden h-9 w-9 grid place-items-center rounded-lg hover:bg-ink/[0.04] cursor-pointer" aria-label="Abrir menú">
          <Menu className="size-5" />
        </button>
        <div className="min-w-0 flex-1 md:flex-none">
          <div className="flex items-center gap-1.5 text-[13.5px] truncate">
            {section && section !== 'General' && <span className="hidden sm:inline text-muted">{section}<span className="mx-1.5 text-faint">/</span></span>}
            <span className="font-semibold text-ink truncate">{nav?.label ?? 'AgroManager'}</span>
          </div>
          <div className="hidden md:block text-[11.5px] text-muted first-letter:uppercase leading-tight mt-0.5">{longToday()}</div>
        </div>
        <div className="hidden md:flex flex-1 justify-center px-4">
          <button onClick={() => setSearchOpen(true)} className="w-full max-w-md h-9 flex items-center gap-2 rounded-lg border border-line bg-surface px-3 text-[13px] text-faint hover:border-line-strong shadow-xs cursor-pointer">
            <Search className="size-4" />
            <span className="flex-1 text-left">Buscar clientes, ventas, compras, movimientos…</span>
            <kbd className="text-[11px] font-sans text-muted border border-line rounded px-1.5 py-0.5 bg-subtle">Ctrl K</kbd>
          </button>
        </div>
        <div className="flex items-center gap-1 sm:gap-2">
          <button onClick={() => setSearchOpen(true)} className="md:hidden h-9 w-9 grid place-items-center rounded-lg hover:bg-ink/[0.04] cursor-pointer" aria-label="Buscar">
            <Search className="size-[18px]" />
          </button>
          {showPeriod && <PeriodPicker />}
          <div className="hidden sm:block h-6 w-px bg-line mx-1" />
          <Profile />
        </div>
      </div>
    </header>
  )
}

