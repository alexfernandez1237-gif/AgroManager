import { useMemo, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, FileSpreadsheet, FileText, MessageCircle, Printer, Table2 } from 'lucide-react'
import { ExportCenter } from '@/components/ExportCenter'
import { useStore } from '@/data/store'
import { useSearchParams } from 'react-router-dom'
import { Button, Card, Field, Input, PageHeader, Tabs } from '@/components/ui'
import { ReportTables } from '@/components/ReportTables'
import { buildReport, dueWhat, pctDelta, REPORT_KINDS, reportText, type Report, type ReportKind } from '@/lib/report'
import { printDocument, shareWhatsApp } from '@/lib/print'
import { date, deltaText, kg, todayISO, plural } from '@/lib/format'
import { formatMoney } from '@/lib/currency'
import type { Currency } from '@/data/types'

/**
 * Reportes de la empresa por día, semana, mes o año: un resumen claro para mandar por
 * WhatsApp o como PDF, y las tablas detalladas para exportar.
 */
export function Reportes() {
  const { db, today, updateSettings } = useStore()
  const [kind, setKind] = useState<ReportKind>(() => { try { return (localStorage.getItem('agromanager:report-kind') as ReportKind) || 'semana' } catch { return 'semana' } })
  const [offset, setOffset] = useState(0)
  const [params] = useSearchParams()
  const [view, setView] = useState<'reporte' | 'tablas' | 'planillas'>(() => (params.get('vista') === 'planillas' ? 'planillas' : 'reporte'))
  const [currency, setCurrency] = useState<Currency>('ARS')
  const report = useMemo(() => buildReport(db, kind, offset, today, currency), [db, kind, offset, today, currency])
  const noRates = currency === 'USD' && !db.fxRates.length
  const phone = db.settings.reportPhone ?? ''
  const pick = (k: ReportKind) => { setKind(k); setOffset(0); try { localStorage.setItem('agromanager:report-kind', k) } catch { /* noop */ } }

  return (
    <div>
      <PageHeader eyebrow={<><FileText className="size-3.5" /> Reportes</>} title="Reportes de la empresa"
        description="Elegí el período y mandá el reporte por WhatsApp o guardalo como PDF. En «Excel y PDF» están las planillas de campaña, cuentas corrientes, stock, ventas y trazabilidad." />

      <Card className="mb-5 p-4 flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <Tabs value={kind} onChange={pick} items={REPORT_KINDS.map((k) => ({ value: k.value, label: k.label }))} />
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon-sm" aria-label="Período anterior" onClick={() => setOffset(offset + 1)}><ChevronLeft className="size-4" /></Button>
            <span className="text-[14px] font-medium text-ink min-w-[200px] text-center">{report.range.label}</span>
            <Button variant="ghost" size="icon-sm" aria-label="Período siguiente" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 1))}><ChevronRight className="size-4" /></Button>
          </div>
          {offset > 0 && <Button size="sm" variant="ghost" onClick={() => setOffset(0)}>Volver al actual</Button>}
          <Tabs className="sm:ml-auto" value={currency} onChange={setCurrency} items={[{ value: 'ARS', label: 'Pesos' }, { value: 'USD', label: 'Dólares' }]} />
          {noRates && <span className="text-[12px] text-warning w-full">Para ver el reporte en dólares cargá los tipos de cambio en Configuración → Unidades y monedas.</span>}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="WhatsApp de quien recibe el reporte" hint="Con código de área, sin 0 ni 15. Ej.: 2235551234" className="w-full sm:w-72">
            <Input inputMode="tel" value={phone} onChange={(e) => updateSettings({ reportPhone: e.target.value })} placeholder="2235551234" />
          </Field>
          <Button variant="primary" icon={<MessageCircle className="size-4" />} onClick={() => shareWhatsApp(reportText(report, db.settings.companyName), phone)}>Enviar por WhatsApp</Button>
          <Button icon={<Printer className="size-4" />} onClick={() => { setView('reporte'); setTimeout(() => printDocument(`${report.title} ${report.range.label}`), 50) }}>PDF / Imprimir</Button>
        </div>
      </Card>

      <Tabs className="mb-4" value={view} onChange={setView} items={[
        { value: 'reporte', label: <span className="flex items-center gap-1.5"><FileText className="size-3.5" />Reporte</span> },
        { value: 'tablas', label: <span className="flex items-center gap-1.5"><Table2 className="size-3.5" />Tablas</span> },
        { value: 'planillas', label: <span className="flex items-center gap-1.5"><FileSpreadsheet className="size-3.5" />Excel y PDF</span> },
      ]} />
      {view === 'reporte' ? (
        <div className="print-target"><ReportDocument r={report} /></div>
      ) : view === 'planillas' ? (
        <ExportCenter />
      ) : (
        <ReportTables current={report.range} label={report.range.label} />
      )}
    </div>
  )
}

