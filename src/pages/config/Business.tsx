import { useState } from 'react'
import { Briefcase, Pencil, Plus, Scale, Sprout, Trash2 } from 'lucide-react'
import { useStore } from '@/data/store'
import { BUSINESS_ROLES, CROP_GROUPS, ZONE_CROPS, type BusinessRole, type UnitSettings } from '@/data/types'
import { productLabel } from '@/data/selectors'
import { ProductForm } from '@/components/forms/ProductForm'
import { uid } from '@/lib/utils'
import { Button, Card, CardHeader, Checkbox, Field, Input, NumberInput, useToast } from '@/components/ui'
import { formatQty, validateUnits } from '@/lib/units'
import { formatMoney, suggestedRate, validateRate } from '@/lib/currency'
import { date, plural } from '@/lib/format'
import { useUndoableRemove } from '@/lib/useUndo'

/** Roles del negocio: qué hace la empresa. Define qué módulos se muestran a medida que se agreguen. */
export function BusinessRolesSection() {
  const { db, updateSettings } = useStore()
  const toast = useToast()
  const roles = db.settings.businessRoles
  const toggle = (r: BusinessRole, on: boolean) => {
    const next = on ? [...roles, r] : roles.filter((x) => x !== r)
    if (!next.length) { toast({ tone: 'error', title: 'Elegí al menos un rol', description: 'La empresa tiene que tener alguna actividad.' }); return }
    updateSettings({ businessRoles: BUSINESS_ROLES.map((x) => x.value).filter((x) => next.includes(x)) })
  }
  return (
    <Card id="roles" className="scroll-mt-20">
      <CardHeader title={<span className="flex items-center gap-2"><Briefcase className="size-4 text-muted" />¿Qué hace la empresa?</span>}
        subtitle="Marcá todos los que correspondan. La app va a mostrar sólo los módulos de esas actividades." />
      <div className="px-5 pb-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
        {BUSINESS_ROLES.map((r) => <Checkbox key={r.value} checked={roles.includes(r.value)} onChange={(on) => toggle(r.value, on)} label={r.label} description={r.hint} />)}
      </div>
    </Card>
  )
}

/** Peso de cada envase y tipos de cambio ARS/USD. */
export function UnitsCurrencySection() {
  const { db, updateSettings, insert, today } = useStore()
  const toast = useToast()
  const undoRemove = useUndoableRemove()
  const [units, setUnits] = useState<Record<keyof UnitSettings, number | ''>>({ ...db.settings.units })
  const unitErrors = validateUnits({ bolsa20Kg: Number(units.bolsa20Kg) || 0, bolsa25Kg: Number(units.bolsa25Kg) || 0, bigBagKg: Number(units.bigBagKg) || 0 })
  const saveUnits = () => {
    if (Object.keys(unitErrors).length) return
    updateSettings({ units: { bolsa20Kg: Number(units.bolsa20Kg), bolsa25Kg: Number(units.bolsa25Kg), bigBagKg: Number(units.bigBagKg) } })
    toast({ tone: 'success', title: 'Pesos de los envases guardados' })
  }
  const dirtyUnits = (Object.keys(units) as (keyof UnitSettings)[]).some((k) => units[k] !== db.settings.units[k])

  const rates = [...db.fxRates].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
  const [fxDate, setFxDate] = useState(today)
  const last = suggestedRate(db.fxRates, fxDate)
  const [fxRate, setFxRate] = useState<number | ''>('')
  const [fxSource, setFxSource] = useState('BNA vendedor')
  const [showAll, setShowAll] = useState(false)
  const rateError = fxRate === '' ? undefined : validateRate(fxRate, last)
  const addRate = () => {
    const err = validateRate(fxRate, last)
    if (err && !err.startsWith('Es muy distinto')) { toast({ tone: 'error', title: err }); return }
    insert('fxRates', { date: fxDate, rate: Number(fxRate), source: fxSource.trim() || 'Manual' })
    toast({ tone: 'success', title: `Tipo de cambio del ${date(fxDate)}: ${formatMoney(Number(fxRate), 'ARS')}` })
    setFxRate('')
  }
  const sample = 24_000

  return (
    <Card id="unidades" className="scroll-mt-20">
      <CardHeader title={<span className="flex items-center gap-2"><Scale className="size-4 text-muted" />Unidades y monedas</span>}
        subtitle="Todo se guarda en kilos y en pesos; las bolsas, big bags y dólares se convierten con estos valores." />
      <div className="px-5 pb-5 flex flex-col gap-6">
        <div>
          <div className="text-[13px] font-semibold text-ink mb-2">Peso real de cada envase</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Bolsa de 20" error={unitErrors.bolsa20Kg}><NumberInput value={units.bolsa20Kg} onChange={(v) => setUnits({ ...units, bolsa20Kg: v })} suffix="kg" invalid={!!unitErrors.bolsa20Kg} /></Field>
            <Field label="Bolsa de 25" error={unitErrors.bolsa25Kg}><NumberInput value={units.bolsa25Kg} onChange={(v) => setUnits({ ...units, bolsa25Kg: v })} suffix="kg" invalid={!!unitErrors.bolsa25Kg} /></Field>
            <Field label="Big bag" error={unitErrors.bigBagKg}><NumberInput value={units.bigBagKg} onChange={(v) => setUnits({ ...units, bigBagKg: v })} suffix="kg" invalid={!!unitErrors.bigBagKg} /></Field>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 mt-3">
            <p className="text-[12px] text-muted">Ejemplo: {sample.toLocaleString('es-AR')} kg = {formatQty(sample, 'bolsa20', db.settings.units)} = {formatQty(sample, 'bigbag', db.settings.units)} = {formatQty(sample, 't', db.settings.units)}</p>
            <Button size="sm" variant="primary" disabled={!dirtyUnits || !!Object.keys(unitErrors).length} onClick={saveUnits}>Guardar pesos</Button>
          </div>
        </div>

        <div>
          <div className="text-[13px] font-semibold text-ink mb-1">Tipo de cambio (pesos por 1 dólar)</div>
          <p className="text-[12px] text-muted mb-3">Cargalo cuando cambie. Cada operación en dólares va a sugerir el vigente en su fecha, y se puede corregir.</p>
          <div className="grid grid-cols-1 sm:grid-cols-[150px_160px_1fr_auto] gap-3 items-start">
            <Field label="Fecha"><Input type="date" value={fxDate} max={today} onChange={(e) => setFxDate(e.target.value)} /></Field>
            <Field label="Pesos por dólar" error={rateError}><NumberInput value={fxRate} onChange={setFxRate} prefix="$" placeholder={last ? String(last) : 'Ej.: 1450'} invalid={!!rateError && !rateError.startsWith('Es muy distinto')} /></Field>
            <Field label="Fuente"><Input value={fxSource} onChange={(e) => setFxSource(e.target.value)} placeholder="BNA vendedor, MEP, acordado…" /></Field>
            <div className="sm:pt-[22px]"><Button variant="primary" icon={<Plus className="size-4" />} disabled={fxRate === ''} onClick={addRate}>Agregar</Button></div>
          </div>
          {rates.length > 0 ? (
            <ul className="mt-3 divide-y divide-line/70 border border-line rounded-xl">
              {(showAll ? rates : rates.slice(0, 6)).map((r) => (
                <li key={r.id} className="flex items-center gap-3 px-3.5 py-2 text-[13px]">
                  <span className="w-24 tabular text-ink-2">{date(r.date)}</span>
                  <span className="font-medium tabular text-ink">{formatMoney(r.rate, 'ARS')}</span>
                  <span className="text-muted truncate flex-1">{r.source}</span>
                  <Button size="icon-sm" variant="ghost" aria-label={`Eliminar el tipo de cambio del ${date(r.date)}`} onClick={() => undoRemove('fxRates', r.id, `Tipo de cambio del ${date(r.date)} eliminado`)}><Trash2 className="size-3.5" /></Button>
                </li>
              ))}
              {rates.length > 6 && <li className="px-3.5 py-2"><button className="text-[12.5px] text-brand-700 hover:underline cursor-pointer" onClick={() => setShowAll(!showAll)}>{showAll ? 'Ver menos' : `Ver los ${rates.length}`}</button></li>}
            </ul>
          ) : <p className="mt-3 text-[12.5px] text-muted">Todavía no cargaste ningún tipo de cambio.</p>}
        </div>
      </div>
    </Card>
  )
}

