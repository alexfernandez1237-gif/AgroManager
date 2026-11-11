import { useEffect, useMemo, useRef, useState } from 'react'
import { Camera, Check, KeyRound, Loader2, MessageCircleQuestion, PenLine, Send, Sparkles, X } from 'lucide-react'
import { useStore } from '@/data/store'
import { useUI } from '@/components/layout/ui-state'
import { PAYMENT_METHODS, type PaymentMethod } from '@/data/types'
import { Badge, Button, Drawer, Field, Input, NumberInput, Select, Tabs, Textarea, useToast } from '@/components/ui'
import { aiAsk, aiDraft, aiStatus, buildSummary, imageToBase64, type AiDraft, type AiStatus } from '@/lib/ai'
import { fileToMedia, putMedia } from '@/lib/media'
import { money } from '@/lib/format'
import { cn } from '@/lib/utils'

const EXAMPLES = ['Pagué 185 lucas de gasoil en efectivo ayer', 'Cobré 1,2 palos por transferencia de Frutihortícola Avellaneda', 'Compré bolsas de arpillera por $ 96.000 con Mercado Pago']
const QUESTIONS = ['¿Cuánto gasté en combustible los últimos 3 meses?', '¿Quién me debe más y cuánto está vencido?', '¿Cómo vengo este mes comparado con el anterior?', '¿Qué lote me salió más caro por hectárea?']

/** Asistente con IA: cargar movimientos escribiendo o con la foto de un comprobante, y preguntar por los números. */
export function Assistant({ onClose }: { onClose: () => void }) {
  const [status, setStatus] = useState<AiStatus | null | undefined>(undefined)
  const [tab, setTab] = useState<'cargar' | 'preguntar'>('cargar')
  useEffect(() => { aiStatus().then(setStatus) }, [])
  return (
    <Drawer open onClose={onClose} width="max-w-xl" title={<span className="inline-flex items-center gap-2"><Sparkles className="size-4 text-brand-600" />Asistente</span>} subtitle="Cargá movimientos escribiendo o con una foto, y preguntá por tus números.">
      {status === undefined ? <div className="py-16 grid place-items-center text-muted"><Loader2 className="size-5 animate-spin" /></div>
        : !status?.ready ? <NotConfigured offline={status === null} />
        : (
          <div className="flex flex-col gap-4">
            <Tabs value={tab} onChange={setTab} items={[{ value: 'cargar', label: <span className="flex items-center gap-1.5"><PenLine className="size-3.5" />Cargar</span> }, { value: 'preguntar', label: <span className="flex items-center gap-1.5"><MessageCircleQuestion className="size-3.5" />Preguntar</span> }]} />
            {tab === 'cargar' ? <DraftTab /> : <AskTab />}
            <p className="text-[11.5px] text-faint">Usa la API de Claude ({status.model}) desde el servidor. Se envía sólo lo que escribís o la foto, más un resumen de saldos y totales para responder preguntas. Revisá siempre el borrador antes de guardarlo.</p>
          </div>
        )}
    </Drawer>
  )
}

function NotConfigured({ offline }: { offline: boolean }) {
  return (
    <div className="flex flex-col gap-4 text-[13.5px] text-ink-2">
      <div className="flex items-start gap-3 rounded-xl bg-warning-soft/60 p-4">
        <KeyRound className="size-5 text-warning shrink-0 mt-0.5" />
        <div>
          <div className="font-semibold text-ink">{offline ? 'El servidor no responde' : 'El asistente no está configurado'}</div>
          <p className="mt-1 text-muted">{offline ? 'El asistente necesita el servidor de AgroManager funcionando (npm start).' : 'Es opcional: el resto de la app funciona igual. Para activarlo hace falta una clave de la API de Claude.'}</p>
        </div>
      </div>
      {!offline && (
        <ol className="list-decimal pl-5 flex flex-col gap-2">
          <li>Creá una clave en <b>platform.claude.com</b> (sección API keys).</li>
          <li>En la carpeta del proyecto, copiá <code className="px-1 rounded bg-ink/[0.05]">.env.example</code> como <code className="px-1 rounded bg-ink/[0.05]">.env</code> y completá <code className="px-1 rounded bg-ink/[0.05]">ANTHROPIC_API_KEY=…</code></li>
          <li>Reiniciá el servidor y volvé a abrir este panel.</li>
        </ol>
      )}
      <p className="text-[12px] text-faint">La clave queda sólo en el servidor; nunca se envía al navegador. Cada consulta tiene un costo según el uso de la API.</p>
    </div>
  )
}

