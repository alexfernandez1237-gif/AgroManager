import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, FileCheck2, Plus, ShieldAlert, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import type { Invoice, InvoiceItem } from '@/data/types'
import { productLabel } from '@/data/selectors'
import { Badge, Button, Checkbox, Field, Input, Modal, NumberInput, Select, useToast } from '@/components/ui'
import { CBTE, COND_IVA_ID, IVA_RATES, NC_FOR, computeTotals, invoiceTypeFor, receptorDoc, cbteNumber } from '@/lib/fiscal'
import { arcaFacturar, arcaStatus, ENV_LABEL, type ArcaStatus } from '@/lib/arca'
import { money2, todayISO } from '@/lib/format'
import { cn, uid } from '@/lib/utils'
import { SummaryBox } from './shared'

/** Emisión de factura o nota de crédito electrónica (ARCA). */
export function InvoiceForm({ saleId, creditFor, onClose }: { saleId?: string; creditFor?: string; onClose: () => void }) {
  const { db, idx, transact } = useStore()
  const { open } = useUI()
  const toast = useToast()
  const fiscal = db.settings.fiscal!
  const original = creditFor ? db.invoices.find((i) => i.id === creditFor) : undefined
  const invoicedSales = new Set(db.invoices.filter((i) => i.saleId && CBTE[i.cbteTipo]?.kind === 'Factura').map((i) => i.saleId))
  const candidates = db.sales.filter((s) => s.status !== 'Anulada' && !invoicedSales.has(s.id)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 60)

  const itemsFromSale = (sid: string): InvoiceItem[] => {
    const s = db.sales.find((x) => x.id === sid)
    if (!s) return []
    const p = idx.byId.product.get(s.productId)
    return [{ description: `${productLabel(p)} — venta ${s.number}`, qty: s.kg, unit: 'kg', price: s.pricePerKg, ivaRate: p?.ivaRate ?? 10.5 }]
  }

  const [sale, setSale] = useState(saleId ?? '')
  const [clientId, setClientId] = useState(original?.clientId ?? db.sales.find((s) => s.id === saleId)?.clientId ?? '')
  const [fecha, setFecha] = useState(todayISO())
  const [items, setItems] = useState<InvoiceItem[]>(original ? original.items.map((i) => ({ ...i })) : saleId ? itemsFromSale(saleId) : [{ description: '', qty: 1, unit: 'kg', price: 0, ivaRate: 10.5 }])
  const [withIva, setWithIva] = useState(false)
  const client = idx.byId.client.get(clientId)
  const autoTipo = original ? NC_FOR[original.cbteTipo] : invoiceTypeFor(fiscal.ivaCondition, client?.ivaCondition)
  const [tipoOverride, setTipoOverride] = useState<number | null>(null)
  const cbteTipo = tipoOverride ?? autoTipo
  const totals = useMemo(() => computeTotals(items, cbteTipo, withIva), [items, cbteTipo, withIva])
  const [status, setStatus] = useState<ArcaStatus | null>(null)
  const [statusErr, setStatusErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  useEffect(() => { arcaStatus().then(setStatus).catch((e: Error) => setStatusErr(e.message)) }, [])

  const pickSale = (sid: string) => {
    setSale(sid)
    if (!sid) return
    const s = db.sales.find((x) => x.id === sid)
    if (s) { setClientId(s.clientId); setItems(itemsFromSale(sid)); setTipoOverride(null) }
  }
  const setItem = (i: number, patch: Partial<InvoiceItem>) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)))

  const emit = async () => {
    const errs: string[] = []
    if (!client) errs.push('Elegí el cliente.')
    if (!items.length || items.some((i) => !i.description.trim() || !(i.qty > 0) || !(i.price > 0))) errs.push('Completá descripción, cantidad y precio de cada ítem.')
    if (!db.settings.cuit.replace(/\D/g, '')) errs.push('Falta el CUIT de la empresa en Configuración general.')
    const doc = receptorDoc(client)
    if (CBTE[cbteTipo].letra === 'A' && doc.docTipo !== 80) errs.push('La factura A requiere que el cliente tenga CUIT cargado.')
    if (errs.length) { setErrors(errs); return }
    setErrors([])
    setBusy(true)
    try {
      const condIva = client?.ivaCondition ? COND_IVA_ID[client.ivaCondition] : 5
      const res = await arcaFacturar({
        cbteTipo, ptoVta: fiscal.ptoVta, concepto: 1, docTipo: doc.docTipo, docNro: doc.docNro, condIvaReceptor: condIva, fecha,
        neto: totals.neto, iva: totals.iva.map((x) => ({ id: x.id, base: x.base, importe: x.importe })), total: totals.total,
        asoc: original ? { tipo: original.cbteTipo, ptoVta: original.ptoVta, nro: original.numero, fecha: original.fecha } : undefined,
      }, Math.max(0, ...db.invoices.filter((i) => i.env === 'simulacion' && i.ptoVta === fiscal.ptoVta && i.cbteTipo === cbteTipo).map((i) => i.numero)))
      if (res.resultado !== 'A' || !res.cae || !res.numero) {
        setErrors([...res.errores, ...res.observaciones].length ? [...res.errores, ...res.observaciones] : ['ARCA rechazó el comprobante.'])
        toast({ tone: 'error', title: 'ARCA rechazó el comprobante', description: 'Revisá los motivos en el formulario.' })
        return
      }
      const inv: Invoice = {
        id: uid('fc-'), cbteTipo, ptoVta: fiscal.ptoVta, numero: res.numero, fecha, clientId, docTipo: doc.docTipo, docNro: doc.docNro, condIvaReceptor: condIva,
        items, neto: totals.neto, iva: totals.iva, total: totals.total, cae: res.cae, caeVto: res.caeVto ?? fecha, env: res.env,
        saleId: sale || original?.saleId || undefined, observaciones: res.observaciones, createdAt: new Date().toISOString(),
        asoc: original ? { cbteTipo: original.cbteTipo, ptoVta: original.ptoVta, numero: original.numero, fecha: original.fecha, invoiceId: original.id } : undefined,
      }
      transact((d) => { d.invoices.push(inv) })
      toast({ tone: 'success', title: `${CBTE[cbteTipo].kind} ${CBTE[cbteTipo].letra} ${cbteNumber(inv.ptoVta, inv.numero)} autorizada`, description: `CAE ${inv.cae}${res.env !== 'produccion' ? ' · sin validez fiscal' : ''}` })
      onClose()
      setTimeout(() => open({ kind: 'view-invoice', id: inv.id }), 50)
    } catch (e) {
      setErrors([(e as Error).message])
    } finally {
      setBusy(false)
    }
  }

  const c = CBTE[cbteTipo]
  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      icon={<FileCheck2 className="size-4.5" />}
      title={original ? `Nota de crédito sobre ${CBTE[original.cbteTipo].kind} ${CBTE[original.cbteTipo].letra} ${cbteNumber(original.ptoVta, original.numero)}` : 'Nueva factura electrónica'}
      description="Se solicita el CAE a ARCA. Una vez autorizado, el comprobante no se puede modificar: se corrige con una nota de crédito."
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" disabled={busy || !status?.ready} onClick={emit}>{busy ? 'Solicitando CAE…' : `Emitir ${c.kind.toLowerCase()} ${c.letra}`}</Button></>}
    >
      {/* Estado de la conexión */}
      {statusErr ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl bg-negative-soft text-negative px-3 py-2.5 text-[12.5px]"><ShieldAlert className="size-4 shrink-0 mt-px" />{statusErr}</div>
      ) : status && !status.ready ? (
        <div className="mb-4 rounded-xl bg-warning-soft text-warning px-3 py-2.5 text-[12.5px]"><b>Falta configurar la facturación ({ENV_LABEL[status.env]}).</b> {status.problems.join(' ')} <Link to="/config/general#facturacion" onClick={onClose} className="underline">Ver configuración</Link></div>
      ) : status && status.env !== 'produccion' ? (
        <div className="mb-4 flex items-center gap-2 rounded-xl bg-info-soft text-info px-3 py-2 text-[12.5px]"><AlertTriangle className="size-4 shrink-0" /><span><b>{ENV_LABEL[status.env]}</b>: el comprobante no tiene validez fiscal.</span></div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-6">
        <div className="flex flex-col gap-4 min-w-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {!original && (
              <Field label="Desde una venta (opcional)" className="sm:col-span-2" hint="Completa cliente, producto, kilos y precio automáticamente.">
                <Select value={sale} onChange={(e) => pickSale(e.target.value)} placeholder="Factura manual">
                  {candidates.map((s) => <option key={s.id} value={s.id}>{s.number} · {idx.byId.client.get(s.clientId)?.name} · {s.kg.toLocaleString('es-AR')} kg · {money2(s.kg * s.pricePerKg)}</option>)}
                </Select>
              </Field>
            )}
            <Field label="Cliente" required>
              <Select value={clientId} disabled={!!original} onChange={(e) => { setClientId(e.target.value); setTipoOverride(null) }} placeholder="Seleccioná un cliente">
                {db.clients.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>
            <Field label="Fecha de emisión" hint="ARCA admite hasta 5 días antes o después para productos."><Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} /></Field>
            {client && (
              <div className="sm:col-span-2 flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
                <span>Cliente: <b className="text-ink">{client.ivaCondition ?? 'Condición IVA sin cargar (se toma Consumidor Final)'}</b></span>
                <span>· {receptorDoc(client).docTipo === 80 ? `CUIT ${client.cuit}` : 'sin CUIT'}</span>
                {!original && (
                  <span className="flex items-center gap-1.5">· Comprobante:
                    <select aria-label="Tipo de comprobante" value={cbteTipo} onChange={(e) => setTipoOverride(Number(e.target.value))} className="rounded-full bg-brand-50 text-brand-800 font-semibold px-2 py-0.5 cursor-pointer">
                      {[1, 6, 11].map((t) => <option key={t} value={t}>Factura {CBTE[t].letra}</option>)}
                    </select>
                    {tipoOverride !== null && tipoOverride !== autoTipo && <Badge tone="warning">Sugerido: {CBTE[autoTipo].letra}</Badge>}
                  </span>
                )}
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="text-[13px] font-semibold text-ink">Detalle</div>
              <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setItems((xs) => [...xs, { description: '', qty: 1, unit: 'kg', price: 0, ivaRate: 10.5 }])}>Agregar ítem</Button>
            </div>
            <div className="flex flex-col gap-2">
              {items.map((it, i) => (
                <div key={i} className="grid grid-cols-2 sm:grid-cols-[1fr_96px_70px_120px_86px_32px] gap-2 items-end rounded-xl border border-line p-2.5">
                  <Field label={i === 0 ? 'Descripción' : undefined} className="col-span-2 sm:col-span-1"><Input value={it.description} onChange={(e) => setItem(i, { description: e.target.value })} placeholder="Ej.: Cebolla valenciana calibre 3" /></Field>
                  <Field label={i === 0 ? 'Cantidad' : undefined}><NumberInput value={it.qty} onChange={(x) => setItem(i, { qty: Number(x) || 0 })} /></Field>
                  <Field label={i === 0 ? 'Unidad' : undefined}><Select value={it.unit} onChange={(e) => setItem(i, { unit: e.target.value })}><option>kg</option><option>tn</option><option>unidad</option><option>bolsa</option><option>servicio</option></Select></Field>
                  <Field label={i === 0 ? (withIva ? 'Precio c/IVA' : 'Precio s/IVA') : undefined}><NumberInput value={it.price} onChange={(x) => setItem(i, { price: Number(x) || 0 })} prefix="$" /></Field>
                  <Field label={i === 0 ? 'IVA' : undefined}><Select value={it.ivaRate} disabled={c.letra === 'C'} onChange={(e) => setItem(i, { ivaRate: Number(e.target.value) })}>{IVA_RATES.map((r) => <option key={r} value={r}>{String(r).replace('.', ',')} %</option>)}</Select></Field>
                  <Button size="icon-sm" variant="ghost" aria-label="Quitar ítem" disabled={items.length === 1} onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))}><Trash2 className="size-3.5" /></Button>
                </div>
              ))}
            </div>
            {c.letra !== 'C' && <div className="mt-3"><Checkbox checked={withIva} onChange={setWithIva} label="Los precios ya incluyen IVA" description="Se calcula el neto dividiendo por (1 + alícuota)." /></div>}
          </div>

          {errors.length > 0 && (
            <div className="rounded-xl border border-negative/30 bg-negative-soft/50 px-3 py-2.5 text-[12.5px] text-negative">
              <div className="font-semibold mb-1">No se pudo emitir:</div>
              <ul className="list-disc pl-5 flex flex-col gap-0.5">{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </div>
          )}
        </div>

        <div className="lg:sticky lg:top-0 self-start flex flex-col gap-3">
          <div className="rounded-2xl border border-line p-4 text-center">
            <div className={cn('mx-auto size-14 rounded-xl border-2 border-ink grid place-items-center')}><span className="text-[28px] font-bold leading-none">{c.letra}</span></div>
            <div className="text-[13px] font-semibold mt-2">{c.kind} {c.letra}</div>
            <div className="text-[11.5px] text-muted">Punto de venta {String(fiscal.ptoVta).padStart(5, '0')} · cód. {c.code}</div>
          </div>
          <SummaryBox rows={[
            ...(c.letra === 'C' ? [] : [{ label: 'Neto gravado', value: money2(totals.neto) }, ...totals.iva.map((x) => ({ label: `IVA ${String(x.rate).replace('.', ',')} %`, value: money2(x.importe) }))]),
            { label: 'Total', value: money2(totals.total), strong: true },
          ]} />
          <p className="text-[11.5px] text-faint">Las alícuotas y el tipo de comprobante son sugerencias: validalos con tu contador.</p>
        </div>
      </div>
    </Modal>
  )
}
