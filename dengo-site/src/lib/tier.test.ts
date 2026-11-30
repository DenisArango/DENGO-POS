import { describe, it, expect } from 'vitest'
import { chooseTier } from './tier'

const base = { gpuTier: 3 as const, saveData: false, reducedMotion: false, width: 1440, portrait: false }

describe('chooseTier', () => {
  it('reducir movimiento → mínimo', () => {
    expect(chooseTier({ ...base, reducedMotion: true }).tier).toBe('minimo')
  })
  it('ahorro de datos → mínimo', () => {
    expect(chooseTier({ ...base, saveData: true }).tier).toBe('minimo')
  })
  it('PC con buena GPU → alto horizontal', () => {
    expect(chooseTier(base)).toEqual({ tier: 'alto', orientation: 'horizontal' })
  })
  it('pantalla vertical → medio vertical aunque la GPU sea alta', () => {
    expect(chooseTier({ ...base, portrait: true, width: 430 })).toEqual({ tier: 'medio', orientation: 'vertical' })
  })
  it('GPU modesta en PC → medio horizontal', () => {
    expect(chooseTier({ ...base, gpuTier: 1 })).toEqual({ tier: 'medio', orientation: 'horizontal' })
  })
  it('pantalla angosta horizontal (tablet chica) → medio', () => {
    expect(chooseTier({ ...base, width: 900 }).tier).toBe('medio')
  })
  it('mínimo conserva la orientación para elegir la imagen fija correcta', () => {
    expect(chooseTier({ ...base, portrait: true, reducedMotion: true })).toEqual({ tier: 'minimo', orientation: 'vertical' })
  })
})
