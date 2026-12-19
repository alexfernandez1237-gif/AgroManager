import { useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { CalendarDays, Check, ChevronDown, CloudOff, Eye, Monitor, Moon, Search, Sun, LayoutList, Sparkles } from 'lucide-react'
import { MediaAvatar } from '@/components/media'
import { findNav, matchPath, navFor, type NavSection } from './nav'
import { useUI } from './ui-state'
import { BrandMark } from './Logo'
import { NewMenu } from './NewMenu'
import { NotificationBell } from '../notifications/NotificationBell'
import { useNavBadges, type NavBadge } from './useNavBadges'
import { useStore } from '@/data/store'
import { PERIODS } from '@/data/selectors'
import { MenuItem, Popover } from '@/components/ui'
import { getThemePref, setThemePref, type ThemePref } from '@/lib/theme'
import { syncLabel } from '@/lib/sync-status'
import { cn } from '@/lib/utils'

const pill = 'h-9 inline-flex items-center gap-1.5 rounded-full px-2.5 xl:px-3.5 text-[13.5px] font-medium whitespace-nowrap transition-colors cursor-pointer'
const pillIdle = 'text-muted hover:text-ink hover:bg-ink/[0.045]'
const pillActive = 'bg-lime text-bar'

function PeriodPicker() {
  const { period, setPeriod } = useUI()
  const [open, setOpen] = useState(false)
  const current = PERIODS.find((p) => p.key === period)!
  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      anchor={
        <button type="button" onClick={() => setOpen(!open)} aria-label={`Período: ${current.label}`} className={cn(pill, 'shrink-0 border border-line text-ink-2 hover:border-line-strong')}>
          <CalendarDays className="size-4 text-muted" />
          <span className="hidden 2xl:inline">{current.label}</span>
          <span className="2xl:hidden">{current.short}</span>
          <ChevronDown className="size-3.5 text-faint" />
        </button>
      }
    >
      <div className="px-2.5 pt-1.5 pb-1 text-[12px] font-medium text-faint">Período</div>
      {PERIODS.map((p) => (
        <MenuItem key={p.key} onClick={() => { setPeriod(p.key); setOpen(false) }} icon={p.key === period ? <Check className="text-brand-600" /> : <span className="size-4" />}>
          {p.label}
        </MenuItem>
      ))}
    </Popover>
  )
}

function BadgeDot({ b }: { b: NavBadge }) {
  const tone = b.tone === 'negative' ? 'bg-negative text-on-brand' : b.tone === 'warning' ? 'bg-warning-soft text-warning' : 'bg-ink/[0.06] text-ink-2'
  return <span title={b.title} className={cn('ml-auto min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-semibold grid place-items-center tabular', tone)}>{b.count}</span>
}

/** Una sección del menú: enlace directo si tiene un solo ítem; si no, un panel con sus pantallas. */
function SectionPill({ sec, badges }: { sec: NavSection; badges: Record<string, NavBadge | undefined> }) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const active = sec.items.some((i) => matchPath(i, pathname))
  const alert = sec.items.some((i) => badges[i.to]?.tone === 'negative')
  if (sec.items.length === 1) {
    const it = sec.items[0]
    return (
      <NavLink to={it.to} end={it.to === '/'} viewTransition className={({ isActive }) => cn(pill, isActive ? pillActive : pillIdle)}>
        {sec.section}
      </NavLink>
    )
  }
  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      align="left"
      className={cn('p-2', sec.items.length > 3 ? 'w-[min(560px,calc(100vw-24px))]' : 'w-[min(320px,calc(100vw-24px))]')}
      anchor={
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu" className={cn(pill, active ? pillActive : pillIdle, 'relative')}>
          {sec.section}
          <ChevronDown className={cn('size-3.5 transition-transform max-xl:hidden', active ? 'opacity-70' : 'opacity-50', open && 'rotate-180')} />
          {alert && !active && <span className="absolute top-1.5 right-1 xl:right-2 size-1.5 rounded-full bg-negative" />}
        </button>
      }
    >
      <div role="menu" className={cn('grid gap-1', sec.items.length > 3 && 'sm:grid-cols-2')}>
        {sec.items.map((it) => {
          const on = matchPath(it, pathname)
          return (
            <button
              key={it.to}
              role="menuitem"
              type="button"
              onClick={() => { setOpen(false); navigate(it.to, { viewTransition: true }) }}
              className={cn('flex items-center gap-3 rounded-2xl px-2.5 py-2.5 text-left transition-colors cursor-pointer', on ? 'bg-brand-50' : 'hover:bg-ink/[0.04]')}
            >
              <span className={cn('size-9 rounded-full grid place-items-center shrink-0', on ? 'bg-brand-600 text-on-brand' : 'bg-canvas text-ink-2')}>
                <it.icon className="size-[17px]" strokeWidth={1.9} />
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn('block text-[13.5px] font-medium leading-tight', on ? 'text-brand-700' : 'text-ink')}>{it.label}</span>
                {it.hint && <span className="block text-[12px] text-muted truncate mt-0.5">{it.hint}</span>}
              </span>
              {badges[it.to] && <BadgeDot b={badges[it.to]!} />}
            </button>
          )
        })}
      </div>
    </Popover>
  )
}

