/**
 * Asesor con IA (Claude). La clave de la API la carga el usuario y queda sólo en este dispositivo
 * (no viaja con los datos ni con la sincronización). Las consultas salen del navegador directo a Anthropic.
 */
import type Anthropic from '@anthropic-ai/sdk'

type MessageParam = Anthropic.Beta.BetaMessageParam
type Usage = Anthropic.Beta.BetaUsage

export const ADVISOR_MODEL = 'claude-opus-5-5'
const KEY = 'agromanager:claude-key'
const SPEND = 'agromanager:asesor-gasto'
const CAP = 'agromanager:asesor-tope'
const CHAT = 'agromanager:asesor-chat'
export const DEFAULT_CAP_USD = 10

const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d } catch { return d } }
const write = (k: string, v: unknown) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)) } catch { /* sin espacio o modo privado */ } }

export const getKey = () => read<string>(KEY, '')
export const setKey = (k: string) => write(KEY, k.trim() || null)
export const looksLikeKey = (k: string) => /^sk-ant-[\w-]{20,}$/.test(k.trim())

export const getCap = () => read<number>(CAP, DEFAULT_CAP_USD)
export const setCap = (usd: number) => write(CAP, Math.max(0, usd))

/** Lo gastado este mes en este dispositivo (estimado con los precios de lista). */
export function monthSpend(today: string): number {
  const s = read<{ month: string; usd: number }>(SPEND, { month: '', usd: 0 })
  return s.month === today.slice(0, 7) ? s.usd : 0
}
function addSpend(today: string, usd: number) {
  write(SPEND, { month: today.slice(0, 7), usd: monthSpend(today) + usd })
}

/** Precios de lista por millón de tokens (US$) y por búsqueda web. */
const PRICE = { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2, search: 0.01 }
export function costOf(u: Pick<Usage, 'input_tokens' | 'output_tokens' | 'cache_creation_input_tokens' | 'cache_read_input_tokens' | 'server_tool_use'>): number {
  return (u.input_tokens * PRICE.input + u.output_tokens * PRICE.output + (u.cache_creation_input_tokens ?? 0) * PRICE.cacheWrite + (u.cache_read_input_tokens ?? 0) * PRICE.cacheRead) / 1_000_000
    + (u.server_tool_use?.web_search_requests ?? 0) * PRICE.search
}

export interface Source { title: string; url: string }
export interface Turn { q: string; a: string; cost: number; sources: Source[]; at: string; error?: boolean }
export interface Chat { api: MessageParam[]; turns: Turn[] }

export const loadChat = (): Chat => read<Chat>(CHAT, { api: [], turns: [] })
export const saveChat = (c: Chat) => write(CHAT, c.turns.length ? c : null)

const RULES = `Sos el asesor de una empresa agropecuaria argentina que usa AgroManager (su sistema de gestión). Te consultan el encargado que carga los datos y el dueño.

Cómo responder:
- En español rioplatense, claro y directo, como un buen asesor agropecuario y financiero que conoce el negocio. Sin vueltas ni relleno.
- Basate en los datos del negocio que están abajo. Citá los números concretos que usás (montos, kilos, rindes, costos, fechas) para que se pueda verificar.
- Si para contestar necesitás algo que no está en los datos (precios actuales de mercado, dólar, tasas, clima, normativa, noticias), buscalo en internet y decí de dónde sale. Si no lo encontrás, decilo.
- Cuando recomiendes algo, explicá por qué, qué se gana o se arriesga y, si sirve, una cuenta simple. Si hay opciones, compará las 2 o 3 mejores y decí cuál elegirías.
- No inventes datos. Si falta información para una recomendación firme, decí qué dato falta y cómo cargarlo en la app.
- En temas impositivos, legales o de inversiones financieras, da una orientación concreta pero aclará brevemente que conviene confirmarlo con el contador o un asesor matriculado.
- Formato: párrafos cortos, listas con "-" y **negrita** sólo para lo clave. Podés usar tablas simples en Markdown cuando ayuden a comparar. Nada de títulos largos.`

/** Saca de la historia lo que no hace falta reenviar si se corta una respuesta (el último mensaje del usuario sin contestar). */
const trimDangling = (api: MessageParam[]) => (api.at(-1)?.role === 'user' ? api.slice(0, -1) : api)

export class AdvisorError extends Error {
  constructor(message: string, public kind: 'key' | 'cap' | 'limit' | 'network' | 'refusal' | 'other') { super(message) }
}

/**
 * Hace una consulta y va devolviendo el texto a medida que llega.
 * `context` es el resumen de los datos del negocio (ver advisor-context.ts).
 */