function DraftTab() {
  const { db, today, insert, nextNumber } = useStore()
  const { open } = useUI()
  const toast = useToast()
  const [text, setText] = useState('')
  const [photo, setPhoto] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [d, setD] = useState<AiDraft | null>(null)
  const photoUrl = useMemo(() => (photo ? URL.createObjectURL(photo) : ''), [photo])
  useEffect(() => () => { if (photoUrl) URL.revokeObjectURL(photoUrl) }, [photoUrl])

  const run = async () => {
    setBusy(true); setError(''); setD(null)
    try {
      const draft = await aiDraft(db, today, { text: text.trim() || undefined, image: photo ? await imageToBase64(photo) : undefined })
      if (!draft.understood) setError('No encontré un movimiento de dinero en eso. Probá con algo como: "pagué 50 mil de fletes en efectivo".')
      else setD(draft)
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const cats = db.categories.filter((c) => c.type === d?.type)
  const cat = d && (cats.find((c) => c.name === d.category) ?? cats.find((c) => /otro/i.test(c.name)) ?? cats[0])
  const acc = d && (db.accounts.find((a) => a.name === d.account) ?? db.accounts[0])
  const party = d?.party ? [...db.suppliers, ...db.clients].find((p) => p.name.toLowerCase() === d.party.toLowerCase()) : undefined
  const valid = !!d && d.amount > 0 && !!cat && !!acc && /^\d{4}-\d{2}-\d{2}$/.test(d.date) && d.date <= today

  const save = async () => {
    if (!d || !cat || !acc) return
    const m = insert('movements', {
      number: nextNumber('movements'), type: d.type, date: d.date, amount: Math.round(d.amount), categoryId: cat.id,
      activity: d.type === 'egreso' ? 'Administración' : 'Otros productos', accountId: acc.id, method: (PAYMENT_METHODS.includes(d.method as PaymentMethod) ? d.method : 'Transferencia') as PaymentMethod,
      description: d.description, receipt: d.receipt, notes: [d.notes, 'Cargado con el asistente'].filter(Boolean).join(' · '), partyId: party?.id, createdAt: new Date().toISOString(),
    })
    if (photo) await putMedia(await fileToMedia(photo, 'movement', m.id, 'Comprobante'))
    toast({ tone: 'success', title: `${d.type === 'egreso' ? 'Egreso' : 'Ingreso'} de ${money(d.amount)} guardado`, action: { label: 'Ver', run: () => open({ kind: 'view-movement', id: m.id }) } })
    setD(null); setText(''); setPhoto(null)
  }

  return (
    <div className="flex flex-col gap-3">
      <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Contalo como se lo dirías a alguien: «pagué 185 lucas de gasoil en efectivo ayer»"
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && (text.trim() || photo)) run() }} />
      {!text && !photo && <div className="flex flex-wrap gap-1.5">{EXAMPLES.map((x) => <button key={x} type="button" onClick={() => setText(x)} className="text-[12px] px-2.5 py-1 rounded-full bg-ink/[0.05] text-ink-2 hover:bg-ink/[0.09] cursor-pointer">{x}</button>)}</div>}
      <div className="flex items-center gap-2">
        <label className="inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-line bg-surface text-[13px] font-medium text-ink-2 hover:bg-subtle cursor-pointer">
          <Camera className="size-4" />{photo ? 'Cambiar foto' : 'Foto de comprobante'}
          <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { setPhoto(e.target.files?.[0] ?? null); e.target.value = '' }} />
        </label>
        {photo && <span className="relative"><img src={photoUrl} alt="Comprobante" className="h-9 w-12 object-cover rounded-md ring-1 ring-line" /><button type="button" aria-label="Quitar foto" onClick={() => setPhoto(null)} className="absolute -top-1.5 -right-1.5 size-4 grid place-items-center rounded-full bg-ink text-white cursor-pointer"><X className="size-2.5" /></button></span>}
        <Button variant="primary" className="ml-auto" disabled={busy || (!text.trim() && !photo)} icon={busy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />} onClick={run}>{busy ? 'Leyendo…' : 'Armar borrador'}</Button>
      </div>
      {error && <p className="text-[13px] text-negative">{error}</p>}
      {d && (
        <div className="rounded-xl border border-brand-200 bg-brand-50/30 p-4 flex flex-col gap-3 animate-slide-up">
          <div className="flex items-center gap-2"><Badge tone={d.type === 'egreso' ? 'warning' : 'positive'}>{d.type === 'egreso' ? 'Egreso' : 'Ingreso'}</Badge><span className="text-[13px] font-semibold text-ink">Borrador: revisalo antes de guardar</span></div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo"><Select value={d.type} onChange={(e) => setD({ ...d, type: e.target.value as AiDraft['type'], category: '' })}><option value="egreso">Egreso</option><option value="ingreso">Ingreso</option></Select></Field>
            <Field label="Fecha" error={d.date > today ? 'Fecha futura' : undefined}><Input type="date" value={d.date} max={today} onChange={(e) => setD({ ...d, date: e.target.value })} /></Field>
            <Field label="Importe" className="col-span-2"><NumberInput value={d.amount || ''} onChange={(v) => setD({ ...d, amount: v === '' ? 0 : v })} prefix="$" /></Field>
            <Field label="Descripción" className="col-span-2"><Input value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} /></Field>
            <Field label="Categoría"><Select value={cat?.name ?? ''} onChange={(e) => setD({ ...d, category: e.target.value })}>{cats.map((c) => <option key={c.id}>{c.name}</option>)}</Select></Field>
            <Field label="Cuenta"><Select value={acc?.name ?? ''} onChange={(e) => setD({ ...d, account: e.target.value })}>{db.accounts.map((a) => <option key={a.id}>{a.name}</option>)}</Select></Field>
            <Field label="Forma de pago"><Select value={d.method} onChange={(e) => setD({ ...d, method: e.target.value })}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</Select></Field>
            <Field label="Comprobante"><Input value={d.receipt} onChange={(e) => setD({ ...d, receipt: e.target.value })} placeholder="—" /></Field>
          </div>
          {(d.party || d.notes) && <p className="text-[12.5px] text-muted">{d.party && <>{d.type === 'egreso' ? 'Proveedor' : 'Cliente'}: <b className="text-ink-2">{d.party}</b>{party ? ' (vinculado)' : ' (no está cargado)'}. </>}{d.notes}</p>}
          {d.doubts && <p className="text-[12.5px] text-warning">Para revisar: {d.doubts}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setD(null)}>Descartar</Button>
            <Button variant="primary" icon={<Check className="size-4" />} disabled={!valid} onClick={save}>Guardar movimiento</Button>
          </div>
        </div>
      )}
    </div>
  )
}

