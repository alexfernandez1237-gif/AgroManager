import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Keyboard } from 'lucide-react'
import { useUI, type Overlay } from './ui-state'
import { Modal } from '@/components/ui'

/** Atajos de teclado globales. Se desactivan mientras se escribe en un campo o hay una ventana abierta. */
export const SHORTCUTS: { keys: string; label: string; overlay?: Overlay; path?: string }[] = [
  { keys: 'N', label: 'Nueva venta', overlay: { kind: 'sale' } },
  { keys: 'C', label: 'Nueva compra', overlay: { kind: 'purchase' } },
  { keys: 'I', label: 'Nuevo ingreso', overlay: { kind: 'movement', type: 'ingreso' } },
  { keys: 'E', label: 'Nuevo egreso', overlay: { kind: 'movement', type: 'egreso' } },
  { keys: 'T', label: 'Transferencia entre cuentas', overlay: { kind: 'movement', type: 'transferencia' } },
  { keys: 'G D', label: 'Ir al Dashboard', path: '/' },
  { keys: 'G F', label: 'Ir a Finanzas', path: '/finanzas' },
  { keys: 'G V', label: 'Ir a Ventas', path: '/ventas' },
  { keys: 'G S', label: 'Ir a Stock', path: '/stock' },
  { keys: 'G A', label: 'Ir a la Agenda', path: '/agenda' },
  { keys: 'G M', label: 'Ir al Modo campo', path: '/campo' },
]

export function Shortcuts() {
  const { open, overlays, setSearchOpen, searchOpen } = useUI()
  const navigate = useNavigate()
  const [help, setHelp] = useState(false)
  useEffect(() => {
    let pendingG = 0
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (t.closest('input, textarea, select, [contenteditable="true"]')) return
      if (overlays.length || searchOpen || document.querySelector('[data-layer]')) return
      const k = e.key.toLowerCase()
      if (k === '/') { e.preventDefault(); setSearchOpen(true); return }
      if (e.key === '?') { e.preventDefault(); setHelp(true); return }
      if (Date.now() - pendingG < 900) {
        const sc = SHORTCUTS.find((s) => s.keys === `G ${k.toUpperCase()}`)
        pendingG = 0
        if (sc?.path) { e.preventDefault(); navigate(sc.path) }
        return
      }
      if (k === 'g') { pendingG = Date.now(); return }
      const sc = SHORTCUTS.find((s) => s.keys === k.toUpperCase())
      if (sc?.overlay) { e.preventDefault(); open(sc.overlay) }
    }
    window.addEventListener('keydown', onKey)
    const onHelp = () => setHelp(true)
    window.addEventListener('agromanager:shortcuts', onHelp)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('agromanager:shortcuts', onHelp) }
  }, [open, overlays.length, navigate, setSearchOpen, searchOpen])

  const Key = ({ k }: { k: string }) => <kbd className="min-w-6 h-6 px-1.5 inline-grid place-items-center rounded-md border border-line bg-subtle text-[11.5px] font-sans font-medium text-ink-2 shadow-xs">{k}</kbd>
  return (
    <Modal open={help} onClose={() => setHelp(false)} size="sm" icon={<Keyboard className="size-4.5" />} title="Atajos de teclado" description="Funcionan en cualquier pantalla, cuando no estás escribiendo.">
      <ul className="flex flex-col gap-2">
        {[{ keys: 'Ctrl K', label: 'Buscar' }, { keys: '/', label: 'Buscar' }, ...SHORTCUTS, { keys: '?', label: 'Ver esta ayuda' }].map((s, i) => (
          <li key={i} className="flex items-center justify-between text-[13px]">
            <span className="text-ink-2">{s.label}</span>
            <span className="flex gap-1">{s.keys.split(' ').map((k, j) => <Key key={j} k={k} />)}</span>
          </li>
        ))}
      </ul>
    </Modal>
  )
}
