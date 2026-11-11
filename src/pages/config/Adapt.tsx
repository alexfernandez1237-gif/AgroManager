/** Secciones de configuración para adaptar AgroManager a cada establecimiento. */
import { useEffect, useState } from 'react'
import { Compass, FileCheck2, KeyRound, Keyboard, LocateFixed, MapPin, Monitor, Moon, Plus, Sun, Tag, Trash2 } from 'lucide-react'
import { arcaCSR, arcaStatus, ENV_LABEL, type ArcaStatus } from '@/lib/arca'
import { IVA_RATES } from '@/lib/fiscal'
import { useStore } from '@/data/store'
import { Badge, Button, Card, CardHeader, Field, Input, NumberInput, Select, Tabs, useToast } from '@/components/ui'
import { productLabel } from '@/data/selectors'
import { date, money2, todayISO } from '@/lib/format'
import { uid } from '@/lib/utils'
import { useTheme } from '@/lib/theme'
import { THRESHOLDS } from '@/lib/weather'

export function LocationSection() {
  const { db, updateSettings } = useStore()
  const toast = useToast()
  const loc = db.settings.location
  const [lat, setLat] = useState<number | ''>(loc?.lat ?? '')
  const [lng, setLng] = useState<number | ''>(loc?.lng ?? '')
  const [label, setLabel] = useState(loc?.label ?? '')
  const [busy, setBusy] = useState(false)
  const save = () => {
    if (lat === '' || lng === '' || Math.abs(lat) > 90 || Math.abs(lng) > 180) { toast({ tone: 'error', title: 'Coordenadas inválidas', description: 'Latitud entre −90 y 90, longitud entre −180 y 180.' }); return }
    updateSettings({ location: { lat, lng, label: label.trim() || 'Establecimiento' } })
    toast({ tone: 'success', title: 'Ubicación guardada', description: 'El clima y el mapa usan esta posición.' })
  }
  const here = () => {
    if (!navigator.geolocation) { toast({ tone: 'error', title: 'El navegador no permite obtener la ubicación' }); return }
    setBusy(true)
    navigator.geolocation.getCurrentPosition(
      (p) => { setLat(Number(p.coords.latitude.toFixed(4))); setLng(Number(p.coords.longitude.toFixed(4))); setBusy(false); toast({ tone: 'info', title: 'Ubicación detectada', description: 'Revisala y tocá Guardar.' }) },
      () => { setBusy(false); toast({ tone: 'error', title: 'No se pudo obtener la ubicación', description: 'Permití el acceso a la ubicación o cargala a mano.' }) },
      { timeout: 8000 },
    )
  }
  return (
    <Card id="ubicacion" className="scroll-mt-20">
      <CardHeader title={<span className="flex items-center gap-2"><MapPin className="size-4 text-muted" />Ubicación del establecimiento</span>} subtitle={`Se usa para el pronóstico del clima (alertas desde ${THRESHOLDS.frost} °C de helada, ${THRESHOLDS.rain} mm de lluvia y ${THRESHOLDS.wind} km/h de viento).`} />
      <div className="px-5 pb-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Field label="Nombre" className="sm:col-span-3"><Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Ej.: Campo La Esperanza, Pedro Luro" /></Field>
        <Field label="Latitud"><NumberInput value={lat} onChange={setLat} min={-90} /></Field>
        <Field label="Longitud"><NumberInput value={lng} onChange={setLng} min={-180} /></Field>
        <div className="flex items-end gap-2">
          <Button icon={<LocateFixed className="size-4" />} disabled={busy} onClick={here}>{busy ? 'Buscando…' : 'Usar mi ubicación'}</Button>
        </div>
        <p className="sm:col-span-3 text-[12px] text-muted">Tip: en Campos y lotes podés ubicar cada campo y dibujar sus lotes sobre el mapa satelital.</p>
      </div>
      <div className="px-5 py-3 border-t border-line bg-subtle flex justify-end rounded-b-2xl"><Button variant="primary" onClick={save}>Guardar ubicación</Button></div>
    </Card>
  )
}

