import { describe, it, expect } from 'vitest'
import { UNIFORMES, contraste, textoSobre, mensajeNidu, TINTA } from './uniforme'

describe('colores del uniforme', () => {
  it('el texto sobre cada color principal pasa WCAG AA (4.5:1)', () => {
    for (const u of UNIFORMES) expect(contraste(u.principal, textoSobre(u.principal)), u.nombre).toBeGreaterThanOrEqual(4.5)
  })
  it('elige tinta sobre colores claros y blanco sobre oscuros', () => {
    expect(textoSobre('#f2b705')).toBe(TINTA)
    expect(textoSobre('#1d3a8a')).toBe('#ffffff')
    expect(contraste('#000000', '#ffffff')).toBeCloseTo(21, 0)
  })
  it('el mensaje de WhatsApp lleva los colores elegidos', () => {
    expect(mensajeNidu()).toBe('Hola DENGO, quiero Nidu en mi colegio. Quisiera una demostración y estar entre los primeros.')
    expect(mensajeNidu(UNIFORMES[1])).toMatch(/Los colores de nuestro uniforme son vino y gris\.$/)
  })
})
