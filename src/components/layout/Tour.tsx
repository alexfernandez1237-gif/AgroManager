import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { Compass, X } from 'lucide-react'
import { Button } from '@/components/ui'

const DONE = 'agromanager:tour-done'

/** Pasos del recorrido. `target` apunta a un elemento con data-tour="…". Editables para cada empresa. */
export const TOUR_STEPS: { target: string; title: string; text: string }[] = [
  { target: 'welcome', title: 'Bienvenido a AgroManager', text: 'Te mostramos en 6 pasos dónde está cada cosa. Podés salir cuando quieras y volver a verlo desde tu perfil.' },
  { target: 'new', title: 'Registrar algo nuevo', text: 'Desde acá cargás ventas, compras, ingresos, gastos, transferencias, cobros y pagos, estés en la pantalla que estés.' },
  { target: 'search', title: 'Buscar', text: 'Encontrá clientes, proveedores, ventas o movimientos escribiendo cualquier dato. Atajo: Ctrl + K.' },
  { target: 'period', title: 'Período', text: 'Elegí qué período querés analizar: este mes, los últimos 30 días, el año… Los indicadores se recalculan solos.' },
  { target: 'attention', title: 'Lo que requiere atención', text: 'Cobros vencidos, pagos por hacer y stock bajo, con botones para resolverlos en un clic.' },
  { target: 'nav', title: 'Módulos', text: 'Finanzas, ventas, stock, producción y análisis. Los números al costado avisan pendientes.' },
  { target: 'theme', title: 'Listo', text: 'Podés cambiar entre modo oscuro y claro desde acá. En el celular, el botón + de abajo registra cualquier operación.' },
]

export function Tour() {
  const [step, setStep] = useState<number | null>(null)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const { pathname } = useLocation()
  const navigate = useNavigate()

  const start = useCallback(() => { if (pathname !== '/') navigate('/'); setTimeout(() => setStep(0), 250) }, [pathname, navigate])
  useEffect(() => {
    const on = () => start()
    window.addEventListener('agromanager:tour', on)
    return () => window.removeEventListener('agromanager:tour', on)
  }, [start])
  // Primera visita en escritorio
  useEffect(() => {
    let done = true
    try { done = !!localStorage.getItem(DONE) } catch { /* noop */ }
    if (!done && pathname === '/' && window.innerWidth >= 1024) { const t = setTimeout(() => setStep(0), 900); return () => clearTimeout(t) }
  }, [pathname])

  const s = step !== null ? TOUR_STEPS[step] : null
  useLayoutEffect(() => {
    if (!s) return
    const measure = () => {
      const el = [...document.querySelectorAll<HTMLElement>(`[data-tour="${s.target}"]`)].find((e) => e.offsetParent !== null)
      if (el) { el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); setRect(el.getBoundingClientRect()) } else setRect(null)
    }
    measure()
    const t = setTimeout(measure, 350)
    window.addEventListener('resize', measure)
    return () => { clearTimeout(t); window.removeEventListener('resize', measure) }
  }, [s])

  const finish = () => { setStep(null); try { localStorage.setItem(DONE, '1') } catch { /* noop */ } }
  if (!s || step === null) return null
  const pad = 6
  const vw = window.innerWidth
  const vh = window.innerHeight
  const cardW = Math.min(340, vw - 24)
  let top = vh / 2 - 90
  let left = vw / 2 - cardW / 2
  if (rect) {
    const below = rect.bottom + 12 + 190 < vh
    top = below ? rect.bottom + 12 : Math.max(12, rect.top - 12 - 190)
    left = Math.min(vw - cardW - 12, Math.max(12, rect.left + rect.width / 2 - cardW / 2))
    if (rect.width < 300 && rect.left < 300 && rect.height > 300) { top = Math.min(vh - 220, rect.top + 40); left = rect.right + 14 }
  }
  return createPortal(
    <div data-layer className="fixed inset-0 z-[80]" onKeyDown={(e) => e.key === 'Escape' && finish()}>
      {rect ? (
        <div className="absolute rounded-xl transition-all duration-300 pointer-events-none" style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2, boxShadow: '0 0 0 9999px rgb(10 14 11 / 0.55)', outline: '2px solid var(--color-brand-400)' }} />
      ) : <div className="absolute inset-0 bg-[#0a0e0b]/55" />}
      <div role="dialog" aria-label={s.title} className="absolute bg-surface rounded-2xl shadow-modal border border-line p-4 animate-pop-in" style={{ top, left, width: cardW }}>
        <div className="flex items-start gap-3">
          <span className="size-8 rounded-lg bg-brand-50 text-brand-700 grid place-items-center shrink-0"><Compass className="size-4" /></span>
          <div className="flex-1">
            <div className="text-[14.5px] font-semibold text-ink">{s.title}</div>
            <p className="text-[13px] text-ink-2 mt-1 leading-relaxed">{s.text}</p>
          </div>
          <button onClick={finish} aria-label="Cerrar recorrido" className="text-faint hover:text-ink cursor-pointer"><X className="size-4" /></button>
        </div>
        <div className="flex items-center justify-between mt-4">
          <div className="flex gap-1">{TOUR_STEPS.map((_, i) => <span key={i} className={`h-1.5 rounded-full transition-all ${i === step ? 'w-4 bg-brand-600' : 'w-1.5 bg-line-strong'}`} />)}</div>
          <div className="flex gap-2">
            {step > 0 && <Button size="sm" onClick={() => setStep(step - 1)}>Atrás</Button>}
            {step < TOUR_STEPS.length - 1 ? <Button size="sm" variant="primary" onClick={() => setStep(step + 1)} autoFocus>Siguiente</Button> : <Button size="sm" variant="primary" onClick={finish} autoFocus>Empezar</Button>}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
