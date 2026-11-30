import { describe, it, expect, vi } from 'vitest'
import { handleQuote, resetRateLimit, type Quote } from './quotes'

const NOW = 1_800_000_000_000
const valid = { nombre: 'Ana López', negocio: 'Tienda Ana', contacto: '5555 1234', solucion: 'punto-de-venta', mensaje: 'Quiero cotizar', empresa_web: '', t0: NOW - 10_000 }
const ctx = (over: Partial<Parameters<typeof handleQuote>[1]> = {}) => ({
  ip: '1.2.3.4', now: NOW,
  store: vi.fn(async (_q: Quote) => {}),
  notify: vi.fn(async (_t: string) => {}),
  ...over,
})

describe('handleQuote', () => {
  it('guarda y avisa por Telegram una cotización válida', async () => {
    resetRateLimit()
    const c = ctx()
    const r = await handleQuote(valid, c)
    expect(r.status).toBe(200)
    expect(r.body.ok).toBe(true)
    expect(c.store).toHaveBeenCalledTimes(1)
    expect(c.notify).toHaveBeenCalledTimes(1)
    const text = vi.mocked(c.notify).mock.calls[0]![0]
    expect(text).toContain('Ana López')
    expect(text).toContain('5555 1234')
    expect(text).toContain('Punto de venta')
  })

  it('si Telegram falla, igual queda guardada y el visitante ve «recibido»', async () => {
    resetRateLimit()
    const c = ctx({ notify: vi.fn(async () => { throw new Error('telegram caído') }) })
    const r = await handleQuote(valid, c)
    expect(r.status).toBe(200)
    expect(r.body.ok).toBe(true)
    expect(c.store).toHaveBeenCalledTimes(1)
  })

  it('campo trampa lleno: responde ok sin guardar ni avisar', async () => {
    resetRateLimit()
    const c = ctx()
    const r = await handleQuote({ ...valid, empresa_web: 'spam.com' }, c)
    expect(r.status).toBe(200)
    expect(c.store).not.toHaveBeenCalled()
    expect(c.notify).not.toHaveBeenCalled()
  })

  it('llenado en menos de 3 s: igual que trampa', async () => {
    resetRateLimit()
    const c = ctx()
    const r = await handleQuote({ ...valid, t0: NOW - 1500 }, c)
    expect(r.status).toBe(200)
    expect(c.store).not.toHaveBeenCalled()
  })

  it('el 6º envío de la misma IP en un minuto se rechaza', async () => {
    resetRateLimit()
    const c = ctx()
    for (let i = 0; i < 5; i++) expect((await handleQuote(valid, c)).status).toBe(200)
    const r = await handleQuote(valid, c)
    expect(r.status).toBe(429)
    expect(c.store).toHaveBeenCalledTimes(5)
  })

  it('sin contacto: 400 con mensaje en español', async () => {
    resetRateLimit()
    const c = ctx()
    const r = await handleQuote({ ...valid, contacto: '' }, c)
    expect(r.status).toBe(400)
    expect(r.body.error).toMatch(/tel[eé]fono|correo/i)
    expect(c.store).not.toHaveBeenCalled()
  })

  it('solución desconocida: 400', async () => {
    resetRateLimit()
    const r = await handleQuote({ ...valid, solucion: 'cohetes' }, ctx())
    expect(r.status).toBe(400)
  })
})
