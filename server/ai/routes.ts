/*
 * Asistente con IA (opcional). Usa la API de Claude desde el servidor: la clave
 * (ANTHROPIC_API_KEY en .env) nunca llega al navegador. Sin clave, la app funciona
 * igual y el asistente se muestra como "no configurado".
 *
 *   GET  /api/ai/status  → si está configurado y qué modelo usa
 *   POST /api/ai/draft   → texto libre o foto de comprobante → borrador de movimiento
 *   POST /api/ai/ask     → pregunta sobre los números de la empresa (resumen enviado por la app)
 *
 * Nada se guarda solo: la app muestra el borrador y la persona lo confirma.
 */
import { Router } from 'express'
import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'

const MODEL = process.env.AI_MODEL || 'claude-opus-5-5'
const configured = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN)
// Si un clasificador de seguridad declina el pedido, la API lo reintenta en otro modelo.
const FALLBACK = { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }

let client: Anthropic | null = null
const getClient = () => (client ??= new Anthropic())

const Draft = z.object({
  understood: z.boolean().describe('false si el texto o la imagen no describen un movimiento de dinero'),
  type: z.enum(['ingreso', 'egreso']),
  date: z.string().describe('Fecha AAAA-MM-DD. Si no se indica, la fecha de hoy.'),
  amount: z.number().describe('Importe total en pesos, positivo'),
  description: z.string().describe('Descripción corta, en castellano rioplatense'),
  category: z.string().describe('Nombre exacto de una de las categorías disponibles del tipo correspondiente'),
  account: z.string().describe('Nombre exacto de una de las cuentas disponibles, o "" si no se sabe'),
  method: z.enum(['Efectivo', 'Transferencia', 'Cheque', 'Echeq', 'Tarjeta', 'Mercado Pago']),
  party: z.string().describe('Proveedor o cliente si se menciona (nombre exacto si coincide con la lista), o ""'),
  receipt: z.string().describe('Número de comprobante si figura (ej. "FC A 0003-00001234"), o ""'),
  notes: z.string().describe('Datos útiles que no entran en los otros campos (CUIT, IVA discriminado), o ""'),
  doubts: z.string().describe('Qué no quedó claro y conviene revisar, o ""'),
})

const DraftCtx = z.object({
  today: z.string(),
  categories: z.array(z.object({ name: z.string(), type: z.enum(['ingreso', 'egreso']) })).max(200),
  accounts: z.array(z.string()).max(50),
  parties: z.array(z.string()).max(500),
})
const DraftReq = z.object({
  text: z.string().max(2000).optional(),
  image: z.object({ mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif']), data: z.string().max(7_000_000) }).optional(),
  context: DraftCtx,
}).refine((x) => x.text || x.image, 'Falta el texto o la imagen.')

const AskReq = z.object({
  question: z.string().min(2).max(1500),
  summary: z.string().max(60_000),
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(8000) })).max(12).default([]),
})

const DRAFT_SYSTEM = `Sos el asistente de carga de AgroManager, un sistema de gestión para un productor y comerciante de cebolla en Argentina.
Convertís lo que la persona escribe, o la foto de un comprobante (factura, ticket, remito, recibo), en UN movimiento de caja.
- Montos en pesos argentinos: "150 lucas" = 150000, "1,2 palos" o "1.2 M" = 1200000, "1.500,50" = 1500.50.
- Si es una factura o ticket de compra, es un egreso por el TOTAL del comprobante.
- Fechas relativas ("ayer", "el lunes") se calculan desde la fecha de hoy que te pasan; el formato de fecha argentino es día/mes/año.
- Elegí la categoría y la cuenta SOLO de las listas disponibles; si ninguna cuenta encaja, dejá account vacío.
- No inventes datos: lo que no figure va vacío y lo dudoso se aclara en "doubts".`

const ASK_SYSTEM = `Sos el asistente de AgroManager. Respondés preguntas sobre los números de la empresa (finanzas, ventas, compras, stock, producción, cuadrillas) usando SOLO el resumen de datos que te pasan.
- Respondé en castellano rioplatense, breve y concreto, con los montos en formato argentino ($ 1.234.567).
- Si el resumen no alcanza para responder, decilo y sugerí en qué pantalla de la app mirarlo (Finanzas, Ventas, Compras, Stock, Campañas, Informes).
- No inventes cifras ni des asesoramiento impositivo o legal definitivo.
- Texto plano o listas cortas con guiones; sin tablas.`