export function RefPricesSection() {
  const { db, updateSettings } = useStore()
  const toast = useToast()
  const list = [...(db.settings.refPrices ?? [])].sort((a, b) => b.date.localeCompare(a.date))
  const [productId, setProductId] = useState(db.products[0]?.id ?? '')
  const [price, setPrice] = useState<number | ''>('')
  const [day, setDay] = useState(todayISO())
  const [source, setSource] = useState('Mercado Central de Buenos Aires')
  const add = () => {
    if (!price || price <= 0) { toast({ tone: 'error', title: 'Ingresá un precio por kg mayor a cero' }); return }
    updateSettings({ refPrices: [...list, { id: uid('rp-'), productId, price, date: day, source: source.trim() || 'Sin fuente' }] })
    setPrice('')
    toast({ tone: 'success', title: 'Precio de referencia agregado' })
  }
  return (
    <Card id="precios" className="scroll-mt-20">
      <CardHeader title={<span className="flex items-center gap-2"><Tag className="size-4 text-muted" />Precios de referencia de mercado</span>} subtitle="Cargalos a mano desde tu fuente habitual. Se comparan con tus precios en Ventas y al registrar una venta." />
      <div className="px-5 pb-4 grid grid-cols-1 sm:grid-cols-[1.4fr_1fr_1fr_1.6fr_auto] gap-3 items-end">
        <Field label="Producto"><Select value={productId} onChange={(e) => setProductId(e.target.value)}>{db.products.map((p) => <option key={p.id} value={p.id}>{productLabel(p)}</option>)}</Select></Field>
        <Field label="Precio por kg"><NumberInput value={price} onChange={setPrice} prefix="$" /></Field>
        <Field label="Fecha"><Input type="date" value={day} onChange={(e) => setDay(e.target.value)} /></Field>
        <Field label="Fuente"><Input value={source} onChange={(e) => setSource(e.target.value)} /></Field>
        <Button variant="primary" icon={<Plus className="size-4" />} onClick={add}>Agregar</Button>
      </div>
      <ul className="border-t border-line divide-y divide-line">
        {list.map((r) => (
          <li key={r.id} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
            <span className="flex-1 min-w-0"><span className="text-ink">{productLabel(db.products.find((p) => p.id === r.productId))}</span><span className="text-muted"> · {date(r.date)} · {r.source}</span></span>
            <span className="font-semibold tabular">{money2(r.price)}</span>
            <Button size="icon-sm" variant="ghost" aria-label="Eliminar" onClick={() => updateSettings({ refPrices: list.filter((x) => x.id !== r.id) })}><Trash2 className="size-3.5 text-negative" /></Button>
          </li>
        ))}
        {!list.length && <li className="px-5 py-4 text-[12.5px] text-muted">Todavía no cargaste precios de referencia.</li>}
      </ul>
    </Card>
  )
}

export function AppearanceSection() {
  const { pref, setPref } = useTheme()
  return (
    <Card>
      <CardHeader title="Apariencia y ayuda" subtitle="El tema se guarda en este navegador." />
      <div className="px-5 pb-5 flex flex-wrap items-center gap-3">
        <Tabs value={pref} onChange={setPref} items={[
          { value: 'light', label: <span className="flex items-center gap-1.5"><Sun className="size-3.5" />Claro</span> },
          { value: 'dark', label: <span className="flex items-center gap-1.5"><Moon className="size-3.5" />Oscuro</span> },
          { value: 'system', label: <span className="flex items-center gap-1.5"><Monitor className="size-3.5" />Según el sistema</span> },
        ]} />
        <Button icon={<Compass className="size-4" />} onClick={() => window.dispatchEvent(new Event('agromanager:tour'))}>Ver recorrido guiado</Button>
        <Button icon={<Keyboard className="size-4" />} onClick={() => window.dispatchEvent(new Event('agromanager:shortcuts'))}>Atajos de teclado</Button>
      </div>
    </Card>
  )
}

