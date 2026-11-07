/** Secciones de configuración para adaptar AgroManager a cada establecimiento. */
import { useState } from 'react'
import { Compass, Keyboard, LocateFixed, MapPin, Monitor, Moon, Plus, Sun, Tag, Trash2 } from 'lucide-react'
import { useStore } from '@/data/store'
import { Button, Card, CardHeader, Field, Input, NumberInput, Select, Tabs, useToast } from '@/components/ui'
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