export const aiRouter = Router()

aiRouter.get('/status', (_req, res) => res.json({ ready: configured(), model: MODEL }))

function fail(res: import('express').Response, e: unknown) {
  if (e instanceof z.ZodError) return res.status(400).json({ error: e.issues[0]?.message ?? 'Pedido inválido' })
  if (e instanceof Anthropic.AuthenticationError) return res.status(502).json({ error: 'La clave de la API de Claude no es válida. Revisá ANTHROPIC_API_KEY en el archivo .env.' })
  if (e instanceof Anthropic.RateLimitError) return res.status(429).json({ error: 'Demasiados pedidos seguidos. Probá de nuevo en un minuto.' })
  if (e instanceof Anthropic.BadRequestError) return res.status(400).json({ error: `La API rechazó el pedido: ${e.message}` })
  if (e instanceof Anthropic.APIConnectionError) return res.status(502).json({ error: 'No se pudo conectar con la API de Claude. Revisá la conexión a internet del servidor.' })
  if (e instanceof Anthropic.APIError) return res.status(502).json({ error: `Error de la API de Claude (${e.status}).` })
  console.error('[ai]', e)
  return res.status(500).json({ error: 'Error inesperado del asistente.' })
}

aiRouter.post('/draft', async (req, res) => {
  if (!configured()) return res.status(503).json({ error: 'El asistente no está configurado (falta ANTHROPIC_API_KEY en .env).' })
  try {
    const { text, image, context } = DraftReq.parse(req.body)
    const lists = `Hoy es ${context.today}.
Categorías de egreso: ${context.categories.filter((c) => c.type === 'egreso').map((c) => c.name).join(' | ')}
Categorías de ingreso: ${context.categories.filter((c) => c.type === 'ingreso').map((c) => c.name).join(' | ')}
Cuentas: ${context.accounts.join(' | ')}
Clientes y proveedores conocidos: ${context.parties.join(' | ') || '(ninguno)'}`
    const content: Anthropic.Beta.BetaContentBlockParam[] = []
    if (image) content.push({ type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.data } })
    content.push({ type: 'text', text: `${lists}\n\n${image ? 'Leé el comprobante de la imagen.' : ''}${text ? `\nLo que escribió la persona: «${text}»` : ''}` })
    const msg = await getClient().beta.messages.parse({
      model: MODEL,
      max_tokens: 4000,
      ...FALLBACK,
      system: DRAFT_SYSTEM,
      output_config: { effort: 'low', format: betaZodOutputFormat(Draft) },
      messages: [{ role: 'user', content }],
    })
    if (msg.stop_reason === 'refusal') return res.status(422).json({ error: 'El asistente no pudo procesar este pedido.' })
    if (!msg.parsed_output) return res.status(502).json({ error: 'El asistente no devolvió un borrador válido. Probá escribirlo de otra forma.' })
    res.json({ draft: msg.parsed_output })
  } catch (e) { fail(res, e) }
})

aiRouter.post('/ask', async (req, res) => {
  if (!configured()) return res.status(503).json({ error: 'El asistente no está configurado (falta ANTHROPIC_API_KEY en .env).' })
  try {
    const { question, summary, history } = AskReq.parse(req.body)
    const msg = await getClient().beta.messages.create({
      model: MODEL,
      max_tokens: 8000,
      ...FALLBACK,
      // El resumen de datos va primero y cacheado: las preguntas siguientes lo reutilizan.
      system: [
        { type: 'text', text: ASK_SYSTEM },
        { type: 'text', text: `Resumen de datos de la empresa:\n${summary}`, cache_control: { type: 'ephemeral' } },
      ],
      output_config: { effort: 'medium' },
      messages: [...history, { role: 'user', content: question }],
    })
    if (msg.stop_reason === 'refusal') return res.status(422).json({ error: 'El asistente no puede responder esa pregunta.' })
    const answer = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n').trim()
    res.json({ answer: answer || 'No tengo una respuesta para eso con los datos disponibles.' })
  } catch (e) { fail(res, e) }
})
