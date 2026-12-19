/**
 * Vista simple: lo principal de la empresa en una sola pantalla, con frases y números redondeados.
 * Pensada para el dueño (usuarios de solo lectura la ven por defecto).
 */
import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowDownLeft, ArrowUpRight, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, CloudOff, FileText, HandCoins, History,
  LayoutGrid, MessageCircle, Receipt, Scale, Sprout, ThumbsUp, TrendingDown, TriangleAlert, Wallet, Warehouse, Sparkles } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { REPORT_KINDS, type ReportKind } from '@/lib/report'
import { longDay, ownerSummary, ownerText, plainMoney, type Line, type Tone } from '@/lib/simple'
import { when } from '@/lib/sync-status'
import { cn } from '@/lib/utils'

const PERIOD_KEY = 'agromanager:simple-periodo'
const LABELS: Record<ReportKind, string> = { dia: 'Hoy', semana: 'Semana', mes: 'Mes', anio: 'Año' }
const TONE: Record<Tone, { box: string; dot: string; text: string }> = {
  good: { box: 'bg-positive-soft border-positive/30', dot: 'bg-positive text-canvas', text: 'text-positive' },
  warn: { box: 'bg-warning-soft border-warning/30', dot: 'bg-warning text-canvas', text: 'text-warning' },
  bad: { box: 'bg-negative-soft border-negative/30', dot: 'bg-negative text-canvas', text: 'text-negative' },
  calm: { box: 'bg-surface border-line', dot: 'bg-ink/10 text-ink-2', text: 'text-ink-2' },
}

function Section({ icon, title, children, details, detailsLabel = 'Ver detalle', tone }: { icon: ReactNode; title: string; children: ReactNode; details?: ReactNode; detailsLabel?: string; tone?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <section className="rounded-3xl border border-line/70 bg-surface shadow-card p-6">
      <div className="flex items-center gap-3 mb-3">
        <span className={cn('size-10 rounded-full grid place-items-center shrink-0 [&_svg]:size-5', tone ?? 'bg-brand-600/15 text-brand-600')}>{icon}</span>
        <h2 className="text-[18px] font-semibold text-ink leading-tight">{title}</h2>
      </div>
      <div className="text-[17px] leading-relaxed text-ink space-y-1.5">{children}</div>
      {details && (
        <>
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="mt-3 -mx-1 px-1 h-10 inline-flex items-center gap-1.5 text-[15px] font-medium text-brand-600 cursor-pointer">
            {open ? 'Ocultar detalle' : detailsLabel}<ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
          </button>
          {open && <div className="mt-1">{details}</div>}
        </>
      )}
    </section>
  )
}

