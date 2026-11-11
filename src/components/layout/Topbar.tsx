import { useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Bell, CalendarDays, ChevronDown, LogOut, Menu, Search, Settings, User, AlertCircle, AlertTriangle, Info, Check, Moon, Sun, Monitor, Keyboard, Compass, Sparkles } from 'lucide-react'
import { useTheme } from '@/lib/theme'
import { MediaAvatar } from '@/components/media'
import { findNav, findSection } from './nav'
import { useUI } from './ui-state'
import { useStore } from '@/data/store'
import { PERIODS, computeAlerts } from '@/data/selectors'
import { MenuItem, Popover, useToast } from '@/components/ui'
import { longToday, money } from '@/lib/format'
import { cn } from '@/lib/utils'

function PeriodPicker() {
  const { period, setPeriod } = useUI()
  const [open, setOpen] = useState(false)
  const current = PERIODS.find((p) => p.key === period)!
  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      anchor={
        <button data-tour="period" onClick={() => setOpen(!open)} className="h-9 inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-3 text-[13px] text-ink-2 hover:border-line-strong shadow-xs cursor-pointer">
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

function Notifications() {
  const { db, today } = useStore()
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('agromanager:seen-alerts') ?? '[]') } catch { return [] }
  })
  const navigate = useNavigate()
  const alerts = useMemo(() => computeAlerts(db, today), [db, today])
  const unread = alerts.filter((a) => !seen.includes(a.id) && a.severity !== 'info').length
  const markAll = () => {
    const ids = alerts.map((a) => a.id)
    setSeen(ids)
    try { localStorage.setItem('agromanager:seen-alerts', JSON.stringify(ids)) } catch { /* noop */ }
  }
  const icon = (s: string) => (s === 'critical' ? <AlertCircle className="size-4 text-negative" /> : s === 'warning' ? <AlertTriangle className="size-4 text-warning" /> : <Info className="size-4 text-info" />)
  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      className="w-[min(380px,calc(100vw-16px))] p-0"
      anchor={
        <button onClick={() => setOpen(!open)} aria-label="Notificaciones" className="relative h-9 w-9 grid place-items-center rounded-lg text-ink-2 hover:bg-ink/[0.04] cursor-pointer">
          <Bell className="size-[18px]" strokeWidth={1.8} />
          {unread > 0 && <span className="absolute top-1.5 right-1.5 min-w-4 h-4 px-1 rounded-full bg-negative text-white text-[10px] font-semibold grid place-items-center ring-2 ring-surface tabular">{unread}</span>}
        </button>
      }
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-line">
        <div className="text-[13.5px] font-semibold text-ink">Notificaciones</div>
        <button onClick={markAll} className="text-[12px] text-brand-700 hover:underline cursor-pointer">Marcar como leídas</button>
      </div>
      <div className="max-h-[420px] overflow-y-auto scrollbar-thin py-1">
        {alerts.map((a) => (
          <button
            key={a.id}
            onClick={() => { setOpen(false); navigate(a.to) }}
            className={cn('w-full flex items-start gap-3 px-4 py-2.5 text-left hover:bg-subtle cursor-pointer', !seen.includes(a.id) && a.severity !== 'info' && 'bg-brand-50/30')}
          >
            <span className="mt-0.5">{icon(a.severity)}</span>
            <span className="flex-1 min-w-0">
              <span className="block text-[13px] text-ink font-medium truncate">{a.title}</span>
              <span className="block text-[12px] text-muted">{a.detail}</span>
            </span>
            {a.amount !== undefined && <span className="text-[12.5px] font-medium tabular text-ink-2">{money(a.amount)}</span>}
          </button>
        ))}
        {!alerts.length && <div className="px-4 py-8 text-center text-[13px] text-muted">Todo al día. No hay alertas.</div>}
      </div>
    </Popover>
  )
}

function ThemeToggle() {
  const { pref, setPref } = useTheme()
  const next = pref === 'light' ? 'dark' : pref === 'dark' ? 'system' : 'light'
  const label = pref === 'light' ? 'Tema claro' : pref === 'dark' ? 'Tema oscuro' : 'Tema del sistema'
  return (
    <button data-tour="theme" onClick={() => setPref(next)} title={`${label} · cambiar`} aria-label={label} className="h-9 w-9 grid place-items-center rounded-lg text-ink-2 hover:bg-ink/[0.04] cursor-pointer">
      {pref === 'light' ? <Sun className="size-[18px]" strokeWidth={1.8} /> : pref === 'dark' ? <Moon className="size-[18px]" strokeWidth={1.8} /> : <Monitor className="size-[18px]" strokeWidth={1.8} />}
    </button>
  )
}

function Profile() {
  const { db } = useStore()
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const toast = useToast()
  const user = db.users[0]
  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      className="w-60"
      anchor={
        <button onClick={() => setOpen(!open)} className="flex items-center gap-2 rounded-lg pl-1 pr-1.5 sm:pr-2 h-9 hover:bg-ink/[0.04] cursor-pointer" aria-label="Perfil">
          <MediaAvatar kind="user" refId={user?.id ?? ''} name={user?.name ?? 'Usuario'} className="size-7 text-[11px]" />
          <span className="hidden xl:block text-left">
            <span className="block text-[12.5px] font-medium text-ink leading-tight">{user?.name}</span>
            <span className="block text-[11px] text-muted leading-tight">{user?.role}</span>
          </span>
          <ChevronDown className="hidden sm:block size-3.5 text-faint" />
        </button>
      }
    >
      <div className="px-2.5 py-2 border-b border-line mb-1">
        <div className="text-[13px] font-medium text-ink">{user?.name}</div>
        <div className="text-[12px] text-muted truncate">{user?.email}</div>
      </div>
      <MenuItem icon={<User />} onClick={() => { setOpen(false); navigate('/config/usuarios') }}>Mi perfil y usuarios</MenuItem>
      <MenuItem icon={<Settings />} onClick={() => { setOpen(false); navigate('/config/general') }}>Configuración</MenuItem>
      <MenuItem icon={<Keyboard />} onClick={() => { setOpen(false); window.dispatchEvent(new Event('agromanager:shortcuts')) }}>Atajos de teclado</MenuItem>
      <MenuItem icon={<Compass />} onClick={() => { setOpen(false); window.dispatchEvent(new Event('agromanager:tour')) }}>Ver recorrido guiado</MenuItem>
      <div className="h-px bg-line my-1" />
      <MenuItem icon={<LogOut />} onClick={() => { setOpen(false); toast({ tone: 'info', title: 'Cierre de sesión no disponible', description: 'En la preview no hay autenticación; se habilitará en la versión de producción.' }) }}>Cerrar sesión</MenuItem>
    </Popover>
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
          <button data-tour="search" onClick={() => setSearchOpen(true)} className="w-full max-w-md h-9 flex items-center gap-2 rounded-lg border border-line bg-surface px-3 text-[13px] text-faint hover:border-line-strong shadow-xs cursor-pointer">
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
          <AssistantButton />
          <ThemeToggle />
          <Notifications />
          <div className="hidden sm:block h-6 w-px bg-line mx-1" />
          <Profile />
        </div>
      </div>
    </header>
  )
}

function AssistantButton() {
  const { open } = useUI()
  return (
    <button onClick={() => open({ kind: 'assistant' })} title="Asistente con IA" aria-label="Asistente con IA" className="h-9 w-9 grid place-items-center rounded-lg text-brand-700 hover:bg-brand-50 cursor-pointer">
      <Sparkles className="size-[18px]" strokeWidth={1.8} />
    </button>
  )
}
