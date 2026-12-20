import { forwardRef, useId, useLayoutEffect, useRef, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { ChevronDown, Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'

const control =
  'w-full h-10 rounded-xl border border-line bg-surface px-3.5 text-[13.5px] text-ink placeholder:text-faint shadow-xs ' +
  'transition-[border-color,box-shadow] duration-150 hover:border-line-strong ' +
  'focus:outline-none focus:border-brand-400 focus:ring-[3px] focus:ring-brand-500/15 disabled:bg-subtle disabled:text-muted'

export function Field({ label, hint, error, required, children, className, htmlFor }: {
  label?: string; hint?: ReactNode; error?: string; required?: boolean; children: ReactNode; className?: string; htmlFor?: string
}) {
  const auto = useId()
  const box = useRef<HTMLDivElement>(null)
  const lbl = useRef<HTMLLabelElement>(null)
  const msgId = `${auto}-msg`
  const hasMsg = Boolean(error || hint)
  // Sin htmlFor, la etiqueta se vincula sola con el primer campo de adentro (lectores de pantalla y clic en la etiqueta).
  // El mensaje de ayuda o de error queda asociado al campo con aria-describedby.
  useLayoutEffect(() => {
    const el = htmlFor ? document.getElementById(htmlFor) : box.current?.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea')
    if (!el) return
    if (!htmlFor && lbl.current) {
      if (!el.id) el.id = `${auto}-ctl`
      lbl.current.htmlFor = el.id
    }
    if (hasMsg) el.setAttribute('aria-describedby', msgId)
    else if (el.getAttribute('aria-describedby') === msgId) el.removeAttribute('aria-describedby')
    if (error) el.setAttribute('aria-invalid', 'true')
    else el.removeAttribute('aria-invalid')
  })
  return (
    <div ref={box} className={cn('flex flex-col gap-1.5 min-w-0', className)}>
      {label && (
        <label ref={lbl} htmlFor={htmlFor} className="text-[12.5px] font-medium text-ink-2">
          {label}
          {required && <span className="text-negative ml-0.5" aria-hidden>*</span>}
        </label>
      )}
      {children}
      {error ? <p id={msgId} role="alert" className="text-[12px] text-negative">{error}</p> : hint ? <p id={msgId} className="text-[12px] text-muted">{hint}</p> : null}
    </div>
  )
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean; prefix?: string; suffix?: string }>(
  function Input({ className, invalid, prefix, suffix, ...rest }, ref) {
    if (prefix || suffix) {
      return (
        <div className="relative">
          {prefix && <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-muted pointer-events-none">{prefix}</span>}
          <input ref={ref} className={cn(control, invalid && 'border-negative/60 focus:border-negative focus:ring-negative/15', className)} {...rest}
            style={{ ...rest.style, ...(prefix ? { paddingLeft: 18 + prefix.length * 7.5 } : {}), ...(suffix ? { paddingRight: 18 + suffix.length * 7 } : {}) }} />
          {suffix && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[12.5px] text-muted pointer-events-none">{suffix}</span>}
        </div>
      )
    }
    return <input ref={ref} className={cn(control, invalid && 'border-negative/60 focus:border-negative focus:ring-negative/15', className)} {...rest} />
  },
)

/**
 * Input numérico: guarda number, muestra texto libre.
 * Sin foco, el número se lee como en Argentina ("956.349", "1,5"); al tocarlo vuelve al número para editarlo.
 */
export function NumberInput({ value, onChange, invalid, prefix, suffix, placeholder, step = 'any', id, disabled, min = 0, 'aria-label': ariaLabel }: {
  value: number | ''; onChange: (v: number | '') => void; invalid?: boolean; prefix?: string; suffix?: string; placeholder?: string; step?: string; id?: string; disabled?: boolean; min?: number; 'aria-label'?: string
}) {
  const [focused, setFocused] = useState(false)
  const pretty = !focused && typeof value === 'number' && isFinite(value) && (Math.abs(value) >= 1000 || !Number.isInteger(value))
  return (
    <div className="relative">
      <Input
        id={id}
        aria-label={ariaLabel}
        type="number"
        inputMode="decimal"
        step={step}
        min={min}
        prefix={prefix}
        suffix={suffix}
        invalid={invalid}
        disabled={disabled}
        placeholder={placeholder ?? '0'}
        className={cn('tabular text-right pr-3 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none', pretty && 'text-transparent disabled:text-transparent')}
        value={value}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onWheel={(e) => (e.target as HTMLInputElement).blur()}
        onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
      />
      {pretty && (
        <span aria-hidden className={cn('absolute top-1/2 -translate-y-1/2 tabular text-[13.5px] pointer-events-none whitespace-nowrap', disabled ? 'text-muted' : 'text-ink')}
          style={{ right: suffix ? 19 + suffix.length * 7 : 13 }}>
          {value.toLocaleString('es-AR', { maximumFractionDigits: 4 })}
        </span>
      )}
    </div>
  )
}

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean; placeholder?: string }>(
  function Select({ className, invalid, children, placeholder, ...rest }, ref) {
    // Con ancho automático (p. ej. dentro de una celda) el contenedor se ajusta al select, así la flecha queda pegada a él.
    return (
      <div className="relative has-[>select.w-auto]:w-fit">
        <select ref={ref} className={cn(control, 'appearance-none pr-8 cursor-pointer', invalid && 'border-negative/60', !rest.value && placeholder && 'text-faint', className)} {...rest}>
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {children}
        </select>
        <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 size-4 text-faint pointer-events-none" />
      </div>
    )
  },
)

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cn(control, 'h-auto min-h-[72px] py-2 resize-y', className)} {...rest} />
})

export function SearchInput({ value, onChange, placeholder = 'Buscar…', className }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  const id = useId()
  return (
    <div className={cn('relative', className)}>
      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-faint pointer-events-none" />
      <input id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={cn(control, 'pl-8 pr-8')} />
      {value && (
        <button type="button" aria-label="Limpiar búsqueda" onClick={() => onChange('')} className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-faint hover:text-ink cursor-pointer">
          <X className="size-3.5" />
        </button>
      )}
    </div>
  )
}

/** Select compacto para barras de filtros. */
export function FilterSelect({ value, onChange, label, options, className, required }: {
  value: string; onChange: (v: string) => void; label: string; options: { value: string; label: string }[]; className?: string
  /** Sin la opción "todos": siempre hay uno elegido. */
  required?: boolean
}) {
  const active = value !== ''
  return (
    <div className={cn('relative max-sm:grow max-sm:basis-[calc(50%-4px)] max-sm:min-w-0', className)}>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          'h-9 appearance-none rounded-xl border pl-3 pr-8 text-[13px] cursor-pointer shadow-xs transition-colors max-w-[220px] max-sm:max-w-none max-sm:w-full truncate',
          'focus:outline-none focus:ring-[3px] focus:ring-brand-500/15',
          active ? 'border-brand-300 bg-brand-50 text-brand-800 font-medium' : 'border-line bg-surface text-ink-2 hover:border-line-strong',
        )}
      >
        {!required && <option value="">{label}: todos</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
      <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 size-3.5 text-faint pointer-events-none" />
    </div>
  )
}

export function Checkbox({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer select-none">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn('mt-0.5 relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors cursor-pointer', checked ? 'bg-brand-600' : 'bg-line-strong')}
      >
        <span className={cn('absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow transition-transform', checked && 'translate-x-4')} />
      </button>
      <span>
        <span className="block text-[13.5px] font-medium text-ink">{label}</span>
        {description && <span className="block text-[12.5px] text-muted">{description}</span>}
      </span>
    </label>
  )
}
