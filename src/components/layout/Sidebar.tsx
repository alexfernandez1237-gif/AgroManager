import { NavLink } from 'react-router-dom'
import { ChevronsLeft, ChevronsRight, FlaskConical, X } from 'lucide-react'
import { NAV } from './nav'
import { useUI } from './ui-state'
import { LogoMark } from './Logo'
import { useStore } from '@/data/store'
import { cn } from '@/lib/utils'

function NavContent({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const { db } = useStore()
  return (
    <nav className="flex-1 overflow-y-auto scrollbar-thin px-2.5 pb-4">
      {NAV.map((sec) => (
        <div key={sec.section} className="mt-4 first:mt-1">
          {collapsed ? (
            <div className="h-px bg-line mx-2 mb-2" />
          ) : (
            <div className="px-2.5 mb-1 text-[11px] font-semibold uppercase tracking-[0.07em] text-faint">{sec.section}</div>
          )}
          <ul className="flex flex-col gap-px">
            {sec.items.map((it) => (
              <li key={it.to}>
                <NavLink
                  to={it.to}
                  end={it.to === '/'}
                  onClick={onNavigate}
                  title={collapsed ? it.label : undefined}
                  className={({ isActive }) =>
                    cn(
                      'group flex items-center gap-2.5 rounded-lg text-[13.5px] transition-colors relative',
                      collapsed ? 'justify-center h-9 w-9 mx-auto' : 'h-8.5 px-2.5',
                      isActive ? 'bg-brand-50 text-brand-800 font-medium' : 'text-ink-2 hover:bg-black/[0.04] hover:text-ink',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <it.icon className={cn('size-[17px] shrink-0', isActive ? 'text-brand-600' : 'text-muted group-hover:text-ink-2')} strokeWidth={1.8} />
                      {!collapsed && <span className="truncate">{it.label}</span>}
                      {!collapsed && it.to === '/clientes' && <span className="ml-auto text-[11px] text-faint tabular">{db.clients.length}</span>}
                      {!collapsed && it.to === '/proveedores' && <span className="ml-auto text-[11px] text-faint tabular">{db.suppliers.length}</span>}
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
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
    <div className="mx-3 mb-3 rounded-lg border border-warning/20 bg-warning-soft/60 px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-[12px] font-semibold text-warning"><FlaskConical className="size-3.5" /> Modo demostración</div>
      <p className="text-[11.5px] text-ink-2/80 mt-1 leading-snug">Datos ficticios guardados en este navegador.</p>
    </div>
  )
}

export function Sidebar() {
  const { collapsed, setCollapsed, mobileNav, setMobileNav } = useUI()
  const { db } = useStore()
  return (
    <>
      {/* Escritorio */}
      <aside className={cn('hidden lg:flex flex-col shrink-0 bg-surface border-r border-line h-dvh sticky top-0 transition-[width] duration-200', collapsed ? 'w-[64px]' : 'w-[248px]')}>
        <div className={cn('flex items-center h-14 shrink-0', collapsed ? 'justify-center' : 'px-4 gap-2.5')}>
          <LogoMark className="size-7.5 shrink-0" />
          {!collapsed && (
            <div className="min-w-0">
              <div className="text-[14.5px] font-semibold tracking-[-0.01em] text-ink leading-none">AgroManager</div>
              <div className="text-[11.5px] text-muted truncate mt-1">{db.settings.companyName}</div>
            </div>
          )}
        </div>
        <NavContent collapsed={collapsed} />
        <DemoNote collapsed={collapsed} />
        <button
          onClick={() => setCollapsed(!collapsed)}
          className={cn('flex items-center gap-2 h-10 border-t border-line text-[12.5px] text-muted hover:text-ink hover:bg-subtle cursor-pointer', collapsed ? 'justify-center' : 'px-4')}
          aria-label={collapsed ? 'Expandir menú' : 'Contraer menú'}
        >
          {collapsed ? <ChevronsRight className="size-4" /> : <><ChevronsLeft className="size-4" /> Contraer menú</>}
        </button>
      </aside>

      {/* Móvil / tablet */}
      {mobileNav && (
        <div className="lg:hidden fixed inset-0 z-50">
          <div className="absolute inset-0 bg-[#0f1411]/40 animate-fade-in" onClick={() => setMobileNav(false)} />
          <aside className="absolute left-0 top-0 h-full w-[280px] max-w-[85vw] bg-surface shadow-modal flex flex-col animate-slide-left">
            <div className="flex items-center h-14 px-4 gap-2.5 shrink-0">
              <LogoMark className="size-7.5" />
              <div className="flex-1 min-w-0">
                <div className="text-[14.5px] font-semibold text-ink leading-none">AgroManager</div>
                <div className="text-[11.5px] text-muted truncate mt-1">{db.settings.companyName}</div>
              </div>
              <button onClick={() => setMobileNav(false)} aria-label="Cerrar menú" className="p-1.5 rounded-md text-muted hover:bg-black/[0.04] cursor-pointer"><X className="size-5" /></button>
            </div>
            <NavContent collapsed={false} onNavigate={() => setMobileNav(false)} />
            <DemoNote collapsed={false} />
          </aside>
        </div>
      )}
    </>
  )
}
