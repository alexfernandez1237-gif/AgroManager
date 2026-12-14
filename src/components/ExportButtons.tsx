import { useState } from 'react'
import { Download, FileSpreadsheet, FileText } from 'lucide-react'
import { useStore } from '@/data/store'
import { Button, MenuItem, Popover, useToast } from '@/components/ui'
import { DocModal } from '@/components/docs/DocModal'
import { useMedia } from '@/lib/media'
import { downloadXlsx, type XCell, type XType } from '@/lib/xlsx'
import { toXSheets, type ExportDoc } from '@/lib/exports'
import { date } from '@/lib/format'

/** Botones "Excel" y "PDF" para un documento de exportación. El documento se arma recién al tocar. */
export function ExportButtons({ build, size = 'sm', excel = 'Excel', pdf = 'PDF', only }: {
  build: () => ExportDoc | null; size?: 'sm' | 'md'; excel?: string; pdf?: string; only?: 'excel' | 'pdf'
}) {
  const { db } = useStore()
  const toast = useToast()
  const [doc, setDoc] = useState<ExportDoc | null>(null)
  const [menu, setMenu] = useState(false)
  // En el encabezado de una página, en el celular: un solo botón "Exportar" con las dos opciones.
  const both = !only, grouped = both && size === 'md'
  const hideOnPhone = grouped ? 'max-sm:hidden' : undefined
  const xlsx = () => {
    const d = build()
    if (!d) return
    try {
      downloadXlsx(d.fileName, toXSheets(db, d))
      toast({ tone: 'success', title: 'Planilla descargada', description: `${d.fileName}.xlsx` })
    } catch (e) {
      toast({ tone: 'error', title: 'No se pudo armar la planilla', description: (e as Error).message })
    }
  }
  return (
    <>
      {only !== 'pdf' && <Button size={size} className={hideOnPhone} icon={<FileSpreadsheet className="size-4" />} onClick={xlsx}>{excel}</Button>}
      {only !== 'excel' && <Button size={size} className={hideOnPhone} icon={<FileText className="size-4" />} onClick={() => setDoc(build())}>{pdf}</Button>}
      {grouped && (
        <span className="sm:hidden">
          <Popover open={menu} onClose={() => setMenu(false)} align="left"
            anchor={<Button size={size} icon={<Download className="size-4" />} aria-expanded={menu} aria-haspopup="menu" onClick={() => setMenu(!menu)}>Exportar</Button>}>
            <MenuItem icon={<FileSpreadsheet className="size-4" />} onClick={() => { setMenu(false); xlsx() }}>Planilla de Excel</MenuItem>
            <MenuItem icon={<FileText className="size-4" />} onClick={() => { setMenu(false); setDoc(build()) }}>PDF para imprimir</MenuItem>
          </Popover>
        </span>
      )}
      {doc && (
        <DocModal title={doc.title} description={doc.subtitle ?? 'Vista previa para imprimir o guardar como PDF'} fileName={doc.fileName} icon={<FileText />} onClose={() => setDoc(null)}
          extra={<Button icon={<FileSpreadsheet className="size-4" />} onClick={xlsx}>Bajar en Excel</Button>}>
          <ExportDocument doc={doc} />
        </DocModal>
      )}
    </>
  )
}

const fmtCell = (v: XCell, type: XType = 'text') => {
  if (v === null || v === undefined || v === '') return ''
  if (typeof v === 'number') {
    if (!isFinite(v)) return ''
    if (type === 'pct') return `${(v * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`
    if (type === 'dec') return v.toLocaleString('es-AR', { minimumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2, maximumFractionDigits: 2 })
    return Math.round(v).toLocaleString('es-AR')
  }
  if (type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return date(v)
  return v
}

/** Hoja imprimible con las tablas del documento (solo las columnas pensadas para el papel). */
export function ExportDocument({ doc }: { doc: ExportDoc }) {
  const { db } = useStore()
  const s = db.settings
  const logo = useMedia('logo', 'company')[0]
  return (
    <div className="doc-sheet mx-auto w-full max-w-[794px] text-[11px] leading-snug border border-[#d9d9d3] rounded-md overflow-hidden">
      <div className="flex items-start justify-between gap-6 px-5 py-4 border-b border-[#d9d9d3]">
        <div>
          {logo?.thumb && <img src={logo.thumb} alt="Logo" className="h-10 mb-1.5 object-contain" />}
          <div className="text-[15px] font-bold">{s.companyName}</div>
          <div className="text-[#5f645d]">{s.address}{s.cuit && <>{s.address ? ' · ' : ''}<span className="whitespace-nowrap">CUIT {s.cuit}</span></>}</div>
        </div>
        <div className="text-right">
          <div className="text-[16px] font-bold">{doc.title}</div>
          {doc.subtitle && <div className="text-[#5f645d]">{doc.subtitle}</div>}
          <div className="text-[#5f645d]">Generado el {date(doc.date)}</div>
        </div>
      </div>
      {doc.sheets.map((sh) => {
        const cols = sh.columns.map((c, i) => ({ ...c, i })).filter((c) => c.pdf !== false)
        const num = (t?: XType) => t && t !== 'text' && t !== 'date'
        return (
          <section key={sh.name} className="px-5 py-3 border-b border-[#ececE6] last:border-b-0 break-inside-avoid-page">
            <h3 className="text-[12.5px] font-bold mb-1">{sh.title}</h3>
            {sh.info && <div className="flex flex-wrap gap-x-5 gap-y-0.5 mb-1.5 text-[#3c403a]">{sh.info.map(([k, v]) => <span key={k}><b>{k}:</b> {v}</span>)}</div>}
            {sh.columns.length === 2 && sh.columns[0].label === 'Dato' ? (
              <div className="grid grid-cols-2 gap-x-6 gap-y-0.5">{sh.rows.map((r, n) => <div key={n}><b>{r[0]}:</b> {fmtCell(r[1])}</div>)}</div>
            ) : sh.rows.length ? (
              <table className="w-full border-collapse">
                <thead><tr className="bg-[#efefea]">{cols.map((c) => <th key={c.i} className={`px-1.5 py-1 font-semibold text-[10px] ${num(c.type) ? 'text-right' : 'text-left'}`}>{c.label}</th>)}</tr></thead>
                <tbody>
                  {sh.rows.map((r, n) => <tr key={n} className="border-b border-[#ececE6]">{cols.map((c) => { const v = fmtCell(r[c.i], c.type); return <td key={c.i} className={`px-1.5 py-[3px] align-top ${num(c.type) ? 'text-right tabular-nums whitespace-nowrap' : v.length <= 12 ? 'whitespace-nowrap' : ''}`}>{v}</td> })}</tr>)}
                  {sh.total && <tr className="border-t border-[#9a9a94] font-bold">{cols.map((c) => <td key={c.i} className={`px-1.5 py-1 ${num(c.type) ? 'text-right tabular-nums whitespace-nowrap' : ''}`}>{fmtCell(sh.total![c.i], c.type)}</td>)}</tr>}
                </tbody>
              </table>
            ) : <p className="text-[#5f645d]">Sin datos.</p>}
            {sh.note && <p className="mt-1.5 text-[10px] text-[#5f645d]">{sh.note}</p>}
          </section>
        )
      })}
    </div>
  )
}