const THEMES: { key: ThemePref; label: string; icon: React.ReactNode }[] = [
  { key: 'claro', label: 'Claro', icon: <Sun /> },
  { key: 'oscuro', label: 'Oscuro', icon: <Moon /> },
  { key: 'auto', label: 'Como el sistema', icon: <Monitor /> },
]

/** Usuario activo: estado de la sincronización, configuración, tema y vista simple. */
function ProfileMenu() {
  const { user, sync, canWrite, db } = useStore()
  const { setSimple } = useUI()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [theme, setTheme] = useState<ThemePref>(getThemePref)
  const st = syncLabel(sync)
  const dot = { positive: 'bg-positive', warning: 'bg-warning', negative: 'bg-negative', info: 'bg-info animate-pulse', neutral: 'bg-faint' }[st.tone]
  const bad = sync.on && (sync.phase === 'offline' || sync.phase === 'error' || sync.phase === 'expired')
  const config = navFor(db.settings.businessRoles).find((s) => s.section === 'Configuración')?.items ?? []
  const go = (to: string) => { setOpen(false); navigate(to, { viewTransition: true }) }
  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      className="w-72 p-1.5"
      anchor={
        <button type="button" onClick={() => setOpen(!open)} title={`${user?.name ?? 'Usuario'} — ${st.text}`} className="relative grid place-items-center size-9 rounded-full cursor-pointer hover:ring-4 hover:ring-ink/[0.05] transition-shadow">
          <span className="sr-only">{`${user?.name ?? 'Usuario'}: ${st.text}`}</span><span aria-hidden className="contents"><MediaAvatar kind="user" refId={user?.id ?? ''} name={user?.name ?? 'Usuario'} className="size-9 text-[12px] rounded-full" /></span>
          {sync.on && <span className={`absolute -bottom-0.5 -right-0.5 size-3 rounded-full ring-2 ring-surface ${dot}`} />}
        </button>
      }
    >
      <div className="px-2.5 pt-2 pb-2.5">
        <div className="text-[14px] font-semibold text-ink leading-tight">{user?.name ?? 'Usuario'}</div>
        <div className={cn('text-[12.5px] mt-0.5 flex items-center gap-1.5', bad ? 'text-warning' : 'text-muted')}>
          {bad && <CloudOff className="size-3.5" />}
          {user?.role}{sync.on ? ` · ${st.text}` : ''}
        </div>
        {!canWrite && <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-info-soft text-info px-2 py-0.5 text-[12px] font-medium"><Eye className="size-3.5" />Modo consulta</div>}
      </div>
      <div className="h-px bg-line mx-1 my-1" />
      {config.map((it) => <MenuItem key={it.to} icon={<it.icon />} onClick={() => go(it.to)}>{it.label}</MenuItem>)}
      <div className="h-px bg-line mx-1 my-1" />
      <div className="px-2.5 pt-1.5 pb-1 text-[12px] font-medium text-faint">Apariencia</div>
      <div className="grid grid-cols-3 gap-1 px-1 pb-1">
        {THEMES.map((t) => (
          <button key={t.key} type="button" onClick={() => { setTheme(t.key); setThemePref(t.key) }} aria-pressed={theme === t.key}
            className={cn('flex flex-col items-center gap-1 rounded-xl py-2 text-[11.5px] font-medium cursor-pointer [&>svg]:size-4 transition-colors', theme === t.key ? 'bg-ink text-canvas' : 'text-muted hover:bg-ink/[0.045]')}>
            {t.icon}{t.label === 'Como el sistema' ? 'Sistema' : t.label}
          </button>
        ))}
      </div>
      <div className="h-px bg-line mx-1 my-1" />
      <MenuItem icon={<LayoutList />} onClick={() => { setOpen(false); setSimple(true); navigate('/') }}>Vista simple</MenuItem>
    </Popover>
  )
}

