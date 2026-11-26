import { describe, it, expect } from 'vitest'
import { chaptersFromTimeline, chapterAt, scrollShare } from './video'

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
