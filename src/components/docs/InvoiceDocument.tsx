import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { useStore } from '@/data/store'
import type { Invoice } from '@/data/types'
import { CBTE, COND_IVA_NAME, DOC_NAME, cbteNumber, qrUrl } from '@/lib/fiscal'
import { date, money2 } from '@/lib/format'
import { useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'

const m = (n: number) => money2(n).replace('$ ', '$ ')

/** Representación impresa del comprobante electrónico (formato ARCA). */
export function InvoiceDocument({ inv }: { inv: Invoice }) {
  const { db, idx } = useStore()
  const s = db.settings
  const fiscal = s.fiscal
  const client = idx.byId.client.get(inv.clientId)
  const c = CBTE[inv.cbteTipo]
  const logo = useMedia('logo', 'company')[0]
  const [qr, setQr] = useState('')
  useEffect(() => { QRCode.toDataURL(qrUrl(inv, s.cuit), { margin: 0, width: 220 }).then(setQr).catch(() => setQr('')) }, [inv, s.cuit])
  const isA = c.letra === 'A'
  const ivaTotal = inv.iva.reduce((t, x) => t + x.importe, 0)
  const watermark = inv.env === 'produccion' ? null : inv.env === 'homologacion' ? 'HOMOLOGACIÓN — SIN VALIDEZ FISCAL' : 'SIMULACIÓN — SIN VALIDEZ FISCAL'

  return (
    <div className="doc-sheet relative mx-auto w-full max-w-[794px] text-[12px] leading-snug border border-[#d9d9d3] rounded-md overflow-hidden">
      {watermark && <div className="pointer-events-none absolute inset-0 grid place-items-center"><span className="text-[42px] font-bold text-[#c8423b]/15 -rotate-[24deg] whitespace-nowrap select-none">{watermark}</span></div>}
      <div className="text-center text-[11px] font-semibold tracking-[0.2em] border-b border-[#d9d9d3] py-1">ORIGINAL</div>
      {/* Encabezado */}
      <div className="grid grid-cols-[1fr_auto_1fr] border-b border-[#d9d9d3]">
        <div className="p-4 pr-8">
          {logo?.thumb && <img src={logo.thumb} alt="Logo" className="h-12 mb-2 object-contain" />}
          <div className="text-[17px] font-bold">{s.companyName}</div>
          <div className="mt-1.5"><b>Domicilio comercial:</b> {s.address || '—'}</div>
          <div><b>Condición frente al IVA:</b> {fiscal?.ivaCondition === 'Monotributo' ? 'Responsable Monotributo' : 'IVA Responsable Inscripto'}</div>
        </div>
        <div className="flex flex-col items-center -mb-px">
          <div className="w-[70px] h-[64px] border-x border-b border-[#151714] grid place-items-center bg-white">
            <div className="text-center"><div className="text-[34px] font-bold leading-none">{c.letra}</div><div className="text-[9px] font-semibold mt-0.5">COD. {c.code}</div></div>
          </div>
          <div className="flex-1 w-px bg-[#d9d9d3]" />
        </div>
        <div className="p-4 pl-8">
          <div className="text-[20px] font-bold tracking-wide">{c.kind.toUpperCase()}</div>
          <div className="mt-1"><b>Punto de venta:</b> {String(inv.ptoVta).padStart(5, '0')} &nbsp; <b>Comp. Nro:</b> {String(inv.numero).padStart(8, '0')}</div>
          <div><b>Fecha de emisión:</b> {date(inv.fecha)}</div>
          <div className="mt-1.5"><b>CUIT:</b> {s.cuit}</div>
          <div><b>Ingresos brutos:</b> {fiscal?.iibb || '—'}</div>
          <div><b>Inicio de actividades:</b> {fiscal?.startDate ? date(fiscal.startDate) : '—'}</div>
        </div>
      </div>
      {/* Receptor */}
      <div className="grid grid-cols-2 gap-x-6 gap-y-0.5 px-4 py-3 border-b border-[#d9d9d3]">
        <div><b>{DOC_NAME[inv.docTipo] ?? 'Doc.'}:</b> {inv.docTipo === 99 ? '—' : client?.cuit || inv.docNro}</div>
        <div><b>Apellido y nombre / Razón social:</b> {client?.name ?? '—'}</div>
        <div><b>Condición frente al IVA:</b> {COND_IVA_NAME[inv.condIvaReceptor] ?? '—'}</div>
        <div><b>Domicilio:</b> {client?.city || '—'}</div>
        <div><b>Condición de venta:</b> Cuenta corriente</div>
        {inv.asoc && <div><b>Comprobante asociado:</b> {CBTE[inv.asoc.cbteTipo]?.kind} {CBTE[inv.asoc.cbteTipo]?.letra} {cbteNumber(inv.asoc.ptoVta, inv.asoc.numero)}</div>}
      </div>
      {/* Detalle */}
      <table className="w-full border-collapse">
        <thead>
          <tr className="bg-[#efefea] text-[11px]">
            <th className="text-left px-4 py-1.5 font-semibold">Producto / Servicio</th>
            <th className="text-right px-2 py-1.5 font-semibold">Cantidad</th>
            <th className="text-left px-2 py-1.5 font-semibold">U. medida</th>
            <th className="text-right px-2 py-1.5 font-semibold">Precio unit.</th>
            {isA && <th className="text-right px-2 py-1.5 font-semibold">Alícuota IVA</th>}
            <th className="text-right px-4 py-1.5 font-semibold">Subtotal</th>
          </tr>
        </thead>
        <tbody>
          {inv.items.map((it, i) => (
            <tr key={i} className="border-b border-[#ececE6]">
              <td className="px-4 py-1.5">{it.description}</td>
              <td className="text-right px-2 py-1.5 tabular">{it.qty.toLocaleString('es-AR')}</td>
              <td className="px-2 py-1.5">{it.unit}</td>
              <td className="text-right px-2 py-1.5 tabular">{m(it.price)}</td>
              {isA && <td className="text-right px-2 py-1.5">{String(it.ivaRate).replace('.', ',')} %</td>}
              <td className="text-right px-4 py-1.5 tabular">{m(it.qty * it.price)}</td>
            </tr>
          ))}
          {Array.from({ length: Math.max(0, 6 - inv.items.length) }).map((_, i) => <tr key={`e${i}`}><td colSpan={6} className="py-2.5" /></tr>)}
        </tbody>
      </table>
      {/* Totales */}
      <div className="flex justify-end border-t border-[#d9d9d3] px-4 py-3">
        <dl className="min-w-[280px] grid grid-cols-[1fr_auto] gap-x-6 gap-y-0.5">
          {isA && <><dt>Importe neto gravado:</dt><dd className="text-right tabular">{m(inv.neto)}</dd></>}
          {isA && inv.iva.map((x) => <div key={x.id} className="contents"><dt>IVA {String(x.rate).replace('.', ',')} %:</dt><dd className="text-right tabular">{m(x.importe)}</dd></div>)}
          <dt className="text-[14px] font-bold mt-1">Importe total:</dt><dd className="text-right text-[14px] font-bold tabular mt-1">{m(inv.total)}</dd>
          {c.letra === 'B' && <><dt className="text-[10.5px] text-[#5f645d] mt-1">Régimen de Transparencia Fiscal al Consumidor (Ley 27.743) — IVA contenido:</dt><dd className="text-right text-[10.5px] text-[#5f645d] tabular mt-1">{m(ivaTotal)}</dd></>}
        </dl>
      </div>
      {/* Pie: QR y CAE */}
      <div className="flex items-center gap-5 border-t border-[#d9d9d3] px-4 py-3">
        {qr ? <img src={qr} alt="Código QR del comprobante" className="w-[104px] h-[104px]" /> : <div className="w-[104px] h-[104px] bg-[#efefea]" />}
        <div className="flex-1">
          <div className="text-[14px] font-bold italic">ARCA</div>
          <div className="font-semibold">Comprobante autorizado</div>
          <div className="text-[10.5px] text-[#5f645d] mt-1">Esta agencia no se responsabiliza por los datos ingresados en el detalle de la operación.</div>
        </div>
        <div className={cn('text-right', watermark && 'text-[#c8423b]')}>
          <div><b>CAE N°:</b> {inv.cae}</div>
          <div><b>Fecha de vto. de CAE:</b> {date(inv.caeVto)}</div>
        </div>
      </div>
    </div>
  )
}