export function FiscalSection() {
  const { db, updateSettings, update } = useStore()
  const toast = useToast()
  const f = db.settings.fiscal ?? { ivaCondition: 'Responsable Inscripto' as const, ptoVta: 1, iibb: '', startDate: '' }
  const [form, setForm] = useState(f)
  const [status, setStatus] = useState<ArcaStatus | null>(null)
  const [err, setErr] = useState('')
  const [checking, setChecking] = useState(false)
  const [csr, setCsr] = useState('')
  const check = async (deep: boolean) => {
    setChecking(true); setErr('')
    try { setStatus(await arcaStatus(deep)) } catch (e) { setErr((e as Error).message) } finally { setChecking(false) }
  }
  useEffect(() => { check(false) }, [])
  const save = () => {
    if (!(form.ptoVta >= 1 && form.ptoVta <= 99998)) { toast({ tone: 'error', title: 'Punto de venta inválido' }); return }
    updateSettings({ fiscal: form })
    toast({ tone: 'success', title: 'Datos fiscales guardados' })
  }
  const genCsr = async () => {
    try {
      const r = await arcaCSR(db.settings.cuit, db.settings.companyName.replace(/\s*\(demo\)\s*/i, ''))
      setCsr(r.csr)
      const blob = new Blob([r.csr], { type: 'application/pkcs10' })
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'agromanager.csr'; a.click()
      toast({ tone: 'success', title: r.reused ? 'Se descargó el pedido existente' : 'Pedido de certificado generado', description: 'La clave privada quedó guardada sólo en el servidor (data/arca).' })
      check(false)
    } catch (e) { toast({ tone: 'error', title: 'No se pudo generar', description: (e as Error).message }) }
  }
  return (
    <Card id="facturacion" className="scroll-mt-20">
      <CardHeader title={<span className="flex items-center gap-2"><FileCheck2 className="size-4 text-muted" />Facturación electrónica (ARCA)</span>} subtitle="Datos del emisor y conexión con los web services de ARCA. Validá la configuración con tu contador." />
      <div className="px-5 pb-5 grid grid-cols-1 sm:grid-cols-4 gap-4">
        <Field label="Condición frente al IVA" className="sm:col-span-2">
          <Select value={form.ivaCondition} onChange={(e) => setForm({ ...form, ivaCondition: e.target.value as typeof form.ivaCondition })}>
            <option>Responsable Inscripto</option><option>Monotributo</option>
          </Select>
        </Field>
        <Field label="Punto de venta" hint="Tipo “Web Services” en ARCA."><NumberInput value={form.ptoVta} onChange={(x) => setForm({ ...form, ptoVta: Number(x) || 1 })} /></Field>
        <Field label="Inicio de actividades"><Input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></Field>
        <Field label="Ingresos brutos (N°)" className="sm:col-span-2"><Input value={form.iibb} onChange={(e) => setForm({ ...form, iibb: e.target.value })} placeholder="Ej.: 30-70000000-0 / Convenio multilateral" /></Field>
        <Field label="CUIT de la empresa" className="sm:col-span-2" hint="Se edita en la sección Empresa (arriba)."><Input value={db.settings.cuit} disabled /></Field>
        <div className="sm:col-span-4">
          <div className="text-[12.5px] font-medium text-ink-2 mb-1.5">Alícuota de IVA por producto</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {db.products.map((p) => (
              <label key={p.id} className="flex items-center justify-between gap-2 rounded-lg border border-line px-3 py-1.5 text-[13px]">
                <span className="truncate">{productLabel(p)}</span>
                <select value={p.ivaRate ?? 10.5} onChange={(e) => update('products', p.id, { ivaRate: Number(e.target.value) })} className="bg-transparent text-[12.5px] font-medium cursor-pointer">
                  {IVA_RATES.map((r) => <option key={r} value={r}>{String(r).replace('.', ',')} %</option>)}
                </select>
              </label>
            ))}
          </div>
          <p className="text-[11.5px] text-muted mt-1.5">Sugerido 10,5 % para frutas y hortalizas frescas. Confirmalo con tu contador.</p>
        </div>
      </div>
      <div className="px-5 py-3 border-t border-line bg-subtle flex justify-end"><Button variant="primary" onClick={save}>Guardar datos fiscales</Button></div>

      <div className="px-5 py-5 border-t border-line">
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <span className="text-[13.5px] font-semibold text-ink">Conexión con ARCA</span>
          {status && <Badge tone={status.env === 'produccion' ? 'positive' : status.ready ? 'info' : 'warning'} dot>{ENV_LABEL[status.env]}{status.ready ? '' : ' · incompleta'}</Badge>}
          {err && <Badge tone="negative" dot>Servidor no disponible</Badge>}
          <Button size="sm" className="ml-auto" disabled={checking} onClick={() => check(true)}>{checking ? 'Probando…' : 'Probar conexión'}</Button>
        </div>
        {err && <p className="text-[12.5px] text-negative mb-2">{err}</p>}
        {status && (
          <ul className="text-[12.5px] text-ink-2 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 mb-3">
            <li>CUIT configurado en el servidor: <b>{status.cuit ?? '—'}</b>{status.cuit && db.settings.cuit.replace(/\D/g, '') !== status.cuit && <span className="text-warning"> (no coincide con el de la empresa)</span>}</li>
            <li>Clave privada: <b>{status.hasKey ? 'cargada' : 'no'}</b> · Certificado: <b>{status.hasCert ? `vigente hasta ${status.cert?.validTo ?? '?'}` : 'no'}</b></li>
            {status.server && <li>Servidores de ARCA: {status.server.simulated ? 'modo simulación (no se consultan)' : `aplicación ${status.server.appServer}, base ${status.server.dbServer}, autenticación ${status.server.authServer}`}</li>}
            {status.serverError && <li className="text-negative sm:col-span-2">{status.serverError}</li>}
            {status.problems.map((p) => <li key={p} className="text-warning sm:col-span-2">{p}</li>)}
          </ul>
        )}
        <details className="group rounded-xl border border-line bg-subtle/60 px-4 py-3 text-[12.5px] text-ink-2">
          <summary className="cursor-pointer font-medium text-ink">Cómo habilitar la factura electrónica (paso a paso)</summary>
          <ol className="list-decimal pl-5 mt-3 flex flex-col gap-2 leading-relaxed">
            <li><b>Generá el pedido de certificado</b> con el botón de abajo. Se descarga <code>agromanager.csr</code>; la clave privada queda sólo en el servidor (<code>data/arca/private.key</code>).
              <div className="mt-2"><Button size="sm" icon={<KeyRound className="size-3.5" />} onClick={genCsr}>Generar pedido de certificado (CSR)</Button></div>
              {csr && <pre className="mt-2 max-h-28 overflow-auto rounded-lg bg-surface border border-line p-2 text-[10.5px]">{csr}</pre>}
            </li>
            <li><b>Para probar (homologación):</b> ingresá a ARCA con clave fiscal y adherí el servicio <i>“WSASS - Autogestión Certificados Homologación”</i>. Creá un certificado pegando el contenido del CSR, descargalo y guardalo como <code>data/arca/cert.crt</code>. En el mismo servicio, creá la autorización para el servicio <code>wsfe</code>.</li>
            <li><b>Para facturar de verdad (producción):</b> en <i>“Administración de Certificados Digitales”</i> agregá un alias, subí el CSR y descargá el certificado. Luego, en <i>“Administrador de Relaciones de Clave Fiscal”</i> creá una relación para el servicio <i>Facturación Electrónica</i> a favor de ese certificado. Dá de alta un punto de venta del tipo <i>Web Services</i>.</li>
            <li><b>Indicá el modo y el CUIT</b> en el archivo <code>.env</code> de la carpeta del proyecto: <code>ARCA_ENV=homologacion</code> (o <code>produccion</code>) y <code>ARCA_CUIT=30xxxxxxxxx</code>. Reiniciá la app.</li>
            <li><b>Tocá “Probar conexión”</b> y emití una factura de prueba desde <i>Facturación</i>.</li>
          </ol>
        </details>
      </div>
    </Card>
  )
}
