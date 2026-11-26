import { describe, it, expect } from 'vitest'
import { frameForProgress, loadOrder, nearestLoaded, progressForStop, progressForFrame, type Manifest } from './sequence'

const stops = [{ lugar: 'tienda', frame: 40 }, { lugar: 'oficina', frame: 90 }]
const horiz: Manifest = { frames: 240, width: 1920, height: 1080, pattern: 'f%04d.avif', fallback: 'f%04d.webp', stops, camera: 'camera.json' }
const vert: Manifest = { ...horiz, frames: 160, width: 960, height: 1706, stops: [{ lugar: 'tienda', frame: 27 }, { lugar: 'oficina', frame: 60 }] }

describe('secuencia', () => {
  it('progreso → cuadro', () => {
    expect(frameForProgress(0, 240)).toBe(0)
    expect(frameForProgress(1, 240)).toBe(239)
    expect(frameForProgress(0.5, 240)).toBe(120)
    expect(frameForProgress(-0.2, 240)).toBe(0)
    expect(frameForProgress(1.4, 240)).toBe(239)
  })

  it('orden de carga: primero el 0, las paradas y uno de cada 8; cada cuadro una sola vez', () => {
    const o = loadOrder(240, 8, [40, 90])
    expect(o.slice(0, 3)).toEqual([0, 40, 90])
    expect(o.slice(3, 6)).toEqual([8, 16, 24])
    expect(new Set(o).size).toBe(240)
    expect(o.length).toBe(240)
  })

  it('si el cuadro pedido no ha cargado, usa el cargado más cercano', () => {
    expect(nearestLoaded(57, new Set([0, 48, 64]))).toBe(64)
    expect(nearestLoaded(50, new Set([0, 48, 64]))).toBe(48)
    expect(nearestLoaded(48, new Set([0, 48, 64]))).toBe(48)
    expect(nearestLoaded(10, new Set())).toBe(-1)
  })

  it('al girar el celular se conserva el punto de la historia', () => {
    // estando en la tienda (horizontal), el progreso equivalente en vertical cae en la tienda
    const p = progressForStop(horiz, 'tienda')
    expect(frameForProgress(progressForStop(vert, 'tienda'), vert.frames)).toBe(27)
    // entre paradas: el progreso relativo entre tienda y oficina se mantiene
    const mid = progressForFrame(horiz, 65) // a mitad entre 40 y 90
    const f = frameForProgress(mid, vert.frames)
    expect(f).toBeGreaterThanOrEqual(27)
    expect(f).toBeLessThanOrEqual(60)
    expect(Math.abs(f - (27 + 60) / 2)).toBeLessThanOrEqual(2)
    expect(p).toBeCloseTo(40 / 239, 5)
  })
})