export async function ask(opts: { chat: Chat; question: string; context: string; today: string; onText: (snapshot: string) => void; signal?: AbortSignal }): Promise<Chat> {
  const key = getKey()
  if (!key) throw new AdvisorError('Falta cargar tu clave de Claude.', 'key')
  const cap = getCap()
  if (cap > 0 && monthSpend(opts.today) >= cap) throw new AdvisorError(`Llegaste al tope de US$ ${cap} de este mes. Podés subirlo en la configuración del asesor.`, 'cap')

  const { default: AnthropicSDK } = await import('@anthropic-ai/sdk')
  const client = new AnthropicSDK({ apiKey: key, dangerouslyAllowBrowser: true })
  const system: Anthropic.Beta.BetaTextBlockParam[] = [
    { type: 'text', text: RULES },
    { type: 'text', text: `Datos del negocio (generados por la app hoy):\n\n${opts.context}`, cache_control: { type: 'ephemeral' } },
  ]
  const api: MessageParam[] = [...trimDangling(opts.chat.api), { role: 'user', content: opts.question }]
  let text = ''
  let cost = 0
  const sources = new Map<string, Source>()

  try {
    // Una búsqueda web larga puede pausar el turno (pause_turn): se continúa reenviando lo que vino.
    for (let round = 0; round < 4; round++) {
      const stream = client.beta.messages.stream({
        model: ADVISOR_MODEL,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        thinking: { type: 'adaptive' },
        output_config: { effort: 'medium' },
        system,
        tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 4, user_location: { type: 'approximate', country: 'AR' } }],
        messages: api,
      }, { signal: opts.signal })
      const base = text
      stream.on('text', (_d, snapshot) => { text = base + snapshot; opts.onText(text) })
      const msg = await stream.finalMessage()
      cost += costOf(msg.usage)
      api.push({ role: 'assistant', content: msg.content })
      for (const b of msg.content) {
        if (b.type === 'text') for (const c of b.citations ?? []) if (c.type === 'web_search_result_location' && c.url) sources.set(c.url, { url: c.url, title: c.title || c.url })
      }
      if (msg.stop_reason === 'refusal') throw new AdvisorError('Claude no quiso responder esa consulta. Probá preguntarlo de otra manera.', 'refusal')
      if (msg.stop_reason !== 'pause_turn') break
    }
  } catch (e) {
    addSpend(opts.today, cost)
    if (e instanceof AdvisorError) throw e
    if (e instanceof AnthropicSDK.AuthenticationError || e instanceof AnthropicSDK.PermissionDeniedError) throw new AdvisorError('La clave de Claude no es válida o no tiene permiso. Revisala en la configuración del asesor.', 'key')
    if (e instanceof AnthropicSDK.RateLimitError) throw new AdvisorError('Claude está con muchas consultas o se alcanzó el límite de tu cuenta. Probá de nuevo en un rato.', 'limit')
    if (e instanceof AnthropicSDK.APIUserAbortError) throw new AdvisorError('Consulta cancelada.', 'other')
    if (e instanceof AnthropicSDK.APIConnectionError) throw new AdvisorError('No se pudo conectar con Claude. Revisá la conexión a internet.', 'network')
    if (e instanceof AnthropicSDK.APIError) {
      const low = /credit|balance|billing/i.test(e.message)
      throw new AdvisorError(low ? 'Tu cuenta de Claude no tiene saldo. Cargá crédito en console.anthropic.com.' : `Claude devolvió un error (${e.status ?? 'sin código'}). Probá de nuevo.`, 'other')
    }
    throw new AdvisorError('Algo falló al consultar a Claude. Probá de nuevo.', 'other')
  }

  addSpend(opts.today, cost)
  const turn: Turn = { q: opts.question, a: text.trim(), cost, sources: [...sources.values()].slice(0, 8), at: new Date().toISOString() }
  return { api, turns: [...opts.chat.turns, turn] }
}

/** Preguntas de ejemplo para arrancar. */
export const SUGGESTIONS = [
  '¿Cómo viene el negocio este mes? Decime lo bueno, lo malo y qué harías.',
  '¿Qué lote y qué cultivo me dejaron más plata por hectárea? ¿Qué cambiarías para la próxima campaña?',
  '¿Conviene vender la cebolla que tengo ahora o guardarla? Fijate los precios de mercado de hoy.',
  'Tengo plata parada en el banco: ¿en qué conviene ponerla para que no pierda contra la inflación?',
  '¿Dónde estoy gastando de más y cómo lo bajo?',
  '¿Cómo vengo con los cobros? ¿A quién le tengo que reclamar primero?',
]
