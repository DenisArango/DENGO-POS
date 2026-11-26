import { z } from 'zod'
import { appendFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import { SOLUCIONES } from '../content/site'

export interface Quote {
  nombre: string
  negocio: string
  contacto: string
  solucion: string
  mensaje: string
  ip: string
  at: string
}

interface Ctx {
  ip: string
  now: number
  store: (q: Quote) => Promise<void>
  notify: (text: string) => Promise<void>
}
type Result = { status: 200 | 400 | 429; body: { ok: boolean; error?: string } }

const SLUGS = [...SOLUCIONES.map(s => s.slug), 'otro'] as const
const MIN_FILL_MS = 3000
const LIMIT = 5
const WINDOW_MS = 60_000

const schema = z.object({
  nombre: z.string().trim().min(2, 'Escribe tu nombre').max(120),
  negocio: z.string().trim().max(120).optional().default(''),
  contacto: z.string().trim().min(5, 'Déjanos un teléfono o un correo para responderte').max(150),
  solucion: z.string().refine(s => (SLUGS as readonly string[]).includes(s), 'Elige qué te interesa'),
  mensaje: z.string().trim().max(2000).optional().default(''),
  empresa_web: z.string().optional().default(''), // trap: people never see it
  t0: z.coerce.number().optional().default(0),
})

const hits = new Map<string, number[]>()
export const resetRateLimit = () => hits.clear()

function limited(ip: string, now: number): boolean {
  const recent = (hits.get(ip) ?? []).filter(t => now - t < WINDOW_MS)
  if (recent.length >= LIMIT) { hits.set(ip, recent); return true }
  recent.push(now)
  hits.set(ip, recent)
  return false
}

const nombreSolucion = (slug: string) => SOLUCIONES.find(s => s.slug === slug)?.nombre ?? 'Otro'

export function quoteText(q: Quote): string {
  return [
    '📩 Nueva cotización — dengogt.com',
    `👤 ${q.nombre}${q.negocio ? ` · ${q.negocio}` : ''}`,
    `📞 ${q.contacto}`,
    `🧩 ${nombreSolucion(q.solucion)}`,
    q.mensaje ? `💬 ${q.mensaje}` : '',
  ].filter(Boolean).join('\n')
}

/** Validates, filters bots, stores, then tells Denis on Telegram. Telegram failing never loses a quote. */
export async function handleQuote(input: unknown, ctx: Ctx): Promise<Result> {
  const parsed = schema.safeParse(input)
  if (!parsed.success) {
    return { status: 400, body: { ok: false, error: parsed.error.issues[0]?.message ?? 'Revisa los datos' } }
  }
  const d = parsed.data
  // bots: answer like a success so they don't learn, but keep and send nothing
  if (d.empresa_web || ctx.now - d.t0 < MIN_FILL_MS) return { status: 200, body: { ok: true } }
  if (limited(ctx.ip, ctx.now)) return { status: 429, body: { ok: false, error: 'Recibimos varios mensajes seguidos. Intenta de nuevo en un minuto o escríbenos por WhatsApp.' } }

  const q: Quote = { nombre: d.nombre, negocio: d.negocio, contacto: d.contacto, solucion: d.solucion, mensaje: d.mensaje, ip: ctx.ip, at: new Date(ctx.now).toISOString() }
  await ctx.store(q)
  try { await ctx.notify(quoteText(q)) } catch { /* saved already; Denis still sees it in the file */ }
  return { status: 200, body: { ok: true } }
}

// ── Production defaults ──
export const quotesFile = () => process.env.QUOTES_FILE || join(homedir(), 'dengo', 'site', 'cotizaciones.jsonl')

export async function storeToFile(q: Quote) {
  const f = quotesFile()
  await mkdir(dirname(f), { recursive: true })
  await appendFile(f, JSON.stringify(q) + '\n', { mode: 0o600 })
}

export async function notifyTelegram(text: string) {
  if (process.env.QUOTES_DRY === '1') return
  const token = process.env.TELEGRAM_TOKEN, chat = process.env.TELEGRAM_CHAT_ID
  if (!token || !chat) throw new Error('Telegram no configurado')
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(8000),
  })
  if (!r.ok) throw new Error(`Telegram respondió ${r.status}`)
}
