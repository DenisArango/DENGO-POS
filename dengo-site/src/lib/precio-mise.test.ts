import { describe, it, expect } from 'vitest'
import { calcularMise, limpiarMise, mensajeMise, sucursalesExtra, ticketMiseHtml, type PlanMise } from './precio-mise'

const plan = (p: Partial<PlanMise> = {}): PlanMise => ({ plan: 'pro', sucursales: 1, ia: 0, anual: false, ...p })

describe('calcularMise', () => {
  it('los tres planes: Q300, Q325 y Q350 al mes, más Q900 de implementación pagando cada mes', () => {
    expect(calcularMise(plan({ plan: 'basico' })).mensual).toBe(300)
    expect(calcularMise(plan({ plan: 'pro' })).mensual).toBe(325)
    const fel = calcularMise(plan({ plan: 'pro-fel' }))
    expect(fel.mensual).toBe(350)
    expect(fel.mensuales[0].detalle).toBe('1 sucursal + 2,000 facturas al año')
    expect(fel.unicos.map((l) => l.monto)).toEqual([900])
    expect(fel.primerAno).toBe(350 * 12 + 900)
  })

  it('el año paga 10 meses y la implementación baja a Q700 (doc 21 §5.1)', () => {
    expect(calcularMise(plan({ plan: 'basico', anual: true })).primerAno).toBe(3700)
    const pro = calcularMise(plan({ anual: true }))
    expect(pro.cuota.monto).toBe(3250)
    expect(pro.primerAno).toBe(3950)
    expect(pro.ahorroAnual).toBe(850)
    expect(calcularMise(plan({ plan: 'pro-fel', anual: true })).primerAno).toBe(4200)
    expect(calcularMise(plan({ plan: 'pro-fel' })).ahorroAnual).toBe(900)
  })

  it('la 2.ª sucursal suma Q150 y cada una desde la 3.ª, Q100 (doc 21 §6.2)', () => {
    expect([1, 2, 3, 4, 5].map((n) => sucursalesExtra(n))).toEqual([0, 150, 250, 350, 450])
    expect([1, 2, 3, 4, 5].map((n) => calcularMise(plan({ sucursales: n })).mensual)).toEqual([325, 475, 575, 675, 775])
    expect(calcularMise(plan({ plan: 'pro-fel', sucursales: 3 })).mensual).toBe(600)
    expect(calcularMise(plan({ sucursales: 4 })).mensuales.map((l) => l.concepto)).toEqual(['Mise Pro', '2.ª sucursal', 'Sucursales 3.ª a 4.ª'])
  })

  it('las sucursales también llevan sus 2 meses gratis en el anual', () => {
    expect(calcularMise(plan({ sucursales: 2, anual: true })).cuota.monto).toBe(4750)
  })

  it('cada paquete de 100 preguntas al asistente es un pago único de Q100', () => {
    const r = calcularMise(plan({ ia: 2 }))
    expect(r.mensual).toBe(325)
    expect(r.unicos[1]).toEqual({ concepto: 'Asistente con IA', detalle: '200 preguntas', monto: 200 })
    expect(r.primerAno).toBe(325 * 12 + 900 + 200)
  })
})

describe('limpiarMise', () => {
  it('el Básico no tiene sucursales extra ni asistente', () => {
    expect(limpiarMise(plan({ plan: 'basico', sucursales: 4, ia: 3 }))).toEqual(plan({ plan: 'basico' }))
  })
  it('respeta los límites y redondea', () => {
    expect(limpiarMise(plan({ sucursales: 0, ia: -2 }))).toEqual(plan())
    expect(limpiarMise(plan({ sucursales: NaN, ia: 1.6 }))).toEqual(plan({ ia: 2 }))
    expect(limpiarMise(plan({ sucursales: 99, ia: 99 }))).toEqual(plan({ sucursales: 20, ia: 10 }))
  })
})

describe('mensajeMise', () => {
  it('describe el plan y los totales', () => {
    expect(mensajeMise(plan())).toBe(
      'Hola DENGO, tengo un restaurante y quiero Mise Pro con 1 sucursal, pagando cada mes. En la calculadora me sale Q325 al mes y Q4,800 el primer año con la implementación.',
    )
    expect(mensajeMise(plan({ plan: 'pro-fel', sucursales: 2, ia: 1, anual: true }))).toBe(
      'Hola DENGO, tengo un restaurante y quiero Mise Pro con facturación con 2 sucursales y 100 preguntas al asistente con IA, pagando el año (2 meses gratis). En la calculadora me sale Q500 al mes y Q5,800 el primer año con la implementación.',
    )
  })
})

describe('ticketMiseHtml', () => {
  it('muestra el total, el primer año y el ahorro del anual', () => {
    const t = ticketMiseHtml(plan())
    expect(t).toContain('<span data-total>Q325</span>')
    expect(t).toContain('<span data-ano>Q4,800</span>')
    expect(t).toContain('Pagando el año te ahorrarías Q850')
    expect(ticketMiseHtml(plan({ anual: true }))).toContain('Te ahorras Q850 frente a pagar cada mes')
  })
})
