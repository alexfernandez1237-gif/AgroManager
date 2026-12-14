/**
 * Mapa satelital de campos y lotes (Leaflet + imágenes Esri World Imagery).
 *
 * - Muestra cada lote con su contorno, coloreado por cultivo.
 * - Permite dibujar o corregir el contorno de un lote haciendo clic en el mapa.
 * - Permite ubicar un campo (centro) para que el mapa y el clima usen la posición real.
 * - Si no hay conexión con el servidor de imágenes, sigue funcionando sobre un fondo liso.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { Crosshair, Layers, MapPin, Pencil, Undo2, WifiOff, X } from 'lucide-react'
import { useStore } from '@/data/store'
import { fieldBox } from '@/data/normalize'
import type { Lot } from '@/data/types'
import { Button, Select, useToast } from '@/components/ui'
import { productLabel } from '@/data/selectors'
import { number } from '@/lib/format'
import { cn } from '@/lib/utils'

const CROP_COLORS: Record<string, string> = { 'p-val': '#2fb36f', 'p-mor': '#8f7cf0', 'p-zap': '#f2b01e' }
/** Para productos propios del usuario (sin color fijo): uno de la paleta según su orden. */
const CROP_PALETTE = ['#2fb36f', '#8f7cf0', '#f2b01e', '#3a8de0', '#e5604d', '#22b3b3', '#c56cd6', '#8aa83c']

/** Superficie (ha) de un polígono [lat, lng] por proyección local. */
export function polygonHa(pts: [number, number][]) {
  if (pts.length < 3) return 0
  const lat0 = pts.reduce((s, p) => s + p[0], 0) / pts.length
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180)
  const ky = 111_320
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const [y1, x1] = pts[i]
    const [y2, x2] = pts[(i + 1) % pts.length]
    a += x1 * kx * (y2 * ky) - x2 * kx * (y1 * ky)
  }
  return Math.abs(a) / 2 / 10_000
}

type Mode = { kind: 'view' } | { kind: 'draw'; lotId: string; pts: [number, number][] } | { kind: 'locate'; fieldId: string }

