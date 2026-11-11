import { useState } from 'react'
import { NavLink } from 'react-router-dom'
import { ChevronDown, ChevronsLeft, ChevronsRight, FlaskConical, Search, X } from 'lucide-react'
import { NAV } from './nav'
import { useUI } from './ui-state'
import { BrandMark } from './Logo'
import { NewMenu } from './NewMenu'
import { useNavBadges, type NavBadge } from './useNavBadges'
import { useStore } from '@/data/store'
import { cn } from '@/lib/utils'

function useCollapsedSections() {
  const [state, setState] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('agromanager:nav-collapsed') ?? '["Configuración"]') } catch { return ['Configuración'] }
  })
  const toggle = (s: string) => {
    const next = state.includes(s) ? state.filter((x) => x !== s) : [...state, s]
    setState(next)
    try { localStorage.setItem('agromanager:nav-collapsed', JSON.stringify(next)) } catch { /* noop */ }
  }
  return [state, toggle] as const
}

function Badge({ b, collapsed }: { b: NavBadge; collapsed: boolean }) {
  const tone = b.tone === 'negative' ? 'bg-negative text-white' : b.tone === 'warning' ? 'bg-warning-soft text-warning' : 'bg-ink/[0.06] text-ink-2'
  if (collapsed) return <span className={cn('absolute top-1 right-1 size-2 rounded-full ring-2 ring-surface', b.tone === 'negative' ? 'bg-negative' : b.tone === 'warning' ? 'bg-warning' : 'bg-faint')} />
  return <span title={b.title} className={cn('ml-auto min-w-[18px] h-[18px] px-1 rounded-full text-[10.5px] font-semibold grid place-items-center tabular', tone)}>{b.count}</span>
}

