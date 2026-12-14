import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react'
import { useStore } from '@/data/store'
import { ACTIVITIES, IVA_CONDITIONS, PAYMENT_METHODS, type Activity, type DB, type IvaCondition, type Movement, type Party, type PaymentMethod } from '@/data/types'
import { Badge, Button, Card, CardHeader, Select, Tabs, Textarea, useToast } from '@/components/ui'
import { norm, parseCSV, parseDateAR, parseNumber } from '@/lib/csv'
import { money, plural } from '@/lib/format'
import { cn, downloadFile, uid } from '@/lib/utils'
import { rateOn } from '@/lib/currency'

type Target = 'clients' | 'suppliers' | 'movements'
interface FieldDef { key: string; label: string; required?: boolean; aliases: string[] }

const PARTY: FieldDef[] = [
  { key: 'name', label: 'Nombre / razón social', required: true, aliases: ['nombre', 'razonsocial', 'cliente', 'proveedor', 'empresa', 'denominacion'] },
  { key: 'cuit', label: 'CUIT', aliases: ['cuit', 'cuil', 'dni', 'documento', 'nrodoc'] },
  { key: 'city', label: 'Localidad', aliases: ['localidad', 'ciudad', 'domicilio', 'direccion', 'provincia'] },
  { key: 'phone', label: 'Teléfono', aliases: ['telefono', 'tel', 'celular', 'whatsapp', 'movil'] },
  { key: 'email', label: 'Email', aliases: ['email', 'mail', 'correo', 'correoelectronico'] },
  { key: 'type', label: 'Tipo / rubro', aliases: ['tipo', 'rubro', 'categoria'] },
  { key: 'ivaCondition', label: 'Condición IVA', aliases: ['condicioniva', 'iva', 'condicion', 'situacioniva'] },
  { key: 'notes', label: 'Notas', aliases: ['notas', 'observaciones', 'obs', 'comentarios'] },
]
const MOVE: FieldDef[] = [
  { key: 'date', label: 'Fecha', required: true, aliases: ['fecha', 'fechaoperacion', 'dia'] },
  { key: 'amount', label: 'Importe', required: true, aliases: ['importe', 'monto', 'total', 'valor', 'debitocredito'] },
  { key: 'type', label: 'Tipo (ingreso/egreso)', aliases: ['tipo', 'movimiento', 'ingresoegreso', 'sentido'] },
  { key: 'description', label: 'Descripción', aliases: ['descripcion', 'concepto', 'detalle', 'referencia'] },
  { key: 'category', label: 'Categoría', aliases: ['categoria', 'rubro', 'cuentacontable'] },
  { key: 'account', label: 'Cuenta (caja/banco)', aliases: ['cuenta', 'caja', 'banco', 'medio'] },
  { key: 'method', label: 'Forma de pago', aliases: ['formadepago', 'metodo', 'mediodepago', 'forma'] },
  { key: 'activity', label: 'Actividad', aliases: ['actividad', 'negocio', 'unidad'] },
  { key: 'notes', label: 'Notas', aliases: ['notas', 'observaciones', 'obs'] },
]
const DEFS: Record<Target, FieldDef[]> = { clients: PARTY, suppliers: PARTY, movements: MOVE }
const TEMPLATES: Record<Target, string> = {
  clients: 'Nombre;CUIT;Localidad;Teléfono;Email;Tipo;Condición IVA;Notas\nDistribuidora Ejemplo SRL;30-11111111-1;Mar del Plata;223 555-0000;compras@ejemplo.com;Mayorista;Responsable Inscripto;\n',
  suppliers: 'Nombre;CUIT;Localidad;Teléfono;Email;Rubro;Condición IVA;Notas\nSemillas del Sur SA;30-22222222-2;Bahía Blanca;291 555-0000;ventas@ejemplo.com;Semillas;Responsable Inscripto;\n',
  movements: 'Fecha;Tipo;Importe;Descripción;Categoría;Cuenta;Forma de pago;Actividad\n05/11/2026;egreso;150.000,00;Gasoil tractor;Combustible;Caja;Efectivo;Producción propia\n06/11/2026;ingreso;420.000;Venta de bolsas;Otros ingresos;Banco;Transferencia;Otros productos\n',
}