export default function FieldMap({ lots: rawLots, onLotClick, height = 420 }: { lots: Lot[]; onLotClick?: (id: string) => void; height?: number }) {
  const { db, idx, update, transact } = useStore()
  // Si la siembra no tiene contorno propio, se usa el del lote físico.
  const lots = useMemo(() => rawLots.map((l) => (l.coords || !l.plotId ? l : { ...l, coords: db.plots.find((p) => p.id === l.plotId)?.coords })), [rawLots, db.plots])
  const toast = useToast()
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layer = useRef<L.LayerGroup | null>(null)
  const drawLayer = useRef<L.LayerGroup | null>(null)
  const [offline, setOffline] = useState(false)
  const [labels, setLabels] = useState(true)
  const [mode, setMode] = useState<Mode>({ kind: 'view' })
  const modeRef = useRef(mode)
  modeRef.current = mode
  const fittedFor = useRef('')
  const [focus, setFocus] = useState<string>(() => db.fields.find((f) => lots.some((l) => l.fieldId === f.id && l.coords))?.id ?? 'all')

  // Crear el mapa una sola vez
  useEffect(() => {
    if (!el.current || map.current) return
    const m = L.map(el.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: false })
    let errors = 0
    const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19, attribution: 'Imágenes © Esri, Maxar, Earthstar Geographics',
    })
    sat.on('tileerror', () => { errors++; if (errors > 3) setOffline(true) })
    sat.on('tileload', () => setOffline(false))
    sat.addTo(m)
    const ref = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, opacity: 0.85 })
    ref.addTo(m)
    ;(m as unknown as { _refLayer: L.TileLayer })._refLayer = ref
    layer.current = L.layerGroup().addTo(m)
    drawLayer.current = L.layerGroup().addTo(m)
    m.on('click', (e: L.LeafletMouseEvent) => {
      const md = modeRef.current
      if (md.kind === 'draw') setMode({ ...md, pts: [...md.pts, [e.latlng.lat, e.latlng.lng]] })
      if (md.kind === 'locate') {
        update('fields', md.fieldId, { center: [Number(e.latlng.lat.toFixed(5)), Number(e.latlng.lng.toFixed(5))] })
        toast({ tone: 'success', title: 'Campo ubicado', description: 'Podés dibujar el contorno de cada lote sobre la imagen.' })
        setMode({ kind: 'view' })
      }
    })
    m.setView([db.settings.location?.lat ?? -39.5, db.settings.location?.lng ?? -62.68], 11)
    map.current = m
    const ro = new ResizeObserver(() => { m.invalidateSize(); fittedFor.current = '' })
    ro.observe(el.current)
    return () => { ro.disconnect(); m.remove(); map.current = null; fittedFor.current = '' }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const m = map.current as unknown as { _refLayer?: L.TileLayer } & L.Map
    if (!m?._refLayer) return
    if (labels) m._refLayer.addTo(m)
    else m._refLayer.remove()
  }, [labels])

  // Dibujar campos y lotes
  const shown = useMemo(() => lots.filter((l) => l.coords && l.coords.length >= 3), [lots])
  useEffect(() => {
    const g = layer.current
    const m = map.current
    if (!g || !m) return
    g.clearLayers()
    const bounds = L.latLngBounds([])
    for (const f of db.fields) {
      const b = fieldBox(f)
      if (!b) continue
      const rect = L.rectangle([[b.s, b.w], [b.n, b.e]], { color: '#ffffff', weight: 1.5, dashArray: '5 5', fill: false, interactive: false })
      rect.addTo(g)
      L.tooltip({ permanent: true, direction: 'top', className: 'agm-field-label', offset: [0, -4] }).setLatLng([b.n, (b.w + b.e) / 2]).setContent(f.name).addTo(g)
      bounds.extend(rect.getBounds())
    }
    for (const l of shown) {
      const color = CROP_COLORS[l.productId] ?? CROP_PALETTE[Math.max(0, db.products.findIndex((p) => p.id === l.productId)) % CROP_PALETTE.length]
      const poly = L.polygon(l.coords!, { color, weight: 2, fillColor: color, fillOpacity: 0.32 })
      const fieldName = idx.byId.field.get(l.fieldId)?.name ?? ''
      poly.bindTooltip(`<b>${fieldName} · ${l.name}</b><br/>${productLabel(idx.byId.product.get(l.productId))} · ${number(l.hectares)} ha<br/>${l.status}`, { sticky: true, className: 'agm-tip' })
      poly.on('click', (e) => { if (modeRef.current.kind === 'view') { L.DomEvent.stopPropagation(e); onLotClick?.(l.id) } })
      poly.on('mouseover', () => poly.setStyle({ fillOpacity: 0.55, weight: 3 }))
      poly.on('mouseout', () => poly.setStyle({ fillOpacity: 0.32, weight: 2 }))
      poly.addTo(g)
      bounds.extend(poly.getBounds())
    }
    const key = focus + shown.map((l) => l.id).join(',') + db.fields.map((f) => f.center?.join()).join()
    let target = bounds
    if (focus !== 'all') {
      const f = db.fields.find((x) => x.id === focus)
      const b = f && fieldBox(f)
      if (b) target = L.latLngBounds([[b.s, b.w], [b.n, b.e]])
    }
    if (target.isValid() && fittedFor.current !== key) {
      m.invalidateSize()
      m.fitBounds(target, { padding: [40, 40], maxZoom: 16 })
      fittedFor.current = key
    }
  }, [shown, db.fields, db.products, idx, onLotClick, focus])

  // Capa de dibujo
  useEffect(() => {
    const g = drawLayer.current
    if (!g) return
    g.clearLayers()
    if (mode.kind !== 'draw' || !mode.pts.length) return
    L.polygon(mode.pts, { color: '#ffffff', weight: 2, dashArray: '4 4', fillOpacity: 0.15 }).addTo(g)
    for (const p of mode.pts) L.circleMarker(p, { radius: 4, color: '#fff', weight: 2, fillColor: '#1f8a5b', fillOpacity: 1 }).addTo(g)
  }, [mode])

  useEffect(() => {
    if (el.current) el.current.style.cursor = mode.kind === 'view' ? '' : 'crosshair'
  }, [mode.kind])

  const lotOptions = lots
  const drawLot = mode.kind === 'draw' ? db.lots.find((l) => l.id === mode.lotId) : undefined
  const drawHa = mode.kind === 'draw' ? polygonHa(mode.pts) : 0

  const saveDraw = (useArea: boolean) => {
    if (mode.kind !== 'draw' || mode.pts.length < 3) { toast({ tone: 'error', title: 'Marcá al menos 3 puntos' }); return }
    transact((d) => {
      const l = d.lots.find((x) => x.id === mode.lotId)!
      l.coords = mode.pts.map(([a, b]) => [Number(a.toFixed(6)), Number(b.toFixed(6))])
      if (useArea) l.hectares = Math.round(drawHa * 10) / 10
      const plot = d.plots.find((p) => p.id === l.plotId)
      if (plot) { plot.coords = l.coords; if (useArea) plot.hectares = l.hectares }
    })
    toast({ tone: 'success', title: 'Contorno guardado', description: `${drawLot?.name} · ${number(drawHa)} ha medidas en el mapa` })
    setMode({ kind: 'view' })
  }

  return (
    <div className="relative isolate rounded-2xl overflow-hidden border border-line/80 shadow-card bg-[#1d241f]" style={{ height }}>
      <div ref={el} className="absolute inset-0" />

      {/* Barra de herramientas */}
      <div className="absolute top-3 right-3 left-14 sm:left-auto z-[500] flex flex-col items-end gap-2">
        {mode.kind === 'view' && (
          <div className="flex gap-1.5 bg-surface/95 backdrop-blur rounded-xl p-1 shadow-pop w-full sm:w-auto [&>div]:flex-1 [&>div]:min-w-0 sm:[&>div]:flex-none">
            <Select aria-label="Dibujar contorno" value="" onChange={(e) => e.target.value && setMode({ kind: 'draw', lotId: e.target.value, pts: [] })} placeholder="Dibujar contorno de…" className="h-8 text-[12.5px] w-full sm:w-[200px]">
              {lotOptions.map((l) => <option key={l.id} value={l.id}>{idx.byId.field.get(l.fieldId)?.name} · {l.name}</option>)}
            </Select>
            <Select aria-label="Ubicar campo" value="" onChange={(e) => e.target.value && setMode({ kind: 'locate', fieldId: e.target.value })} placeholder="Ubicar campo…" className="h-8 text-[12.5px] w-full sm:w-[150px]">
              {db.fields.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </Select>
            <button onClick={() => setLabels(!labels)} title="Mostrar/ocultar nombres de lugares" className={cn('h-8 w-8 shrink-0 grid place-items-center rounded-xl cursor-pointer', labels ? 'bg-brand-50 text-brand-700' : 'text-muted hover:bg-ink/[0.05]')}><Layers className="size-4" /></button>
          </div>
        )}
      </div>

      {mode.kind === 'view' && (
        <div className="absolute bottom-8 right-3 z-[500] flex flex-wrap justify-end gap-1 bg-surface/95 backdrop-blur rounded-xl p-1 shadow-pop max-w-[calc(100%-24px)]">
          {[...db.fields.filter((f) => f.center).map((f) => ({ id: f.id, label: f.name })), { id: 'all', label: 'Todos' }].map((x) => (
            <button key={x.id} onClick={() => { fittedFor.current = ''; setFocus(x.id) }} className={cn('h-7 px-2.5 rounded-xl text-[12px] font-medium cursor-pointer', focus === x.id ? 'bg-brand-600 text-on-brand' : 'text-ink-2 hover:bg-ink/[0.05]')}>{x.label}</button>
          ))}
        </div>
      )}
      {mode.kind === 'draw' && (
        <div className="absolute top-3 left-14 right-3 z-[500] flex flex-wrap items-center gap-2 bg-surface/95 backdrop-blur rounded-xl px-3 py-2 shadow-pop">
          <Pencil className="size-4 text-brand-700" />
          <span className="text-[12.5px] text-ink-2 flex-1 min-w-[180px]">
            Contorno de <b>{idx.byId.field.get(drawLot?.fieldId ?? '')?.name} · {drawLot?.name}</b>: hacé clic en cada esquina del lote.
            {mode.pts.length >= 3 && <> Medido: <b className="tabular">{number(drawHa)} ha</b> (registrado: {number(drawLot?.hectares ?? 0)} ha).</>}
          </span>
          <Button size="sm" variant="ghost" icon={<Undo2 className="size-3.5" />} disabled={!mode.pts.length} onClick={() => setMode({ ...mode, pts: mode.pts.slice(0, -1) })}>Punto</Button>
          <Button size="sm" icon={<X className="size-3.5" />} onClick={() => setMode({ kind: 'view' })}>Cancelar</Button>
          {mode.pts.length >= 3 && Math.abs(drawHa - (drawLot?.hectares ?? 0)) > 0.2 && <Button size="sm" onClick={() => saveDraw(true)}>Guardar y usar {number(drawHa)} ha</Button>}
          <Button size="sm" variant="primary" disabled={mode.pts.length < 3} onClick={() => saveDraw(false)}>Guardar contorno</Button>
        </div>
      )}
      {mode.kind === 'locate' && (
        <div className="absolute top-3 left-14 right-3 z-[500] flex items-center gap-2 bg-surface/95 backdrop-blur rounded-xl px-3 py-2 shadow-pop">
          <Crosshair className="size-4 text-brand-700" />
          <span className="text-[12.5px] text-ink-2 flex-1">Hacé clic en el centro de <b>{idx.byId.field.get(mode.fieldId)?.name}</b>.</span>
          <Button size="sm" onClick={() => setMode({ kind: 'view' })}>Cancelar</Button>
        </div>
      )}

      {offline && (
        <div className="absolute bottom-3 left-3 z-[500] flex items-center gap-2 bg-surface/95 backdrop-blur rounded-xl px-2.5 py-1.5 text-[12px] text-ink-2 shadow-pop">
          <WifiOff className="size-3.5 text-warning" /> Sin conexión al mapa satelital: se muestran sólo los contornos.
        </div>
      )}
      {!shown.length && mode.kind === 'view' && (
        <div className="absolute inset-x-0 bottom-3 z-[500] flex justify-center">
          <div className="flex items-center gap-2 bg-surface/95 backdrop-blur rounded-xl px-3 py-2 text-[12.5px] text-ink-2 shadow-pop"><MapPin className="size-4 text-brand-700" />Ningún lote tiene contorno todavía. Usá “Dibujar contorno de…”.</div>
        </div>
      )}
    </div>
  )
}
