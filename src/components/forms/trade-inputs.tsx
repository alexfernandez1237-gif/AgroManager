/** Campos reutilizables: cantidad en una unidad de carga, y moneda con tipo de cambio. */
import type { ReactNode } from 'react'
import type { Currency, FxRate, UnitKey, UnitSettings } from '@/data/types'
import { Field, NumberInput, Select } from '@/components/ui'
import { kgPerUnit, WEIGHT_UNITS, unitInfo } from '@/lib/units'
import { suggestedRate } from '@/lib/currency'
import { kg as fmtKg, money } from '@/lib/format'

/** Kilos por unidad según la configuración (1 para kg). */
export const unitWeight = (unit: UnitKey, cfg: UnitSettings) => kgPerUnit(unit, cfg) ?? 1

export function QtyField({ label = 'Cantidad', qty, unit, cfg, onQty, onUnit, error, invalid, hint, className = 'sm:col-span-2' }: {
  className?: string; label?: string; qty: number | ''; unit: UnitKey; cfg: UnitSettings; onQty: (v: number | '') => void; onUnit: (u: UnitKey) => void; error?: string; invalid?: boolean; hint?: ReactNode
}) {
  const kgs = (Number(qty) || 0) * unitWeight(unit, cfg)
  return (
    <Field label={label} required error={error} className={className} hint={hint ?? (unit !== 'kg' && Number(qty) > 0 ? `= ${fmtKg(kgs)}` : undefined)}>
      <div className="flex gap-2">
        <div className="flex-1 min-w-0"><NumberInput value={qty} onChange={onQty} invalid={invalid || !!error} step="any" /></div>
        <Select value={unit} onChange={(e) => onUnit(e.target.value as UnitKey)} className="w-[190px] shrink-0" aria-label="Unidad">
          {WEIGHT_UNITS.map((u) => <option key={u.key} value={u.key}>{u.key === 'kg' ? 'kg' : u.key === 't' ? 'toneladas' : `${u.plural}${u.key === 'bigbag' ? ` (${cfg.bigBagKg} kg)` : ''}`}</option>)}
        </Select>
      </div>
    </Field>
  )
}

/** Precio por unidad en la moneda elegida. */
export function PriceField({ label = 'Precio', value, onChange, unit, currency, error, hint }: {
  label?: string; value: number | ''; onChange: (v: number | '') => void; unit: UnitKey; currency: Currency; error?: string; hint?: ReactNode
}) {
  return (
    <Field label={`${label} por ${unit === 'kg' ? 'kg' : unitInfo(unit).singular}`} required error={error} hint={hint}>
      <NumberInput value={value} onChange={onChange} prefix={currency === 'USD' ? 'US$' : '$'} invalid={!!error} />
    </Field>
  )
}

/** Moneda de la operación y, si es en dólares, el tipo de cambio (sugiere el vigente en la fecha). */
export function CurrencyFields({ currency, onCurrency, fxRate, onFxRate, rates, date, error, alwaysRate }: {
  currency: Currency; onCurrency: (c: Currency) => void; fxRate: number | ''; onFxRate: (v: number | '') => void; rates: FxRate[]; date: string; error?: string; alwaysRate?: boolean
}) {
  const sug = suggestedRate(rates, date)
  return (
    <>
      <Field label="Moneda">
        <Select value={currency} onChange={(e) => { const c = e.target.value as Currency; onCurrency(c); if (c === 'USD' && fxRate === '' && sug) onFxRate(sug) }}>
          <option value="ARS">Pesos (ARS)</option>
          <option value="USD">Dólares (USD)</option>
        </Select>
      </Field>
      {(currency === 'USD' || alwaysRate) && (
        <Field label="Tipo de cambio" required={currency === 'USD'} error={error}
          hint={sug ? (fxRate !== sug ? <button type="button" className="text-brand-700 hover:underline cursor-pointer" onClick={() => onFxRate(sug)}>Usar el vigente ({money(sug)})</button> : 'Vigente en la fecha') : 'Cargá los tipos de cambio en Configuración'}>
          <NumberInput value={fxRate} onChange={onFxRate} prefix="$" invalid={!!error} />
        </Field>
      )}
    </>
  )
}