function Lines({ items, title }: { items: Line[]; title?: string }) {
  if (!items.length) return null
  return (
    <div>
      {title && <div className="text-[14px] font-medium text-muted mt-2 mb-1">{title}</div>}
      <ul>
        {items.map((x, i) => (
          <li key={`${x.label}-${i}`} className="flex items-baseline justify-between gap-3 py-2.5 border-t border-line first:border-t-0">
            <span className="min-w-0 text-[16px] text-ink-2">{x.label}{x.note && <span className={cn('block text-[13.5px]', x.tone === 'warn' ? 'text-warning' : 'text-muted')}>{x.note}</span>}</span>
            <span className={cn('text-[16px] font-semibold tabular whitespace-nowrap', x.tone === 'bad' ? 'text-negative' : x.tone === 'good' ? 'text-positive' : 'text-ink')}>{x.value}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Stat({ icon, label, value, tone }: { icon: ReactNode; label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-2xl bg-canvas/40 px-3 py-2.5 min-w-0">
      <div className="flex items-center gap-1 text-[13px] text-muted [&_svg]:size-3.5">{icon}{label}</div>
      <div className={cn('text-[16px] sm:text-[18px] font-semibold tabular leading-tight mt-0.5', tone ?? 'text-ink')}>{value}</div>
    </div>
  )
}

export function SimpleHome() {
  const { db, today, user, sync } = useStore()
  const { setSimple } = useUI()
  const navigate = useNavigate()
  const [kind, setKindState] = useState<ReportKind>(() => { try { return (localStorage.getItem(PERIOD_KEY) as ReportKind) || 'mes' } catch { return 'mes' } })
  const [offset, setOffset] = useState(0)
  const setKind = (k: ReportKind) => { setKindState(k); setOffset(0); try { localStorage.setItem(PERIOD_KEY, k) } catch { /* noop */ } }
  const s = useMemo(() => ownerSummary(db, kind, offset, today), [db, kind, offset, today])
  const hour = new Date().getHours()
  const hello = `${hour < 13 ? 'Buen día' : hour < 20 ? 'Buenas tardes' : 'Buenas noches'}${user?.name.trim() ? `, ${user.name.trim().split(' ')[0]}` : ''}`
  const t = TONE[s.light.tone]
  const LightIcon = s.light.tone === 'good' ? ThumbsUp : s.light.tone === 'calm' ? Scale : s.light.tone === 'warn' ? Scale : TrendingDown
  const log = useMemo(() => [...(db.changeLog ?? [])].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5), [db.changeLog])
  const share = () => window.open(`https://wa.me/?text=${encodeURIComponent(ownerText(s, db.settings.companyName))}`, '_blank', 'noopener')
  const stale = sync.on && (sync.phase === 'offline' || sync.phase === 'error' || sync.phase === 'expired')

  return (
    <div className="max-w-2xl mx-auto flex flex-col gap-4">
      <div>
        <p className="text-[15px] text-muted first-letter:uppercase">{longDay(today)}</p>
        <h1 className="text-[28px] sm:text-[34px] font-semibold tracking-[-0.035em] text-ink leading-tight">{hello}</h1>
        <p className="text-[16px] text-ink-2 mt-1">Así viene {db.settings.companyName.replace(/\s*\(demo\)\s*$/i, '')}.</p>
      </div>

      {stale && (
        <div role="status" className="rounded-2xl border border-warning/30 bg-warning-soft px-4 py-3 text-[15px] text-ink flex gap-2.5">
          <CloudOff className="size-5 text-warning shrink-0 mt-0.5" />
          <span>{sync.phase === 'expired' ? 'Hay que volver a entrar para ver los datos nuevos (tocá tu nombre, arriba).' : `Sin internet: estás viendo los datos de ${when(sync.lastSync)}.`}</span>
        </div>
      )}

      <div>
        <div role="tablist" aria-label="Período" className="grid grid-cols-4 gap-1.5 rounded-full bg-surface border border-line p-1.5">
          {REPORT_KINDS.map((k) => (
            <button key={k.value} role="tab" type="button" aria-selected={kind === k.value} onClick={() => setKind(k.value)}
              className={cn('h-11 rounded-full text-[16px] font-medium cursor-pointer transition-colors', kind === k.value ? 'bg-ink text-canvas' : 'text-ink-2 hover:text-ink')}>
              {LABELS[k.value]}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-2 mt-2">
          <button type="button" onClick={() => setOffset(offset + 1)} aria-label="Período anterior" className="size-11 grid place-items-center rounded-full text-ink-2 hover:bg-ink/[0.05] cursor-pointer"><ChevronLeft className="size-6" /></button>
          <div className="text-center text-[15px] text-ink-2 min-w-0">{s.range.label}{s.partial && <span className="text-muted"> · hasta hoy</span>}</div>
          <button type="button" onClick={() => setOffset(Math.max(0, offset - 1))} disabled={offset === 0} aria-label="Período siguiente" className="size-11 grid place-items-center rounded-full text-ink-2 hover:bg-ink/[0.05] cursor-pointer disabled:opacity-25 disabled:cursor-default"><ChevronRight className="size-6" /></button>
        </div>
      </div>

      {/* ¿Cómo venimos? */}
      <section className={cn('rounded-3xl border p-6', t.box)} aria-label="¿Cómo venimos?">
        <div className="flex items-center gap-3">
          <span className={cn('size-12 rounded-full grid place-items-center shrink-0', t.dot)}><LightIcon className="size-6" /></span>
          <div>
            <div className="text-[14px] font-medium text-muted">¿Cómo venimos?</div>
            <div className={cn('text-[24px] font-semibold leading-tight', t.text)}>{s.light.title}</div>
          </div>
        </div>
        <p className="text-[17px] leading-relaxed text-ink mt-3">{s.light.text}</p>
        <div className="grid grid-cols-3 gap-2 mt-4">
          <Stat icon={<ArrowDownLeft className="text-positive" />} label="Entró" value={plainMoney(s.light.income)} />
          <Stat icon={<ArrowUpRight className="text-warning" />} label="Salió" value={plainMoney(s.light.expense)} />
          <Stat icon={<Scale />} label={s.light.net >= 0 ? 'Quedó' : 'Faltó'} value={plainMoney(Math.abs(s.light.net))} tone={s.light.net >= 0 ? 'text-positive' : 'text-negative'} />
        </div>
        {s.light.prev && <p className="text-[15px] text-ink-2 mt-3">{s.light.prev}</p>}
        {s.expenses.length > 0 && <Gastos items={s.expenses} />}
      </section>

      {s.alerts.length > 0 && (
        <section className="rounded-3xl border border-warning/30 bg-surface p-6" aria-label="Para tener en cuenta">
          <div className="flex items-center gap-3 mb-2"><span className="size-10 rounded-full grid place-items-center bg-warning-soft text-warning"><TriangleAlert className="size-5" /></span><h2 className="text-[18px] font-semibold text-ink">Para tener en cuenta</h2></div>
          <ul className="space-y-2">{s.alerts.map((a) => <li key={a} className="text-[16.5px] leading-relaxed text-ink flex gap-2"><span className="text-warning mt-[3px]">•</span><span>{a}</span></li>)}</ul>
        </section>
      )}

      <Section icon={<Wallet />} title="¿Cuánta plata hay?" details={<Lines items={s.cash.accounts} />} detailsLabel="Ver cuenta por cuenta">
        <p>{s.cash.text}</p>
      </Section>

      <Section icon={<Receipt />} title="¿Cuánto vendimos?" details={s.sales.top.length ? <Lines items={s.sales.top} title="Los que más compraron" /> : undefined} detailsLabel="Ver a quién le vendimos">
        <p>{s.sales.text}</p>
        {s.sales.compare && <p className="text-ink-2 text-[16px]">{s.sales.compare}</p>}
        {s.sales.price && <p className="text-ink-2 text-[16px]">{s.sales.price}</p>}
      </Section>

      <Section icon={<HandCoins />} title="¿Quién nos debe y a quién le debemos?"
        details={(s.debts.debtors.length || s.debts.creditors.length) ? <><Lines items={s.debts.debtors} title="Nos deben" /><Lines items={s.debts.creditors} title="Debemos" /></> : undefined} detailsLabel="Ver quiénes">
        <p>{s.debts.owed}</p>
        {s.debts.overdue && <p className="text-warning text-[16px]">{s.debts.overdue}</p>}
        <p>{s.debts.owe}</p>
      </Section>

      {s.isCurrent && s.soon.length > 0 && (
        <Section icon={<CalendarDays />} title="En los próximos días">
          <Lines items={s.soon} />
        </Section>
      )}

      <Section icon={<Warehouse />} title="¿Qué hay en el galpón?" details={s.stock.items.length > 3 ? <Lines items={s.stock.items.slice(3)} /> : undefined} detailsLabel="Ver el resto">
        <p>{s.stock.text}</p>
        <Lines items={s.stock.items.slice(0, 3)} />
      </Section>

      {(s.field || s.herd > 0) && (
        <Section icon={<Sprout />} title="¿Cómo viene el campo?">
          {s.field && (
            <>
              <p><span className="font-semibold">{s.field.name}.</span> {s.field.text}</p>
              <p className="text-ink-2 text-[16px]">{s.field.harvest}</p>
              <div className="h-2.5 rounded-full bg-ink/10 overflow-hidden my-2" role="progressbar" aria-valuenow={s.field.pct} aria-valuemin={0} aria-valuemax={100} aria-label="Cosechado">
                <div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.max(s.field.pct, s.field.pct ? 2 : 0)}%` }} />
              </div>
              {s.field.outlook && <p className={cn('text-[16px]', s.field.tone === 'bad' ? 'text-negative' : 'text-positive')}>{s.field.outlook}</p>}
            </>
          )}
          {s.herd > 0 && <p className="text-ink-2 text-[16px]">Hay {s.herd.toLocaleString('es-AR')} cabezas de hacienda en los campos.</p>}
        </Section>
      )}

      {log.length > 0 && (
        <Section icon={<History />} title="Lo último que se cargó">
          <ul>
            {log.map((l) => (
              <li key={l.id} className="py-2.5 border-t border-line first:border-t-0">
                <div className="text-[16px] text-ink">{l.summary}</div>
                <div className="text-[13.5px] text-muted">{l.userName.split(' ')[0]} · {when(l.at)}</div>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <div className="grid gap-2.5 mt-2">
        <button type="button" onClick={() => navigate('/asesor')} className="h-14 rounded-full bg-bar text-white text-[17px] font-semibold inline-flex items-center justify-center gap-2.5 cursor-pointer active:scale-[0.99]">
          <Sparkles className="size-5 text-lime" />Preguntale al asesor
        </button>
        <button type="button" onClick={share} className="h-14 rounded-full bg-[#25d366] text-[#0b2614] text-[17px] font-semibold inline-flex items-center justify-center gap-2.5 cursor-pointer active:scale-[0.99]">
          <MessageCircle className="size-5" />Mandar este resumen por WhatsApp
        </button>
        <button type="button" onClick={() => navigate('/reportes')} className="h-12 rounded-full border border-line bg-surface text-[16px] font-medium text-ink inline-flex items-center justify-center gap-2 cursor-pointer">
          <FileText className="size-5 text-muted" />Ver el reporte con más detalle
        </button>
        <button type="button" onClick={() => { setSimple(false); navigate('/') }} className="h-12 rounded-full text-[15px] text-muted inline-flex items-center justify-center gap-2 cursor-pointer hover:text-ink">
          <LayoutGrid className="size-4" />Ver la app completa (con todos los números)
        </button>
      </div>
    </div>
  )
}

function Gastos({ items }: { items: Line[] }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-2">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="-mx-1 px-1 h-10 inline-flex items-center gap-1.5 text-[15px] font-medium text-brand-600 cursor-pointer">
        {open ? 'Ocultar' : '¿En qué se fue la plata?'}<ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
      </button>
      {open && <Lines items={items} />}
    </div>
  )
}
