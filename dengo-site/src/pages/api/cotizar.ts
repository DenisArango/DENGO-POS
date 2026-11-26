import type { APIRoute } from 'astro'
import { handleQuote, storeToFile, notifyTelegram } from '../../lib/quotes'

export const prerender = false

export const POST: APIRoute = async ({ request, clientAddress }) => {
  let input: unknown
  const type = request.headers.get('content-type') ?? ''
  try {
    input = type.includes('application/json') ? await request.json() : Object.fromEntries(await request.formData())
  } catch {
    return Response.json({ ok: false, error: 'Revisa los datos' }, { status: 400 })
  }
  // behind Caddy the real visitor is in X-Forwarded-For
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || clientAddress
  const r = await handleQuote(input, { ip, now: Date.now(), store: storeToFile, notify: notifyTelegram })
  return Response.json(r.body, { status: r.status })
}
