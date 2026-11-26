import { describe, it, expect } from 'vitest'
import { storyAt, blenderToThree, coverFov, lerpCamera, noteState, type Key } from './story'

const cam = (x: number) => ({ position: [x, -5, 2] as [number, number, number], target: [x + 6, 2, 3] as [number, number, number], lens: 30, fov: 40 })
const keys: Key[] = [
  { id: 'intro', stop: null, lit: [], camera: cam(0), hexa: [26, -3, 10] },
  { id: 'tienda_off', stop: 'tienda', lit: [], camera: cam(4), hexa: [13, -2, 7] },
  { id: 'tienda_on', stop: 'tienda', lit: ['tienda'], camera: cam(4), hexa: [13, -2, 7] },
  { id: 'amanecer', stop: null, lit: ['tienda'], camera: cam(50), hexa: [70, -1, 9] },
]

describe('historia de la calle', () => {
  it('cada llave tiene su punto del scroll y ahí se queda quieta un rato', () => {
    expect(storyAt(0, 4)).toEqual({ a: 0, b: 1, t: 0 })
    expect(storyAt(1 / 3, 4)).toEqual({ a: 1, b: 2, t: 0 })
    expect(storyAt(1, 4)).toEqual({ a: 3, b: 3, t: 0 })
    // a little after a key it still holds (plateau), then eases into the next
    expect(storyAt(1 / 3 + 0.05, 4).t).toBe(0)
    const mid = storyAt(0.5, 4)
    expect(mid.a).toBe(1); expect(mid.t).toBeCloseTo(0.5, 5)
  })

  it('fuera de rango se sujeta a los extremos', () => {
    expect(storyAt(-1, 4)).toEqual({ a: 0, b: 1, t: 0 })
    expect(storyAt(2, 4)).toEqual({ a: 3, b: 3, t: 0 })
  })

  it('Blender (Z arriba) → Three (Y arriba)', () => {
    expect(blenderToThree([1, 2, 3])).toEqual([1, 3, -2])
  })

  it('la cámara se recorta igual que la foto en pantallas más anchas', () => {
    expect(coverFov(40, 16 / 9, 16 / 9)).toBeCloseTo(40, 5)
    expect(coverFov(40, 16 / 9, 9 / 16)).toBeCloseTo(40, 5) // narrower screen: sides are cropped, vertical fov stays
    expect(coverFov(40, 16 / 9, 21 / 9)).toBeLessThan(40) // wider screen: top/bottom cropped
  })

  it('interpola la cámara entre dos llaves', () => {
    const c = lerpCamera(keys[0].camera, keys[3].camera, 0.5)
    expect(c.position[0]).toBeCloseTo(25, 5)
    expect(c.fov).toBeCloseTo(40, 5)
  })

  it('las notas de un lugar se las traga el hexágono al encenderse', () => {
    // before the shop lights up: notes there
    expect(noteState('tienda', keys, { a: 1, b: 2, t: 0 })).toEqual({ visible: true, absorb: 0 })
    // half way through lighting it: flying into the hexagon
    expect(noteState('tienda', keys, { a: 1, b: 2, t: 0.5 })).toEqual({ visible: true, absorb: 0.5 })
    // once lit: gone
    expect(noteState('tienda', keys, { a: 2, b: 3, t: 0.3 })).toEqual({ visible: false, absorb: 1 })
    // other places keep theirs
    expect(noteState('farmacia', keys, { a: 2, b: 3, t: 0.3 })).toEqual({ visible: true, absorb: 0 })
  })
})
