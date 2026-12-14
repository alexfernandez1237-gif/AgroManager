import { useState } from 'react'
import { NavLink } from 'react-router-dom'
import { ArrowLeftRight, FileText, LayoutDashboard, Menu, Plus, Receipt } from 'lucide-react'
import { useUI } from './ui-state'
import { useNewItems } from './NewMenu'
import { IconBox } from '@/components/ui'
import { cn } from '@/lib/utils'

const TABS = [
  { to: '/', label: 'Inicio', icon: LayoutDashboard },
  { to: '/finanzas', label: 'Finanzas', icon: ArrowLeftRight },
  null,
  { to: '/ventas', label: 'Ventas', icon: Receipt },
] as const
/** Para quien sólo consulta, en lugar del botón de registrar va Reportes. */
const REPORTS = { to: '/reportes', label: 'Reportes', icon: FileText } as const

/** Barra de pestañas inferior para celulares, con botón central para registrar. */
export function BottomNav() {
  const { open, setMobileNav } = useUI()
  const [sheet, setSheet] = useState(false)
  const items = useNewItems()
  const tab = 'flex-1 flex flex-col items-center justify-center gap-0.5 h-full text-[10.5px] font-medium cursor-pointer rounded-full'
  return (
    <>
      <nav aria-label="Navegación principal" className="lg:hidden fixed bottom-0 inset-x-0 z-40 px-3 pb-[calc(10px+env(safe-area-inset-bottom))] print:hidden pointer-events-none">
        <div className="pointer-events-auto flex items-stretch h-[62px] max-w-md mx-auto px-1.5 rounded-full bg-surface/92 backdrop-blur-xl border border-line shadow-pop">
          {TABS.map((t0) => (t0 === null && !items.length ? REPORTS : t0)).map((t) => t === null ? (
            <div key="new" className="flex-1 grid place-items-center">
              <button type="button" onClick={() => setSheet(true)} aria-label="Nuevo registro"
                className="size-12 rounded-full bg-brand-600 text-on-brand grid place-items-center shadow-[0_8px_20px_-6px_rgb(109_74_244/0.7)] active:scale-95 transition-transform cursor-pointer">
                <Plus className="size-6" strokeWidth={2.4} />
              </button>
            </div>
          ) : (
            <NavLink key={t.to} to={t.to} end={t.to === '/'} viewTransition className={({ isActive }) => cn(tab, isActive ? 'text-ink' : 'text-muted')}>
              {({ isActive }) => <><t.icon className="size-[21px]" strokeWidth={isActive ? 2.2 : 1.8} />{t.label}</>}
            </NavLink>
          ))}
          <button type="button" onClick={() => setMobileNav(true)} className={cn(tab, 'text-muted')}><Menu className="size-[21px]" strokeWidth={1.8} />Más</button>
        </div>
      </nav>
      {sheet && (
        <div className="lg:hidden fixed inset-0 z-50">
          <div className="absolute inset-0 bg-[#161a2e]/35 backdrop-blur-[3px] animate-fade-in" onClick={() => setSheet(false)} />
          <div role="dialog" aria-label="Registrar" className="absolute bottom-0 inset-x-0 bg-surface rounded-t-[28px] shadow-modal p-3 pb-[calc(12px+env(safe-area-inset-bottom))] animate-slide-up">
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-ink/15" />
            <div className="px-2 pb-2 text-[13px] font-medium text-muted">¿Qué querés registrar?</div>
            <div className="grid grid-cols-2 gap-1">
              {items.map((it) => (
                <button key={it.key} type="button" onClick={() => { setSheet(false); open(it.o) }} className="flex items-center gap-2.5 rounded-2xl px-2 py-2.5 text-left active:bg-ink/[0.05] cursor-pointer">
                  <IconBox tone={it.tone} size="sm">{it.icon}</IconBox>
                  <span className="min-w-0"><span className="block text-[13.5px] font-medium text-ink leading-tight">{it.label}</span><span className="block text-[11.5px] text-muted truncate">{it.hint}</span></span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
