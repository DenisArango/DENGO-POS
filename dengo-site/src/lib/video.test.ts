import { describe, it, expect } from 'vitest'
import { chaptersFromTimeline, chapterAt, scrollShare, crossedStop } from './video'

const timeline = {
  frames: 777,
  marks: { intro: 0, tienda: 60, oficina: 156, amanecer: 540, crece: 584, fin: 776 },
  clock: { intro: '7:40 p. m.', tienda: '8:05 p. m.', oficina: '8:40 p. m.', amanecer: '6:00 a. m.', crece: '7:00 a. m.' },
}

describe('capítulos del video', () => {
  it('pasa las marcas de Blender a cuadros de la secuencia (se renderizó 1 de cada 2)', () => {
    const ch = chaptersFromTimeline(timeline, 2)
    expect(ch.map((c) => c.id)).toEqual(['intro', 'tienda', 'oficina', 'amanecer', 'crece'])
    expect(ch[1]).toEqual({ id: 'tienda', frame: 30, clock: '8:05 p. m.' })
    expect(ch[3].frame).toBe(270)
  })

  it('el capítulo actual es el último que ya empezó', () => {
    const ch = chaptersFromTimeline(timeline, 2)
    expect(chapterAt(0, ch).id).toBe('intro')
    expect(chapterAt(29, ch).id).toBe('intro')
    expect(chapterAt(30, ch).id).toBe('tienda')
    expect(chapterAt(388, ch).id).toBe('crece')
  })

  it('cada texto se ubica en el scroll donde ocurre su cuadro', () => {
    expect(scrollShare(0, 389)).toBe(0)
    expect(scrollShare(388, 389)).toBe(1)
    expect(scrollShare(194, 389)).toBeCloseTo(0.5, 2)
  })
})

import { scrollMap } from './video'

describe('topes del scroll', () => {
  // 100 frames, stops at frames 20 and 60, each holding for 10 scroll units
  const m = scrollMap(100, [20, 60], 10)

  it('el recorrido total suma los cuadros y las pausas', () => {
    expect(m.total).toBe(99 + 20)
  })

  it('antes del primer tope el video avanza normal', () => {
    expect(m.frameAt(0)).toBe(0)
    expect(m.frameAt(15)).toBe(15)
  })

  it('en el tope el video se queda quieto mientras sigues bajando', () => {
    expect(m.frameAt(20)).toBe(20)
    expect(m.frameAt(25)).toBe(20)
    expect(m.frameAt(30)).toBe(20)
    expect(m.frameAt(31)).toBe(21)
  })

  it('después de cada tope sigue donde se quedó', () => {
    expect(m.frameAt(70)).toBe(60)
    expect(m.frameAt(80)).toBe(60)
    expect(m.frameAt(81)).toBe(61)
    expect(m.frameAt(m.total)).toBe(99)
  })

  it('cada tarjeta va al centro de su pausa', () => {
    expect(m.centerOf(0)).toBe(25)
    expect(m.centerOf(1)).toBe(75)
  })
})

describe('crossedStop', () => {
  const ys = [100, 300, 500]

  it('bajando, se detiene en el primer tope que cruza', () => {
    expect(crossedStop(50, 120, ys)).toBe(0)
    expect(crossedStop(50, 350, ys)).toBe(0)
    expect(crossedStop(120, 350, ys)).toBe(1)
  })

  it('subiendo, también', () => {
    expect(crossedStop(550, 280, ys)).toBe(2)
    expect(crossedStop(250, 50, ys)).toBe(0)
  })

  it('sin cruzar nada no hay tope', () => {
    expect(crossedStop(120, 200, ys)).toBe(-1)
    expect(crossedStop(200, 200, ys)).toBe(-1)
  })

  it('el tope recién soltado no vuelve a atrapar', () => {
    expect(crossedStop(100, 140, ys, 0)).toBe(-1)
    expect(crossedStop(100, 320, ys, 0)).toBe(1)
  })

  it('un salto grande (un enlace a otra parte) no se detiene', () => {
    expect(crossedStop(0, 2000, ys, -1, 900)).toBe(-1)
  })
})