function NavContent({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const badges = useNavBadges()
  const [closed, toggle] = useCollapsedSections()
  return (
    <nav data-tour="nav" className="flex-1 overflow-y-auto scrollbar-thin px-2.5 pb-4">
      {NAV.map((sec, si) => {
        const isClosed = !collapsed && closed.includes(sec.section) && si > 0
        return (
          <div key={sec.section} className={cn(si > 0 && 'mt-4')}>
            {collapsed ? (
              si > 0 && <div className="h-px bg-line mx-2 mb-2" />
            ) : si > 0 ? (
              <button onClick={() => toggle(sec.section)} className="group w-full flex items-center px-2.5 mb-1 text-[11px] font-semibold uppercase tracking-[0.07em] text-faint hover:text-muted cursor-pointer">
                {sec.section}
                <ChevronDown className={cn('ml-auto size-3.5 transition-transform opacity-0 group-hover:opacity-100', isClosed && '-rotate-90 opacity-100')} />
              </button>
            ) : null}
            <div className={cn('grid transition-[grid-template-rows] duration-200', isClosed ? 'grid-rows-[0fr]' : 'grid-rows-[1fr]')}>
              <ul className="flex flex-col gap-px overflow-hidden">
                {sec.items.map((it) => (
                  <li key={it.to}>
                    <NavLink
                      to={it.to}
                      viewTransition
                      end={it.to === '/'}
                      onClick={onNavigate}
                      title={collapsed ? it.label : undefined}
                      className={({ isActive }) =>
                        cn(
                          'group flex items-center gap-2.5 rounded-lg text-[13.5px] transition-colors relative',
                          collapsed ? 'justify-center h-9 w-9 mx-auto' : 'h-[34px] px-2.5',
                          isActive ? 'bg-surface text-ink font-medium shadow-[0_1px_2px_rgb(20_30_22/0.08),0_0_0_1px_rgb(20_30_22/0.06)]' : 'text-ink-2 hover:bg-ink/[0.04] hover:text-ink',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <it.icon className={cn('size-[17px] shrink-0 transition-colors', isActive ? 'text-brand-600' : 'text-muted group-hover:text-ink-2')} strokeWidth={1.8} />
                          {!collapsed && <span className="truncate">{it.label}</span>}
                          {badges[it.to] && <Badge b={badges[it.to]!} collapsed={collapsed} />}
                        </>
                      )}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )
      })}
    </nav>
  )
}

function DemoNote({ collapsed }: { collapsed: boolean }) {
  if (collapsed) return (
    <div className="mx-auto mb-2 size-9 grid place-items-center rounded-lg bg-warning-soft text-warning" title="Modo demostración: datos ficticios guardados en este navegador">
      <FlaskConical className="size-4" />
    </div>
  )
  return (
    <div className="mx-3 mb-3 flex items-start gap-2 rounded-xl bg-warning-soft/70 px-3 py-2.5">
      <FlaskConical className="size-4 text-warning shrink-0 mt-px" />
      <div className="text-[11.5px] leading-snug">
        <div className="font-semibold text-warning">Modo demostración</div>
        <div className="text-ink-2/70">Datos ficticios guardados en este navegador.</div>
      </div>
    </div>
  )
}

export function Sidebar() {
  const { collapsed, setCollapsed, mobileNav, setMobileNav, setSearchOpen } = useUI()
  const { db } = useStore()
  const header = (mobile: boolean) => (
    <div className={cn('flex items-center h-[60px] shrink-0', collapsed && !mobile ? 'justify-center' : 'px-4 gap-2.5')}>
      <BrandMark className="size-8 shrink-0" />
      {(!collapsed || mobile) && (
        <div className="min-w-0 flex-1">
          <div className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink leading-none">AgroManager</div>
          <div className="text-[11.5px] text-muted truncate mt-1">{db.settings.companyName}</div>
        </div>
      )}
      {mobile && <button onClick={() => setMobileNav(false)} aria-label="Cerrar menú" className="p-1.5 rounded-md text-muted hover:bg-ink/[0.04] cursor-pointer"><X className="size-5" /></button>}
    </div>
  )
  const actions = (c: boolean) => (
    <div className={cn('flex flex-col gap-1.5 mb-3', c ? 'px-2' : 'px-3')}>
      <NewMenu collapsed={c} />
      {!c && (
        <button onClick={() => { setMobileNav(false); setSearchOpen(true) }} className="h-8 flex items-center gap-2 rounded-lg px-2.5 text-[13px] text-muted hover:bg-ink/[0.04] hover:text-ink cursor-pointer">
          <Search className="size-4" /> Buscar
          <kbd className="ml-auto text-[10.5px] font-sans border border-line rounded px-1 bg-surface">Ctrl K</kbd>
        </button>
      )}
    </div>
  )
  return (
    <>
      <aside className={cn('hidden lg:flex flex-col shrink-0 bg-sidebar border-r border-line h-dvh sticky top-0 transition-[width] duration-200', collapsed ? 'w-[64px]' : 'w-[252px]')}>
        {header(false)}
        {actions(collapsed)}
        <NavContent collapsed={collapsed} />
        <DemoNote collapsed={collapsed} />
        <button
          onClick={() => setCollapsed(!collapsed)}
          className={cn('flex items-center gap-2 h-9 border-t border-line text-[12px] text-muted hover:text-ink hover:bg-ink/[0.03] cursor-pointer', collapsed ? 'justify-center' : 'px-4')}
          aria-label={collapsed ? 'Expandir menú' : 'Contraer menú'}
        >
          {collapsed ? <ChevronsRight className="size-4" /> : <><ChevronsLeft className="size-4" /> Contraer</>}
        </button>
      </aside>

      {mobileNav && (
        <div className="lg:hidden fixed inset-0 z-50">
          <div className="absolute inset-0 bg-[#0f1411]/40 animate-fade-in" onClick={() => setMobileNav(false)} />
          <aside className="absolute left-0 top-0 h-full w-[284px] max-w-[85vw] bg-sidebar shadow-modal flex flex-col animate-slide-left">
            {header(true)}
            {actions(false)}
            <NavContent collapsed={false} onNavigate={() => setMobileNav(false)} />
            <DemoNote collapsed={false} />
          </aside>
        </div>
      )}
    </>
  )
}
