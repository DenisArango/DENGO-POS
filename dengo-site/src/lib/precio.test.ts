import { describe, it, expect } from 'vitest'
import { calcular, limpiar, mensajePlan, type Plan } from './precio'

const plan = (p: Partial<Plan> = {}): Plan => ({ sucursales: 1, fel: 0, ia: 0, portal: 0, web: false, anual: false, ...p })

describe('calcular', () => {
  it('lo más básico es Q300 al mes con una sucursal, más la implementación', () => {
    const r = calcular(plan())
    expect(r.mensual).toBe(300)
    expect(r.mensuales).toHaveLength(1)
    expect(r.unicos.map((l) => l.monto)).toEqual([700])
    expect(r.primerAno).toBe(300 * 12 + 700)
    expect(r.desdeSegundoAno).toBe(3600)
  })

  it('cada sucursal extra suma Q50', () => {
    expect(calcular(plan({ sucursales: 3 })).mensual).toBe(400)
  })

  it('cada paquete de 2,500 facturas al año y de 50 preguntas suma Q50', () => {
    const r = calcular(plan({ sucursales: 2, fel: 2, ia: 1 }))
    expect(r.mensual).toBe(300 + 50 + 100 + 50)
    expect(r.mensuales.map((l) => l.detalle)).toEqual(['incluye 1 sucursal', '1 × Q50', '5,000 facturas al año', '50 preguntas al mes'])
  })

  it('el portal se paga solo en sus meses de temporada, con su propia implementación', () => {
    const r = calcular(plan({ portal: 4 }))
    expect(r.mensual).toBe(300)
    expect(r.temporada[0].monto).toBe(1000)
    expect(r.unicos.map((l) => l.monto)).toEqual([700, 600])
    expect(r.primerAno).toBe(3600 + 1000 + 1300)
    expect(r.desdeSegundoAno).toBe(4600)
  })

  it('con contrato de 12 meses, los 2 primeros meses son gratis (solo el primer año)', () => {
    const r = calcular(plan({ fel: 1, anual: true }))
    expect(r.descuento).toBe(700)
    expect(r.primerAno).toBe(350 * 10 + 700)
    expect(r.desdeSegundoAno).toBe(4200)
  })
})

describe('limpiar', () => {
  it('no baja de una sucursal ni de cero, y redondea', () => {
    expect(limpiar(plan({ sucursales: 0, fel: -3, ia: 1.6, portal: 40 }))).toEqual(plan({ ia: 2, portal: 12 }))
    expect(limpiar(plan({ sucursales: NaN, fel: 999 }))).toEqual(plan({ fel: 20 }))
  })
})

describe('mensajePlan', () => {
  it('describe el plan y los totales', () => {
    expect(mensajePlan(plan())).toBe('Hola DENGO, quiero el punto de venta con 1 sucursal. En la calculadora me sale Q300 al mes y Q4,300 el primer año.')
    expect(mensajePlan(plan({ sucursales: 2, fel: 1, ia: 1, portal: 3, web: true, anual: true }))).toBe(
      'Hola DENGO, quiero el punto de venta con 2 sucursales, facturación FEL (2,500 facturas al año), analista con IA (50 preguntas al mes) y portal de pedidos y listas (3 meses al año), con contrato de 12 meses. En la calculadora me sale Q450 al mes y Q6,550 el primer año. También me interesa una página web.',
    )
  })
})
