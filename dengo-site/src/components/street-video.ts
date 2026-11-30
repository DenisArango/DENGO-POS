// Plays the street video with the scroll (SequenceCanvas) and keeps the story clock in step.
import { SequenceCanvas } from './SequenceCanvas'
import { chooseTier, readSignals } from '../lib/tier'
import { chapterAt, crossedStop, scrollMap, type Chapter } from '../lib/video'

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
  stopGate(root, map)
}

/** Real stops: when the scroll goes past a stop (in front of a place, its notes, its solution…) the page parks
 *  right there and swallows the scroll inertia for a moment, so a fast flick can't run through the story. */
function stopGate(root: HTMLElement, map: ReturnType<typeof scrollMap>) {
  const LOCK_MS = 700
  let ys: number[] = []
  const measure = () => {
    const top = root.getBoundingClientRect().top + scrollY
    const run = root.offsetHeight - innerHeight
    ys = map.stops.map((_, i) => Math.round(top + (map.centerOf(i) / map.total) * run))
  }
  measure()
  addEventListener('resize', measure)
  let last = scrollY, held = -1, skip = -1, until = 0
  const park = (y: number) => scrollTo({ top: y, behavior: 'instant' as ScrollBehavior })
  const locked = () => performance.now() < until
  const eat = (e: Event) => { if (locked()) e.preventDefault() }
  addEventListener('wheel', eat, { passive: false })
  addEventListener('touchmove', eat, { passive: false })
  addEventListener('keydown', (e) => {
    if (locked() && [' ', 'PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) e.preventDefault()
  })
  addEventListener('scroll', () => {
    const y = scrollY
    if (locked()) { if (Math.abs(y - ys[held]) > 1) park(ys[held]); return }
    if (skip >= 0 && Math.abs(y - ys[skip]) > 40) skip = -1
    const i = crossedStop(last, y, ys, skip, innerHeight * 1.5)
    if (i >= 0) {
      held = skip = i; until = performance.now() + LOCK_MS; last = ys[i]
      park(ys[i]); return
    }
    last = y
  }, { passive: true })
}
