import { useState } from 'react'
import { Camera, CircleDollarSign, Hammer, Receipt, Smartphone, Tractor, Wallet } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { HarvestForm, CrewJobForm } from '@/components/forms/production'
import { MediaCover, UploadButton } from '@/components/media'
import { WeatherCard } from '@/components/Weather'
import { productLabel } from '@/data/selectors'
import { cn } from '@/lib/utils'

/**
 * Modo campo: acciones frecuentes con botones grandes, pensado para el celular
 * (con guantes, al sol). Cada botón abre el mismo formulario que el resto de la app.
 */
export function Campo() {
  const { db, idx } = useStore()
  const { open } = useUI()
  const [form, setForm] = useState<'harvest' | 'job' | null>(null)
  const camp = db.campaigns.find((c) => c.status === 'En curso')
  const lots = db.lots.filter((l) => l.campaignId === camp?.id)

  const actions = [
    { label: 'Registrar cosecha', hint: 'Kilos que entran al depósito', icon: <Tractor />, cls: 'bg-brand-600 text-white', run: () => setForm('harvest') },
    { label: 'Cargar jornales', hint: 'Trabajo de cuadrilla', icon: <Hammer />, cls: 'bg-[#5b4fc9] text-white', run: () => setForm('job') },
    { label: 'Gasto con foto', hint: 'Sacá foto del comprobante', icon: <Camera />, cls: 'bg-warning text-white', run: () => open({ kind: 'movement', type: 'egreso' }) },
    { label: 'Venta rápida', hint: 'Descuenta stock', icon: <Receipt />, cls: 'bg-surface text-ink border border-line', run: () => open({ kind: 'sale' }) },
    { label: 'Registrar cobro', hint: 'De un cliente', icon: <CircleDollarSign />, cls: 'bg-surface text-ink border border-line', run: () => open({ kind: 'payment', mode: 'cobro' }) },
    { label: 'Registrar pago', hint: 'A proveedor o jornales', icon: <Wallet />, cls: 'bg-surface text-ink border border-line', run: () => open({ kind: 'payment', mode: 'pago' }) },
  ]

  return (
    <div className="max-w-3xl mx-auto">
      <div className="mb-5">
        <div className="text-[12px] font-medium text-brand-700 flex items-center gap-1.5 mb-1"><Smartphone className="size-3.5" /> Modo campo</div>
        <h1 className="text-[26px] font-semibold tracking-[-0.02em] text-ink leading-tight">¿Qué querés registrar?</h1>
        <p className="text-[14px] text-muted mt-1">Botones grandes para cargar rápido desde el celular. Guardalo en la pantalla de inicio para abrirlo como una app.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 mb-6">
        {actions.map((a) => (
          <button key={a.label} onClick={a.run} className={cn('lift min-h-[118px] rounded-3xl p-4 text-left flex flex-col justify-between shadow-card active:scale-[0.98] transition-transform cursor-pointer', a.cls)}>
            <span className="[&>svg]:size-7 opacity-90">{a.icon}</span>
            <span>
              <span className="block text-[17px] font-semibold leading-tight">{a.label}</span>
              <span className="block text-[12.5px] opacity-75 mt-0.5">{a.hint}</span>
            </span>
          </button>
        ))}
      </div>

      <div className="mb-6"><WeatherCard compact /></div>

      <h2 className="text-[16px] font-semibold text-ink mb-1">Fotos de los lotes</h2>
      <p className="text-[13px] text-muted mb-3">{camp ? `${camp.name} · ` : ''}Sacá una foto del cultivo; queda guardada en el lote con la fecha.</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {lots.map((l) => (
          <div key={l.id} className="rounded-2xl border border-line/80 bg-surface shadow-card overflow-hidden">
            <MediaCover kind="lot" refId={l.id} className="h-28" />
            <div className="p-3 flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <div className="text-[14px] font-semibold text-ink truncate">{idx.byId.field.get(l.fieldId)?.name} · {l.name}</div>
                <div className="text-[12px] text-muted truncate">{productLabel(idx.byId.product.get(l.productId))} · {l.hectares} ha · {l.status}</div>
              </div>
              <UploadButton kind="lot" refId={l.id} capture label="Foto" variant="primary" size="md" />
            </div>
          </div>
        ))}
      </div>

      {form === 'harvest' && <HarvestForm onClose={() => setForm(null)} />}
      {form === 'job' && <CrewJobForm onClose={() => setForm(null)} />}
    </div>
  )
}
