import { useState } from 'react'
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, RotateCcw } from 'lucide-react'
import { Button, Modal } from '@/components/ui'
import { cn } from '@/lib/utils'

export type WidgetId = 'hero' | 'kpis' | 'quick' | 'commercial' | 'weather' | 'stock' | 'campaign' | 'expenses'
export interface WidgetPref { id: WidgetId; on: boolean }

export const WIDGETS: Record<WidgetId, { label: string; hint: string }> = {
  hero: { label: 'Dinero disponible y alertas', hint: 'Saldo de caja y bancos, y lo que requiere atención' },
  kpis: { label: 'Indicadores', hint: 'Ingresos, egresos, resultado, por cobrar y por pagar' },
  quick: { label: 'Accesos rápidos', hint: 'Botones para registrar operaciones frecuentes' },
  commercial: { label: 'Actividad comercial', hint: 'Kilos comprados y vendidos, y últimas operaciones' },
  weather: { label: 'Clima', hint: 'Pronóstico para la ubicación del campo' },
  stock: { label: 'Stock disponible', hint: 'Kilos por producto contra el mínimo' },
  campaign: { label: 'Campaña en curso', hint: 'Avance, superficie y costos' },
  expenses: { label: '¿En qué se fue el dinero?', hint: 'Egresos del período por categoría' },
}
/** Widgets chicos: se acomodan de a dos por fila. */
export const SMALL: WidgetId[] = ['weather', 'stock', 'campaign', 'expenses']
const DEFAULT: WidgetPref[] = (Object.keys(WIDGETS) as WidgetId[]).map((id) => ({ id, on: true }))
const KEY = 'agromanager:dashboard-layout'

/** Preferencia de este navegador: qué bloques se ven y en qué orden. */
export function useDashboardLayout() {
  const [layout, setState] = useState<WidgetPref[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as WidgetPref[] | null
      if (!Array.isArray(saved)) return DEFAULT
      const known = saved.filter((w) => w.id in WIDGETS)
      // Agrega al final los widgets nuevos que no estaban en la preferencia guardada.
      return [...known, ...DEFAULT.filter((d) => !known.some((k) => k.id === d.id))]
    } catch { return DEFAULT }
  })
  const setLayout = (next: WidgetPref[]) => {
    setState(next)
    try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* sin almacenamiento: vale sólo para esta sesión */ }
  }
  return [layout, setLayout] as const
}

export function CustomizeDashboard({ layout, onChange, onClose }: { layout: WidgetPref[]; onChange: (l: WidgetPref[]) => void; onClose: () => void }) {
  const [drag, setDrag] = useState<number | null>(null)
  const move = (from: number, to: number) => {
    if (to < 0 || to >= layout.length || from === to) return
    const next = [...layout]
    const [x] = next.splice(from, 1)
    next.splice(to, 0, x)
    onChange(next)
  }
  return (
    <Modal open onClose={onClose} title="Personalizar el inicio" description="Elegí qué bloques ver y en qué orden. Se guarda en este navegador."
      footer={<><Button variant="ghost" icon={<RotateCcw className="size-3.5" />} onClick={() => onChange(DEFAULT)}>Restablecer</Button><Button variant="primary" onClick={onClose}>Listo</Button></>}>
      <ul className="flex flex-col gap-1.5">
        {layout.map((w, i) => (
          <li key={w.id} draggable onDragStart={() => setDrag(i)} onDragEnd={() => setDrag(null)}
            onDragOver={(e) => { e.preventDefault(); if (drag !== null && drag !== i) { move(drag, i); setDrag(i) } }}
            className={cn('flex items-center gap-2.5 rounded-xl border px-2.5 py-2 bg-surface transition-colors', drag === i ? 'border-brand-400 bg-brand-50/50' : 'border-line', !w.on && 'opacity-60')}>
            <GripVertical className="size-4 text-faint cursor-grab shrink-0 hidden sm:block" />
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] font-medium text-ink truncate">{WIDGETS[w.id].label}</div>
              <div className="text-[12px] text-muted truncate">{WIDGETS[w.id].hint}</div>
            </div>
            <Button variant="ghost" size="icon-sm" aria-label="Subir" disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp className="size-3.5" /></Button>
            <Button variant="ghost" size="icon-sm" aria-label="Bajar" disabled={i === layout.length - 1} onClick={() => move(i, i + 1)}><ArrowDown className="size-3.5" /></Button>
            <Button variant="ghost" size="icon-sm" aria-label={w.on ? `Ocultar ${WIDGETS[w.id].label}` : `Mostrar ${WIDGETS[w.id].label}`} onClick={() => onChange(layout.map((x) => (x.id === w.id ? { ...x, on: !x.on } : x)))}>
              {w.on ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
            </Button>
          </li>
        ))}
      </ul>
    </Modal>
  )
}
