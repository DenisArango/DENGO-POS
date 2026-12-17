import { describe, it, expect } from 'vitest'
import { SITE, SOLUCIONES, PARADAS } from './site'
import { whatsappUrl } from '../lib/whatsapp'

const allText = (o: unknown): string[] =>
  typeof o === 'string' ? [o] : Array.isArray(o) ? o.flatMap(allText) : o && typeof o === 'object' ? Object.values(o).flatMap(allText) : []

describe('contenido del sitio', () => {
  it('nunca dice cuántos somos', () => {
    const bad = /\b(somos|equipo de)\s+(\d+|dos|tres|cuatro)\b|\b(\d+|dos|tres)\s+personas\b/i
    for (const t of allText([SITE, SOLUCIONES, PARADAS])) expect(t, t).not.toMatch(bad)
  })

  it('el único cliente es Variedades Dayana, con nombre y logo', () => {
    expect(SITE.clientes.map(c => c.nombre)).toEqual(['Variedades Dayana'])
    expect(SITE.clientes[0]!.logo).toMatch(/^\/clientes\//)
  })

  it('Mise (restaurantes) ya se vende; Nidu (colegios) sigue en desarrollo, con solo lo confirmado', () => {
    const r = SOLUCIONES.find(s => s.slug === 'restaurantes')!
    const c = SOLUCIONES.find(s => s.slug === 'colegios')!
    // plans and prices approved on 2026-12-17 (mise-by-rengo Docs/21)
    expect(r.estado).toBe('disponible')
    expect(r.funciones).toContain('Sigue funcionando sin internet')
    expect(r.funciones).toContain('Factura electrónica FEL')
    // Nidu phase 1 as in nidu/README.md and PRODUCT.md; the WhatsApp assistant is phase 2
    expect(c.estado).toBe('en-desarrollo')
    expect(c.funciones.at(-1)).toMatch(/más adelante/)
  })

  it('hay 7 soluciones en el orden del diseño', () => {
    expect(SOLUCIONES.map(s => s.slug)).toEqual(['punto-de-venta', 'facturacion-fel', 'paginas-web', 'portales-de-pedidos', 'restaurantes', 'colegios', 'a-la-medida'])
  })

  it('las 5 paradas de la calle enlazan a soluciones que existen', () => {
    expect(PARADAS.map(p => p.lugar)).toEqual(['tienda', 'oficina', 'restaurante', 'colegio', 'farmacia'])
    const slugs = new Set(SOLUCIONES.map(s => s.slug))
    for (const p of PARADAS) for (const e of p.enlaces) expect(slugs.has(e), e).toBe(true)
  })

  it('WhatsApp va al 5568 3004 con el mensaje', () => {
    expect(whatsappUrl('Hola')).toBe('https://wa.me/50255683004?text=Hola')
    expect(whatsappUrl()).toBe('https://wa.me/50255683004')
    expect(SITE.contacto.whatsappLabel).toBe('5568 3004')
    expect(SITE.contacto.email).toBe('arangosierrad@gmail.com')
  })
})