// ───────────────────────── Documento (blanco, para imprimir o PDF) ─────────────────────────
const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="break-inside-avoid">
    <h3 className="text-[14px] font-bold text-[#1f4a18] border-b border-[#d9d9d3] pb-1 mb-2">{title}</h3>
    {children}
  </section>
)
const Row = ({ l, r, strong, tone }: { l: ReactNode; r: ReactNode; strong?: boolean; tone?: 'pos' | 'neg' }) => (
  <div className={`flex justify-between gap-3 py-[3px] ${strong ? 'font-semibold' : ''}`}>
    <span>{l}</span><span className={`tabular whitespace-nowrap ${tone === 'pos' ? 'text-[#0b7a50]' : tone === 'neg' ? 'text-[#b3261e]' : ''}`}>{r}</span>
  </div>
)
function Delta({ a, b, inverse }: { a: number; b: number; inverse?: boolean }) {
  const d = pctDelta(a, b)
  if (d === null) return null
  const good = inverse ? d <= 0 : d >= 0
  return <span className={`text-[11px] font-medium ${good ? 'text-[#0b7a50]' : 'text-[#b3261e]'}`}>{d >= 0 ? '▲' : '▼'} {deltaText(Math.round(d))}</span>
}

function ReportDocument({ r }: { r: Report }) {
  const { db } = useStore()
  const fm = (n: number) => formatMoney(n, r.currency)
  const big = [
    { l: 'Plata en caja y bancos', v: fm(r.cash), sub: `al ${date(r.range.to)}` },
    { l: 'Entró', v: fm(r.income), d: <Delta a={r.income} b={r.incomePrev} /> },
    { l: 'Salió', v: fm(r.expense), d: <Delta a={r.expense} b={r.expensePrev} inverse /> },
    { l: r.result >= 0 ? 'Ganancia del período' : 'Pérdida del período', v: fm(Math.abs(r.result)), tone: r.result >= 0 ? 'text-[#0b7a50]' : 'text-[#b3261e]', sub: 'ventas − compras − gastos' },
  ]
  return (
    <div className="doc-sheet mx-auto w-full max-w-[794px] bg-white text-[#151714] text-[12.5px] leading-snug rounded-md border border-[#d9d9d3] p-6 sm:p-8 flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-2 border-b-2 border-[#151714] pb-3">
        <div>
          <h2 className="text-[20px] font-bold">{db.settings.companyName}</h2>
          <div className="text-[15px] font-semibold text-[#1f4a18]">{r.title} · {r.range.label}{r.range.partial ? ' (hasta hoy)' : ''}</div>
        </div>
        <div className="text-[11px] text-[#5f645d] sm:text-right">Emitido el {date(todayISO())}<br />Comparado con {r.prevLabel}{r.currency === 'USD' && <><br />En dólares, al tipo de cambio de cada fecha</>}</div>
      </header>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {big.map((b) => (
          <div key={b.l} className="rounded-xl border border-[#d9d9d3] p-3">
            <div className="text-[11px] text-[#5f645d]">{b.l}</div>
            <div className={`text-[15px] sm:text-[17px] font-bold tabular whitespace-nowrap ${b.tone ?? ''}`}>{b.v}</div>
            <div className="text-[11px] text-[#5f645d]">{b.d ?? b.sub}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
        <Section title="Ventas">
          <Row l={`${plural(r.sales.count, 'venta', 'ventas')}`} r={fm(r.sales.amount)} strong />
          <Row l="Kilos vendidos" r={kg(r.sales.kg)} />
          {r.sales.kg > 0 && <Row l="Precio promedio" r={`${r.currency === 'USD' ? `US$\u00a0${r.sales.avg.toLocaleString('es-AR', { maximumFractionDigits: 3 })}` : fm(r.sales.avg)}/kg`} />}
          <Row l="Comparado con el anterior" r={<Delta a={r.sales.amount} b={r.sales.amountPrev} />} />
          {r.sales.byProduct.length > 0 && <div className="mt-2 text-[#5f645d] text-[11px]">Por producto</div>}
          {r.sales.byProduct.map((p) => <Row key={p.name} l={p.name} r={`${kg(p.kg)} · ${fm(p.amount)}`} />)}
          {r.sales.top.length > 0 && <div className="mt-2 text-[#5f645d] text-[11px]">Mejores clientes</div>}
          {r.sales.top.map((c) => <Row key={c.name} l={c.name} r={fm(c.amount)} />)}
        </Section>
        <Section title="Compras y producción">
          <Row l={`${plural(r.purchases.count, 'compra', 'compras')}`} r={fm(r.purchases.amount)} strong />
          <Row l="Kilos comprados" r={kg(r.purchases.kg)} />
          {r.purchases.kg > 0 && <Row l="Costo promedio (con flete)" r={`${r.currency === 'USD' ? `US$\u00a0${r.purchases.avg.toLocaleString('es-AR', { maximumFractionDigits: 3 })}` : fm(r.purchases.avg)}/kg`} />}
          <Row l="Cosechado" r={kg(r.harvestKg)} />
          <Row l="Mano de obra (jornales y sueldos)" r={fm(r.crewCost)} />
          {r.expenses.length > 0 && <div className="mt-2 text-[#5f645d] text-[11px]">Principales gastos</div>}
          {r.expenses.map((e) => <Row key={e.id} l={e.name} r={fm(e.value)} />)}
        </Section>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
        <Section title="Cuentas por cobrar y pagar">
          <Row l="Nos deben (clientes)" r={fm(r.receivables)} strong />
          {r.overdueIn !== null && r.overdueIn > 0 && <Row l="  de eso, vencido" r={fm(r.overdueIn)} tone="neg" />}
          <Row l="Debemos (proveedores, contratistas, personal, hacienda y fletes)" r={fm(r.payables)} strong />
          {r.commitments >= 1 && <Row l="Canon de riego y arriendos a pagar" r={fm(r.commitments)} />}
          {r.next7.length > 0 && <div className="mt-2 text-[#5f645d] text-[11px]">Vence en los próximos 7 días</div>}
          {r.next7.map((d) => <Row key={d.id} l={`${date(d.dueDate)} · ${dueWhat(d).replace(/^./, (c) => c.toUpperCase())}`} r={fm(d.balance)} />)}
        </Section>
        <Section title="Plata y stock">
          {r.accounts.map((a) => <Row key={a.name} l={a.name} r={formatMoney(a.balance, a.currency)} />)}
          <Row l="Total en caja y bancos" r={fm(r.cash)} strong />
          {r.stock.length > 0 && <div className="mt-2 text-[#5f645d] text-[11px]">Stock en depósito</div>}
          {r.stock.map((s) => <Row key={s.name} l={s.name} r={`${kg(s.kg)}${s.low ? ' · bajo el mínimo' : ''}`} tone={s.low ? 'neg' : undefined} />)}
        </Section>
      </div>

      <footer className="text-[10.5px] text-[#5f645d] border-t border-[#d9d9d3] pt-2">
        "Entró" y "Salió" son cobros y pagos efectivamente registrados. La ganancia o pérdida suma ventas y resta compras, jornales y gastos del período, aunque estén pendientes de cobro o pago.
      </footer>
    </div>
  )
}