interface Parsed { ok: boolean; errors: string[]; dup?: boolean; values: Record<string, string>; build?: (d: DB, n: () => string) => void }

function autoMap(headers: string[], defs: FieldDef[]) {
  const used = new Set<number>()
  const out: Record<string, number> = {}
  for (const f of defs) {
    const i = headers.findIndex((h, j) => !used.has(j) && (f.aliases.includes(norm(h)) || f.aliases.some((a) => norm(h).startsWith(a))))
    if (i >= 0) { out[f.key] = i; used.add(i) }
  }
  return out
}

const pick = <T extends string>(raw: string, list: readonly T[]) => list.find((x) => norm(x) === norm(raw)) ?? list.find((x) => raw && norm(x).startsWith(norm(raw)))

/**
 * Importa clientes, proveedores o movimientos desde una planilla (CSV exportado de Excel,
 * Google Sheets o el homebanking). Detecta columnas, muestra una vista previa con errores
 * y permite deshacer la importación.
 */
export function ImportSection() {
  const { db, transact, restore, nextNumber, today } = useStore()
  const toast = useToast()
  const [target, setTarget] = useState<Target>('clients')
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState('')
  const [hasHeader, setHasHeader] = useState(true)
  const [map, setMap] = useState<Record<string, number>>({})
  const defs = DEFS[target]

  const table = useMemo(() => (text.trim() ? parseCSV(text) : []), [text])
  const headers = hasHeader ? table[0] ?? [] : (table[0] ?? []).map((_, i) => `Columna ${i + 1}`)
  const body = hasHeader ? table.slice(1) : table

  const load = (t: string, name = '') => {
    setText(t); setFileName(name)
    const rows = parseCSV(t)
    setMap(autoMap(rows[0] ?? [], DEFS[target]))
  }
  const switchTarget = (t: Target) => { setTarget(t); setMap(autoMap(table[0] ?? [], DEFS[t])) }

  const rows: Parsed[] = useMemo(() => {
    const get = (r: string[], k: string) => (map[k] !== undefined ? (r[map[k]] ?? '').trim() : '')
    if (target !== 'movements') {
      const list = target === 'clients' ? db.clients : db.suppliers
      const seen = new Set(list.flatMap((p) => [norm(p.name), p.cuit.replace(/\D/g, '')].filter(Boolean)))
      return body.map((r) => {
        const v = Object.fromEntries(PARTY.map((f) => [f.key, get(r, f.key)]))
        const errors: string[] = []
        if (!v.name) errors.push('Falta el nombre')
        const cuitDigits = v.cuit.replace(/\D/g, '')
        if (v.cuit && cuitDigits.length !== 11 && cuitDigits.length !== 8) errors.push('CUIT/DNI inválido')
        const iva = v.ivaCondition ? pick(v.ivaCondition, IVA_CONDITIONS) : undefined
        if (v.ivaCondition && !iva) errors.push('Condición IVA desconocida')
        const dup = seen.has(norm(v.name)) || (!!cuitDigits && seen.has(cuitDigits))
        seen.add(norm(v.name)); if (cuitDigits) seen.add(cuitDigits)
        const cuit = cuitDigits.length === 11 ? `${cuitDigits.slice(0, 2)}-${cuitDigits.slice(2, 10)}-${cuitDigits.slice(10)}` : v.cuit
        return {
          ok: !errors.length && !dup, errors, dup, values: { ...v, cuit },
          build: (d: DB) => {
            const p: Party = { id: uid(target === 'clients' ? 'cl-' : 'pr-'), name: v.name, cuit, city: v.city, phone: v.phone, email: v.email, type: v.type || (target === 'clients' ? 'Cliente' : 'Proveedor'), notes: v.notes, createdAt: new Date().toISOString(), ivaCondition: iva as IvaCondition | undefined }
            ;(target === 'clients' ? d.clients : d.suppliers).push(p)
          },
        }
      })
    }
    const seen = new Set(db.movements.map((m) => `${m.date}|${m.amount}|${norm(m.description)}`))
    const defCat = (t: 'ingreso' | 'egreso') => db.categories.find((c) => c.type === t && /otro/i.test(c.name)) ?? db.categories.find((c) => c.type === t)
    return body.map((r) => {
      const v = Object.fromEntries(MOVE.map((f) => [f.key, get(r, f.key)]))
      const errors: string[] = []
      const date = parseDateAR(v.date)
      if (!date) errors.push('Fecha inválida')
      else if (date > today) errors.push('Fecha futura')
      const n = parseNumber(v.amount)
      if (n === null || n === 0) errors.push('Importe inválido')
      const tRaw = norm(v.type)
      const type: 'ingreso' | 'egreso' = /^(ing|cred|entr|cobr|\+)/.test(tRaw) ? 'ingreso' : /^(egr|deb|sal|pag|gast|-)/.test(tRaw) ? 'egreso' : (n ?? 0) < 0 ? 'egreso' : 'ingreso'
      const amount = Math.abs(n ?? 0)
      const cat = (v.category && db.categories.find((c) => c.type === type && norm(c.name) === norm(v.category))) || defCat(type)
      const acc = (v.account && db.accounts.find((a) => norm(a.name).includes(norm(v.account)) || norm(v.account).includes(norm(a.name)))) || db.accounts[0]
      if (!acc) errors.push('No hay cuentas configuradas')
      if (!cat) errors.push('No hay categorías de ' + type)
      const method = (pick(v.method, PAYMENT_METHODS) ?? 'Transferencia') as PaymentMethod
      const activity = (pick(v.activity, ACTIVITIES) ?? 'Administración') as Activity
      const key = `${date}|${Math.round(amount)}|${norm(v.description)}`
      const dup = seen.has(key)
      seen.add(key)
      return {
        ok: !errors.length && !dup, errors, dup,
        values: { ...v, date: date ?? v.date, amount: n === null ? v.amount : (type === 'egreso' ? '-' : '+') + money(amount), type, category: cat?.name ?? '', account: acc?.name ?? '' },
        build: (d: DB, num: () => string) => {
          const m: Movement = { currency: acc!.currency, fxRate: acc!.currency === 'USD' ? rateOn(d.fxRates, date!)?.rate : undefined, id: uid('mv-'), number: num(), type, date: date!, amount: acc!.currency === 'USD' ? Math.round(amount * 100) / 100 : Math.round(amount), categoryId: cat!.id, activity, accountId: acc!.id, method, description: v.description || `Importado${fileName ? ` de ${fileName}` : ''}`, receipt: '', notes: v.notes, createdAt: new Date().toISOString() }
          d.movements.push(m)
        },
      }
    })
  }, [body, map, target, db, today, fileName])

  const okRows = rows.filter((r) => r.ok)
  const missing = defs.filter((f) => f.required && map[f.key] === undefined)

  const doImport = () => {
    const snapshot = db
    let seq = Number(nextNumber('movements').replace(/\D/g, ''))
    const num = () => `M-${String(seq++).padStart(5, '0')}`
    const changes = transact((d) => { for (const r of okRows) r.build!(d, num) })
    const what = target === 'clients' ? 'clientes' : target === 'suppliers' ? 'proveedores' : 'movimientos'
    toast({ tone: 'success', title: `${okRows.length} ${what} importados`, description: rows.length > okRows.length ? `${plural(rows.length - okRows.length, 'fila', 'filas')} se omitieron (errores o duplicados).` : undefined, action: { label: 'Deshacer', run: () => restore(snapshot, changes) } })
    setText(''); setFileName('')
  }

  return (
    <Card id="importar">
      <CardHeader title={<span className="flex items-center gap-2"><FileSpreadsheet className="size-4 text-muted" />Importar desde una planilla</span>}
        subtitle="Traé clientes, proveedores o movimientos desde Excel, Google Sheets o el homebanking (guardado como CSV). Revisás antes de importar." />
      <div className="px-5 pb-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Tabs value={target} onChange={switchTarget} items={[{ value: 'clients', label: 'Clientes' }, { value: 'suppliers', label: 'Proveedores' }, { value: 'movements', label: 'Movimientos' }]} />
          <Button size="sm" variant="ghost" icon={<Download className="size-3.5" />} onClick={() => downloadFile(`plantilla_${target === 'clients' ? 'clientes' : target === 'suppliers' ? 'proveedores' : 'movimientos'}.csv`, '﻿' + TEMPLATES[target])}>Descargar plantilla</Button>
        </div>
        {!text ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line hover:border-brand-400 hover:bg-brand-50/30 p-6 text-center cursor-pointer transition-colors"
              onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) f.text().then((t) => load(t, f.name)) }}>
              <Upload className="size-6 text-brand-600" />
              <span className="text-[13.5px] font-medium text-ink">Elegí o arrastrá un archivo .csv</span>
              <span className="text-[12px] text-muted">En Excel: Archivo → Guardar como → CSV</span>
              <input type="file" accept=".csv,.txt,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) f.text().then((t) => load(t, f.name)); e.target.value = '' }} />
            </label>
            <Textarea rows={5} placeholder={'…o pegá acá las filas copiadas de la planilla\n' + TEMPLATES[target].split('\n').slice(0, 2).join('\n')} onChange={(e) => e.target.value.includes('\n') && load(e.target.value.replace(/\t/g, ';'))} className="font-mono text-[12px]" />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
              <Badge tone="info">{fileName || 'Texto pegado'}</Badge>
              <span className="text-muted">{body.length} filas · {headers.length} columnas</span>
              <label className="flex items-center gap-1.5 text-muted ml-2"><input type="checkbox" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} className="accent-[var(--color-brand-600)]" />La primera fila son títulos</label>
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => { setText(''); setFileName('') }}>Cambiar archivo</Button>
            </div>
            <div>
              <div className="text-[12.5px] font-semibold text-ink mb-2">Columnas</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {defs.map((f) => (
                  <label key={f.key} className="flex items-center gap-2 text-[12.5px]">
                    <span className={cn('w-36 shrink-0 truncate', f.required ? 'text-ink font-medium' : 'text-muted')}>{f.label}{f.required && ' *'}</span>
                    <Select value={map[f.key] ?? ''} onChange={(e) => setMap({ ...map, [f.key]: e.target.value === '' ? undefined! : Number(e.target.value) })} invalid={f.required && map[f.key] === undefined}>
                      <option value="">— No importar —</option>
                      {headers.map((h, i) => <option key={i} value={i}>{h || `Columna ${i + 1}`}</option>)}
                    </Select>
                  </label>
                ))}
              </div>
            </div>
            {missing.length === 0 && (
              <div className="rounded-xl border border-line overflow-hidden">
                <div className="overflow-x-auto max-h-[320px] scrollbar-thin">
                  <table className="w-full text-[12.5px]">
                    <thead className="bg-subtle text-muted sticky top-0">
                      <tr>{['', ...defs.filter((f) => map[f.key] !== undefined || (target === 'movements' && ['type', 'category', 'account'].includes(f.key))).map((f) => f.label)].map((h, i) => <th key={i} className="text-left font-medium px-3 py-2 whitespace-nowrap">{h}</th>)}</tr>
                    </thead>
                    <tbody>
                      {rows.slice(0, 50).map((r, i) => (
                        <tr key={i} className={cn('border-t border-line/70', !r.ok && 'bg-negative-soft/40')}>
                          <td className="px-3 py-1.5 whitespace-nowrap">{r.ok ? <CheckCircle2 className="size-4 text-positive" /> : <span className="inline-flex items-center gap-1 text-[11.5px] text-negative"><AlertTriangle className="size-3.5" />{r.dup ? 'Ya existe' : r.errors.join(', ')}</span>}</td>
                          {defs.filter((f) => map[f.key] !== undefined || (target === 'movements' && ['type', 'category', 'account'].includes(f.key))).map((f) => <td key={f.key} className="px-3 py-1.5 whitespace-nowrap max-w-[220px] truncate text-ink-2">{r.values[f.key]}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {rows.length > 50 && <div className="px-3 py-2 text-[12px] text-muted border-t border-line">Se muestran 50 de {rows.length} filas.</div>}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[13px] text-muted">{missing.length ? `Elegí la columna de: ${missing.map((m) => m.label).join(', ')}` : <><b className="text-ink">{okRows.length}</b> listas para importar{rows.length > okRows.length && <> · <span className="text-negative">{rows.length - okRows.length} se omiten</span></>}</>}</span>
              <Button variant="primary" className="ml-auto" disabled={!!missing.length || !okRows.length} onClick={doImport}>Importar {okRows.length || ''}</Button>
            </div>
          </>
        )}
      </div>
    </Card>
  )
}