/** Productos y cultivos: tipo de cultivo, si se produce, stock mínimo; alta rápida de los cultivos de la zona. */
export function ProductsSection() {
  const { db, transact } = useStore()
  const toast = useToast()
  const [form, setForm] = useState<{ id?: string } | null>(null)
  const has = (n: string, v: string) => db.products.some((p) => p.name.trim().toLowerCase() === n.toLowerCase() && p.variety.trim().toLowerCase() === v.toLowerCase())
  const missing = ZONE_CROPS.filter((c) => !has(c.name, c.variety))
  const addZone = () => {
    transact((d) => {
      for (const c of missing) d.products.push({ id: uid('p-'), name: c.name, variety: c.variety, crop: c.crop, line: c.crop === 'Cebolla' ? 'Cebolla' : 'Otros', own: true, minStockKg: 0, ivaRate: 10.5 })
    })
    toast({ tone: 'success', title: `${plural(missing.length, 'cultivo', 'cultivos')} agregados`, description: missing.map((c) => `${c.name} ${c.variety}`).join(', ') })
  }
  return (
    <Card id="productos" className="scroll-mt-20">
      <CardHeader title={<span className="flex items-center gap-2"><Sprout className="size-4 text-muted" />Productos y cultivos</span>}
        subtitle="Lo que producís, comprás o vendés. Los marcados como propios aparecen para sembrar."
        actions={<Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setForm({})}>Nuevo</Button>} />
      <div className="px-5 pb-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {CROP_GROUPS.flatMap((g) => db.products.filter((p) => (p.crop ?? 'Otro') === g)).map((p) => (
            <button key={p.id} onClick={() => setForm({ id: p.id })} className="flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 text-left text-[13px] hover:bg-subtle cursor-pointer">
              <span className="min-w-0"><span className="text-ink font-medium">{productLabel(p)}</span><span className="block text-[11.5px] text-muted">{p.crop ?? 'Otro'}{p.own ? ' · propio' : ' · compra/reventa'}{p.minStockKg ? ` · mín. ${p.minStockKg.toLocaleString('es-AR')} kg` : ''}</span></span>
              <Pencil className="size-3.5 text-faint shrink-0" />
            </button>
          ))}
        </div>
        {missing.length > 0 && (
          <div className="mt-3 rounded-xl border border-dashed border-line px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
            <span className="text-muted">Cultivos habituales del valle que todavía no tenés: {missing.map((c) => `${c.name} ${c.variety.toLowerCase()}`).join(', ')}.</span>
            <Button size="sm" onClick={addZone}>Agregarlos</Button>
          </div>
        )}
      </div>
      {form && <ProductForm id={form.id} onClose={() => setForm(null)} />}
    </Card>
  )
}