function AskTab() {
  const { db, idx, today } = useStore()
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [msgs, setMsgs] = useState<{ role: 'user' | 'assistant'; content: string; error?: boolean }[]>([])
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [msgs, busy])
  const ask = async (question: string) => {
    if (!question.trim() || busy) return
    const history = msgs.filter((m) => !m.error).slice(-10).map(({ role, content }) => ({ role, content }))
    setMsgs((m) => [...m, { role: 'user', content: question }]); setQ(''); setBusy(true)
    try {
      const answer = await aiAsk(question, buildSummary(db, idx, today), history)
      setMsgs((m) => [...m, { role: 'assistant', content: answer }])
    } catch (e) { setMsgs((m) => [...m, { role: 'assistant', content: (e as Error).message, error: true }]) } finally { setBusy(false) }
  }
  return (
    <div className="flex flex-col gap-3">
      {!msgs.length && <div className="flex flex-col gap-1.5">{QUESTIONS.map((x) => <button key={x} type="button" onClick={() => ask(x)} className="text-left text-[13px] px-3 py-2 rounded-xl border border-line hover:border-brand-400 hover:bg-brand-50/30 text-ink-2 cursor-pointer">{x}</button>)}</div>}
      <div className="flex flex-col gap-2.5">
        {msgs.map((m, i) => (
          <div key={i} className={cn('max-w-[88%] rounded-2xl px-3.5 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap', m.role === 'user' ? 'self-end bg-brand-600 text-white rounded-br-md' : m.error ? 'self-start bg-negative-soft text-negative rounded-bl-md' : 'self-start bg-ink/[0.05] text-ink rounded-bl-md')}>{m.content}</div>
        ))}
        {busy && <div className="self-start rounded-2xl rounded-bl-md bg-ink/[0.05] px-3.5 py-2.5 text-muted"><Loader2 className="size-4 animate-spin" /></div>}
        <div ref={end} />
      </div>
      <form className="flex gap-2 sticky bottom-0 bg-surface pt-1" onSubmit={(e) => { e.preventDefault(); ask(q) }}>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Preguntá por tus números…" />
        <Button type="submit" variant="primary" size="icon" aria-label="Enviar" disabled={busy || !q.trim()}><Send className="size-4" /></Button>
      </form>
    </div>
  )
}
