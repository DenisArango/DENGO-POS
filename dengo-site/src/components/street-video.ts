// Plays the street video with the scroll (SequenceCanvas) and keeps the story clock in step.
import { SequenceCanvas } from './SequenceCanvas'
import { chooseTier, readSignals } from '../lib/tier'
import { chapterAt, scrollMap, type Chapter } from '../lib/video'

type ClockChapter = Chapter & { label: string }

export async function boot(root: HTMLElement) {
  const html = document.documentElement
  const canvas = root.querySelector<HTMLCanvasElement>('canvas.video')!
  const clock = root.querySelector<HTMLElement>('.reloj')!
  const chapters = JSON.parse(clock.dataset.capitulos || '[]') as ClockChapter[]
  const moments = [...root.querySelectorAll<HTMLElement>('.momento')]

  const { tier, orientation } = chooseTier(await readSignals())
  root.dataset.tier = tier
  if (tier === 'minimo') return // stills per moment, already in the HTML

  // the video takes the stage before the frames arrive, so the page height is right from the start
  html.classList.add('con-video')
  let seq: SequenceCanvas | null = null
  for (const base of [`/calle/video/${orientation}-${tier}`, `/calle/video/horizontal-${tier}`, '/calle/video/horizontal-medio']) {
    try { seq = await SequenceCanvas.open(canvas, base); root.dataset.video = base; break } catch { /* try the next one */ }
  }
  if (!seq) { html.classList.remove('con-video'); return }
  const sequence = seq
  const map = scrollMap(sequence.manifest.frames, JSON.parse(root.dataset.stops || '[]'), Number(root.dataset.hold || 16))

  // a card lights up when it's in the middle of the screen
  const io = new IntersectionObserver((es) => {
    for (const e of es) e.target.classList.toggle('es-actual', e.isIntersecting)
  }, { rootMargin: '-40% 0px -40% 0px' })
  moments.forEach((m) => io.observe(m))

  let current = ''
  const hora = clock.querySelector<HTMLElement>('.reloj-hora')!
  const lugar = clock.querySelector<HTMLElement>('.reloj-lugar')!
  let ticking = false
  const update = () => {
    ticking = false
    const r = root.getBoundingClientRect()
    const p = Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - innerHeight)))
    const frame = map.frameAt(p * map.total)
    sequence.setFrame(frame)
    canvas.dataset.frame = String(frame)
    const ch = chapterAt(frame, chapters) as ClockChapter
    if (ch && ch.id !== current) {
      current = ch.id
      hora.textContent = ch.clock; lugar.textContent = ch.label
      clock.classList.remove('cambia'); void clock.offsetWidth; clock.classList.add('cambia')
      root.dataset.capitulo = ch.id
    }
  }
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(update) } }, { passive: true })
  addEventListener('resize', update)
  update()
}