function SearchButton({ compact }: { compact?: boolean }) {
  const { setSearchOpen } = useUI()
  return (
    <button type="button" onClick={() => setSearchOpen(true)} aria-label={compact ? 'Buscar' : undefined} title="Buscar (Ctrl K)"
      className={cn(compact ? 'size-9 shrink-0 grid place-items-center rounded-full cursor-pointer transition-colors' : pill, 'border border-line text-muted hover:text-ink hover:border-line-strong')}>
      <Search className="size-[17px] shrink-0" />
      {!compact && <><span className="hidden 2xl:inline">Buscar</span><kbd aria-hidden className="hidden 2xl:inline text-[11px] font-sans text-faint">Ctrl K</kbd></>}
    </button>
  )
}

/** Acceso al asesor con IA: un ícono (con el nombre en pantallas grandes). */
function AdvisorButton({ active }: { active: boolean }) {
  return (
    <NavLink to="/asesor" viewTransition title="Asesor: preguntale a la IA" aria-label="Asesor"
      className={cn(pill, 'px-2.5 2xl:px-3.5', active ? pillActive : 'border border-line text-muted hover:text-ink hover:border-line-strong')}>
      <Sparkles className="size-[17px] shrink-0" />
      <span className="hidden 2xl:inline">Asesor</span>
    </NavLink>
  )
}

/** Barra flotante: en computadora, todo el menú en una isla centrada; en el celular, título de la pantalla y accesos. */
export function Topbar() {
  const { pathname } = useLocation()
  const { db } = useStore()
  const badges = useNavBadges()
  const nav = findNav(pathname)
  const sections = navFor(db.settings.businessRoles).filter((s) => s.section !== 'Configuración' && s.section !== 'Asesor')
  return (
    <header className="sticky top-0 z-30 pt-3 px-3 sm:px-5 print:hidden">
      {/* Computadora */}
      <div className="hidden lg:flex justify-center">
        <nav aria-label="Menú principal" className="on-bar flex items-center gap-1 p-1.5 rounded-full bg-bar border border-bar shadow-pop max-w-full">
          <Link to="/" viewTransition aria-label="Inicio" className="shrink-0 mr-1"><BrandMark className="size-9" /></Link>
          {sections.map((s) => <SectionPill key={s.section} sec={s} badges={badges} />)}
          <span className="w-px h-6 bg-line mx-1.5" />
          <AdvisorButton active={pathname.startsWith('/asesor')} />
          <SearchButton />
          {nav?.period && <PeriodPicker />}
          <NotificationBell />
          <NewMenu variant="pill" />
          <span className="ml-1"><ProfileMenu /></span>
        </nav>
      </div>
      {/* Celular y tableta */}
      <div className="on-bar lg:hidden flex items-center gap-2 h-14 px-2 pl-3 rounded-full bg-bar border border-bar shadow-pop">
        <Link to="/" viewTransition aria-label="Inicio" className={cn('shrink-0', nav?.period && 'max-[380px]:hidden')}><BrandMark className="size-8" /></Link>
        {/* Con el selector de período no entra en un celular chico: el título ya está grande en la pantalla. */}
        <div className={cn('min-w-0 flex-1 text-[15px] font-semibold text-ink truncate', nav?.period && 'max-[430px]:invisible')}>{nav?.label ?? 'AgroManager'}</div>
        {nav?.period && <PeriodPicker />}
        <SearchButton compact />
        <NotificationBell />
        <ProfileMenu />
      </div>
    </header>
  )
}
