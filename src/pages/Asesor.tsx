import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowUp, ExternalLink, KeyRound, RotateCcw, Settings2, Sparkles, Square } from 'lucide-react'
import { useStore } from '@/data/store'
import { Button, Card, Field, Input, Modal, NumberInput, PageHeader, useConfirm } from '@/components/ui'
import { Markdown } from '@/components/Markdown'
import { advisorContext } from '@/lib/advisor-context'
import { ask, AdvisorError, DEFAULT_CAP_USD, getCap, getKey, loadChat, looksLikeKey, monthSpend, saveChat, setCap, setKey, SUGGESTIONS, type Chat } from '@/lib/advisor'

const usd = (n: number) => `US$ ${n < 0.01 && n > 0 ? n.toFixed(3).replace('.', ',') : n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export function Asesor() {
  const { db, today } = useStore()
  const confirm = useConfirm()
  const [params, setParams] = useSearchParams()
  const [hasKey, setHasKey] = useState(() => !!getKey())
  const [setup, setSetup] = useState(false)
  const [chat, setChat] = useState<Chat>(loadChat)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState<{ q: string; text: string } | null>(null)
  const [error, setError] = useState<AdvisorError | null>(null)
  const [spent, setSpent] = useState(() => monthSpend(today))
  const abort = useRef<AbortController | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const context = useMemo(() => advisorContext(db, today), [db, today])

  const send = async (question: string) => {
    const text = question.trim()
    if (!text || busy) return
    if (!getKey()) { setSetup(true); return }
    setError(null); setQ(''); setBusy({ q: text, text: '' })
    abort.current = new AbortController()
    try {
      const next = await ask({ chat, question: text, context, today, signal: abort.current.signal, onText: (t) => setBusy({ q: text, text: t }) })
      setChat(next); saveChat(next)
    } catch (e) {
      const err = e instanceof AdvisorError ? e : new AdvisorError('Algo falló al consultar a Claude.', 'other')
      setError(err); setQ(text)
      if (err.kind === 'key') setSetup(true)
    } finally {
      setBusy(null); setSpent(monthSpend(today)); abort.current = null
    }
  }

  // Desde otras pantallas: /asesor?q=… hace la pregunta directamente.
  const asked = useRef(false)
  useEffect(() => {
    const pre = params.get('q')
    if (!pre || asked.current) return
    asked.current = true
    setParams({}, { replace: true })
    if (getKey()) void send(pre)
    else { setQ(pre); setSetup(true) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Baja hasta la respuesta cuando hay una pregunta nueva (no al abrir la pantalla).
  const seen = useRef(`${chat.turns.length}|`)
  useEffect(() => {
    const k = `${chat.turns.length}|${busy?.q ?? ''}`
    if (seen.current === k) return
    seen.current = k
    end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [chat.turns.length, busy?.q])

  const reset = async () => {
    if (!(await confirm({ title: '¿Empezar una conversación nueva?', description: 'Se borra esta conversación de este dispositivo.', confirmLabel: 'Empezar de nuevo' }))) return
    const empty = { api: [], turns: [] }
    setChat(empty); saveChat(empty); setError(null)
  }

  const cap = getCap()
  const empty = !chat.turns.length && !busy

  return (
    <div className="max-w-3xl mx-auto">
      <PageHeader
        title="Asesor"
        description="Preguntale a Claude lo que quieras del negocio: qué conviene, qué rinde más, cómo resolver un problema. Usa tus números y, si hace falta, busca precios y noticias en internet."
        actions={<>
          {chat.turns.length > 0 && <Button size="sm" icon={<RotateCcw className="size-4" />} onClick={reset} disabled={!!busy}>Nueva conversación</Button>}
          <Button size="sm" icon={<Settings2 className="size-4" />} onClick={() => setSetup(true)}>Configurar</Button>
        </>}
      />

      {!hasKey && (
        <Card className="p-5 sm:p-6 mb-6 border-brand-200 bg-gradient-to-br from-brand-50/80 to-surface">
          <div className="flex items-start gap-3">
            <div className="size-10 rounded-full bg-brand-100 text-brand-700 grid place-items-center shrink-0"><KeyRound className="size-5" /></div>
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold text-ink">Conectá tu cuenta de Claude</h2>
              <p className="text-[13.5px] text-muted mt-1 leading-relaxed">El asesor usa Claude, de Anthropic. Se paga aparte, según lo que uses: una consulta suele costar unos centavos de dólar. Necesitás una clave de la API; se guarda sólo en este dispositivo.</p>
              <Button variant="primary" size="sm" className="mt-3" onClick={() => setSetup(true)}>Cargar la clave</Button>
            </div>
          </div>
        </Card>
      )}

      {empty && (
        <div className="mb-6">
          <p className="text-[13px] text-muted mb-2.5">Por ejemplo:</p>
          <div className="grid sm:grid-cols-2 gap-2">
            {SUGGESTIONS.map((s) => (
              <button key={s} type="button" onClick={() => void send(s)} className="text-left rounded-2xl border border-line bg-surface px-4 py-3 text-[13.5px] text-ink-2 hover:border-brand-300 hover:bg-brand-50/50 transition-colors cursor-pointer">{s}</button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-5">
        {chat.turns.map((t, i) => (
          <div key={i} className="flex flex-col gap-3">
            <Question text={t.q} />
            <Card className="p-5 sm:p-6">
              <Markdown text={t.a || 'Sin respuesta.'} />
              {t.sources.length > 0 && (
                <div className="mt-4 pt-3 border-t border-line">
                  <p className="text-[12px] font-medium text-faint mb-1.5">Fuentes</p>
                  <ul className="flex flex-col gap-1">
                    {t.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-[12.5px] text-brand-700 hover:underline [overflow-wrap:anywhere]"><ExternalLink className="size-3 shrink-0" />{s.title}</a></li>)}
                  </ul>
                </div>
              )}
              <p className="mt-3 text-[11.5px] text-faint">Costo aproximado de esta consulta: {usd(t.cost)}</p>
            </Card>
          </div>
        ))}
        {busy && (
          <div className="flex flex-col gap-3">
            <Question text={busy.q} />
            <Card className="p-5 sm:p-6">
              {busy.text ? <Markdown text={busy.text} /> : (
                <p className="flex items-center gap-2 text-[13.5px] text-muted"><Sparkles className="size-4 text-brand-600 animate-pulse" />Analizando tus números…</p>
              )}
            </Card>
          </div>
        )}
        {error && <p role="alert" className="rounded-2xl bg-negative-soft text-negative text-[13.5px] px-4 py-3">{error.message}</p>}
        <div ref={end} />
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); void send(q) }}
        className="sticky bottom-[88px] lg:bottom-0 mt-6 z-10 -mx-4 px-4 pt-3 pb-2 lg:pb-6 bg-gradient-to-t from-canvas from-70% to-transparent"
      >
        <div className="flex items-end gap-2 rounded-3xl border border-line bg-surface shadow-pop p-2 pl-4 focus-within:border-brand-300">
          <label htmlFor="asesor-q" className="sr-only">Tu pregunta</label>
          <textarea
            id="asesor-q"
            ref={box}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(q) } }}
            rows={1}
            placeholder="Preguntá lo que quieras…"
            className="flex-1 min-w-0 resize-none bg-transparent outline-none py-2 text-[14.5px] text-ink placeholder:text-faint max-h-40 field-sizing-content"
          />
          {busy
            ? <Button type="button" size="icon" variant="secondary" aria-label="Cortar la respuesta" onClick={() => abort.current?.abort()}><Square className="size-4" /></Button>
            : <Button type="submit" size="icon" variant="primary" aria-label="Preguntar" disabled={!q.trim()}><ArrowUp className="size-5" /></Button>}
        </div>

      </form>
      <p className="mt-1 mb-2 text-center text-[11.5px] text-faint">
        {hasKey ? <>Este mes: {usd(spent)}{cap > 0 && ` de ${usd(cap)}`} · </> : null}
        Tu pregunta y un resumen de los datos se envían a Claude (Anthropic). Revisá los números antes de decidir.
      </p>

      <SetupModal open={setup} onClose={() => { setSetup(false); setHasKey(!!getKey()) }} />
    </div>
  )
}

function Question({ text }: { text: string }) {
  return <div className="self-end max-w-[85%] rounded-3xl rounded-br-lg bg-bar text-white px-4 py-2.5 text-[14px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</div>
}

function SetupModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [key, setK] = useState('')
  const [cap, setC] = useState(DEFAULT_CAP_USD)
  const [err, setErr] = useState('')
  const had = !!getKey()
  useEffect(() => { if (open) { setK(''); setC(getCap()); setErr('') } }, [open])
  const save = () => {
    if (key.trim() && !looksLikeKey(key)) { setErr('No parece una clave de Claude: empieza con "sk-ant-".'); return }
    if (key.trim()) setKey(key)
    setCap(cap)
    onClose()
  }
  return (
    <Modal open={open} onClose={onClose} title="Configurar el asesor" icon={<KeyRound className="size-5" />}
      footer={<>
        {had && <Button variant="ghost" className="mr-auto text-negative" onClick={() => { setKey(''); onClose() }}>Quitar la clave</Button>}
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" onClick={save}>Guardar</Button>
      </>}
    >
      <div className="flex flex-col gap-5">
        <ol className="list-decimal pl-5 space-y-1.5 text-[13.5px] text-ink-2 leading-relaxed">
          <li>Entrá a <a href="https://console.anthropic.com" target="_blank" rel="noreferrer noopener" className="text-brand-700 underline underline-offset-2">console.anthropic.com</a> y creá una cuenta (es distinta de la de claude.ai).</li>
          <li>En <b>Billing</b>, cargá crédito (con US$ 5 alcanza para empezar).</li>
          <li>En <b>API Keys</b>, tocá <b>Create Key</b> y copiá la clave.</li>
          <li>Pegala acá abajo.</li>
        </ol>
        <Field label={had ? 'Clave nueva (dejala vacía para mantener la actual)' : 'Clave de la API de Claude'} error={err} hint="Se guarda sólo en este dispositivo: no se sincroniza ni se exporta.">
          <Input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => { setK(e.target.value); setErr('') }} placeholder="sk-ant-…" invalid={!!err} />
        </Field>
        <Field label="Tope de gasto por mes" hint="Al llegar al tope, el asesor deja de consultar hasta el mes siguiente. 0 = sin tope.">
          <NumberInput value={cap} onChange={(v) => setC(v === '' ? 0 : v)} prefix="US$" aria-label="Tope de gasto por mes" />
        </Field>
      </div>
    </Modal>
  )
}

