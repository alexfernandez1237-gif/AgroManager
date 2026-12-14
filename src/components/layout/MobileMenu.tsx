import { NavLink } from 'react-router-dom'
import { X } from 'lucide-react'
import { navFor } from './nav'
import { useUI } from './ui-state'
import { BrandMark } from './Logo'
import { useNavBadges } from './useNavBadges'
import { useStore } from '@/data/store'
import { cn } from '@/lib/utils'

/** Menú completo en el celular: una hoja que sube desde abajo con todas las secciones. */
export function MobileMenu() {
  const { mobileNav, setMobileNav } = useUI()
  const { db, sync } = useStore()
  const badges = useNavBadges()
  if (!mobileNav) return null
  const close = () => setMobileNav(false)
  return (
    <div className="lg:hidden fixed inset-0 z-50">
      <div className="absolute inset-0 bg-[#161a2e]/35 backdrop-blur-[3px] animate-fade-in" onClick={close} />
      <div role="dialog" aria-modal="true" aria-label="Menú" className="absolute bottom-0 inset-x-0 max-h-[88dvh] flex flex-col bg-canvas rounded-t-[28px] shadow-modal animate-slide-up">
        <div className="flex items-center gap-3 px-5 pt-4 pb-3">
          <BrandMark className="size-9" />
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold text-ink leading-tight">AgroManager</div>
            <div className="text-[12.5px] text-muted truncate">{db.settings.companyName}</div>
          </div>
          <button type="button" onClick={close} aria-label="Cerrar menú" className="size-9 grid place-items-center rounded-full bg-surface border border-line text-muted cursor-pointer"><X className="size-4.5" /></button>
        </div>
        <nav className="overflow-y-auto scrollbar-thin px-3 pb-[calc(16px+env(safe-area-inset-bottom))]">
          {navFor(db.settings.businessRoles).map((sec) => (
            <section key={sec.section} className="mt-3 first:mt-0">
              {sec.items.length > 1 && <h2 className="px-2 pb-1.5 text-[12.5px] font-medium text-muted tracking-normal">{sec.section}</h2>}
              <ul className={cn('grid gap-1.5', sec.items.length > 1 && 'grid-cols-2')}>
                {sec.items.map((it) => (
                  <li key={it.to}>
                    <NavLink to={it.to} end={it.to === '/'} viewTransition onClick={close}
                      className={({ isActive }) => cn('flex items-center gap-2.5 h-12 rounded-2xl px-3 text-[14px] font-medium', isActive ? 'bg-ink text-canvas' : 'bg-surface text-ink border border-line/70')}>
                      <it.icon className="size-[18px] shrink-0 opacity-80" strokeWidth={1.9} />
                      <span className="truncate flex-1">{it.label}</span>
                      {badges[it.to] && <span className={cn('size-2 rounded-full', badges[it.to]!.tone === 'negative' ? 'bg-negative' : badges[it.to]!.tone === 'warning' ? 'bg-warning' : 'bg-faint')} />}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {!sync.on && <p className="mt-4 px-2 text-[12px] text-muted">Modo demostración: los datos son ficticios y se guardan en este navegador.</p>}
        </nav>
      </div>
    </div>
  )
}
