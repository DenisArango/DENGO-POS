import { describe, it, expect } from 'vitest'
import { progress, LINEAS } from './cuaderno'

describe('cuaderno', () => {
  it('progress goes 0 → 1 while the tall section scrolls past the sticky stage', () => {
    expect(progress(100, 3000, 900)).toBe(0)
    expect(progress(-1050, 3000, 900)).toBeCloseTo(0.5)
    expect(progress(-5000, 3000, 900)).toBe(1)
  })
  it('the notebook holds the same sale as the till capture (Q49.10)', () => {
    const total = LINEAS.reduce((s, [, q]) => s + Number(q), 0)
    expect(total.toFixed(2)).toBe('49.10')
  })
})
