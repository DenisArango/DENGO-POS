// Nidu page: a drop of ink falls on the notebook and spreads into the school's colour; the visitor picks the
// colours of their uniform and the sample app paints itself; the pointer writes in ink on the first page.
// Everything here is decoration over content that already reads without JavaScript.
import { UNIFORMES, textoSobre, mensajeNidu, type Uniforme } from '../../lib/uniforme'
import { whatsappUrl } from '../../lib/whatsapp'

const quieto = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export function pintar(root: HTMLElement, u: Uniforme) {
  root.style.setProperty('--c1', u.principal)
  root.style.setProperty('--c2', u.secundario)
  root.style.setProperty('--c1-texto', textoSobre(u.principal))
  root.style.setProperty('--c2-texto', textoSobre(u.secundario))
  root.dataset.uniforme = u.id
}

/** Swatches: a drop falls on the app's header and the new colour spreads from where it lands. */
export function muestrario(pagina: HTMLElement) {
  const botones = pagina.querySelectorAll<HTMLButtonElement>('[data-uniforme]')
  const celular = pagina.querySelector<HTMLElement>('.n-celular')
  const pedir = pagina.querySelectorAll<HTMLAnchorElement>('[data-pedir-nidu]')
  const nombre = pagina.querySelector<HTMLElement>('[data-uniforme-nombre]')
  if (!botones.length || !celular) return
  const cabeza = celular.querySelector<HTMLElement>('.n-app-cabeza')!
  const gota = celular.querySelector<HTMLElement>('.n-gota-app')!
  let ocupado = false

  botones.forEach((b) => b.addEventListener('click', async () => {
    const u = UNIFORMES.find((x) => x.id === b.dataset.uniforme)
    if (!u || ocupado || pagina.dataset.uniforme === u.id) return
    botones.forEach((x) => x.setAttribute('aria-pressed', String(x === b)))
    if (nombre) nombre.textContent = u.nombre
    pedir.forEach((a) => { a.href = whatsappUrl(mensajeNidu(u)) })
    if (quieto()) { pintar(pagina, u); return }
    ocupado = true
    // the drop falls onto the header…
    gota.style.setProperty('--gota', u.principal)
    await gota.animate(
      [{ transform: 'translate(-50%, -180px) scale(0.8, 1.3)', opacity: 1 }, { transform: 'translate(-50%, 0) scale(1, 1.1)', opacity: 1, offset: 0.85 }, { transform: 'translate(-50%, 0) scale(2.2, 0.2)', opacity: 0 }],
      { duration: 620, easing: 'cubic-bezier(.55, 0, 1, .45)' },
    ).finished
    // …and the ink spreads across it, then the whole app takes the colour
    const tinta = document.createElement('span')
    tinta.className = 'n-tinta-nueva'
    tinta.style.background = u.principal
    cabeza.append(tinta)
    await tinta.animate(
      [{ clipPath: 'circle(0% at 50% 10%)' }, { clipPath: 'circle(150% at 50% 10%)' }],
      { duration: 900, easing: 'cubic-bezier(.16, 1, .3, 1)' },
    ).finished
    pintar(pagina, u)
    tinta.remove()
    ocupado = false
  }))
}

/** The first page: the ink drop lands next to the headline; then the pointer becomes a pen. */
export function portada(hero: HTMLElement) {
  if (quieto()) { hero.classList.add('n-hero--quieto'); return }
  hero.classList.add('n-hero--vivo')
  const fino = matchMedia('(pointer: fine)').matches
  const ahorro = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
  const canvas = hero.querySelector<HTMLCanvasElement>('.n-pluma')
  if (!canvas || !fino || ahorro) return
  const ctx = canvas.getContext('2d')!
  const dpr = Math.min(devicePixelRatio || 1, 2)
  const medir = () => {
    const r = hero.getBoundingClientRect()
    canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr)
    canvas.style.width = `${r.width}px`; canvas.style.height = `${r.height}px`
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }
  medir(); addEventListener('resize', medir)
  // a fountain-pen line: thin when it runs, thicker when it slows down, and it dries (fades) over a few seconds
  type Punto = { x: number; y: number; t: number; w: number }
  let trazo: Punto[] = []
  let corriendo = false
  hero.addEventListener('pointermove', (e) => {
    const r = hero.getBoundingClientRect()
    const x = e.clientX - r.left, y = e.clientY - r.top
    const ultimo = trazo.at(-1)
    const v = ultimo ? Math.hypot(x - ultimo.x, y - ultimo.y) : 0
    if (ultimo && v < 2) return
    trazo.push({ x, y, t: performance.now(), w: Math.max(0.8, 3.2 - v * 0.06) })
    if (!corriendo) { corriendo = true; requestAnimationFrame(dibujar) }
  }, { passive: true })
  hero.addEventListener('pointerleave', () => trazo.push({ x: NaN, y: NaN, t: performance.now(), w: 0 }))
  const color = getComputedStyle(hero).getPropertyValue('--tinta').trim() || '#1d2f6f'
  function dibujar(ahora: number) {
    trazo = trazo.filter((p) => ahora - p.t < 2600)
    ctx.clearRect(0, 0, canvas!.width, canvas!.height)
    ctx.lineCap = 'round'; ctx.strokeStyle = color
    for (let i = 1; i < trazo.length; i++) {
      const a = trazo[i - 1], b = trazo[i]
      if (Number.isNaN(a.x) || Number.isNaN(b.x)) continue
      ctx.globalAlpha = Math.max(0, 1 - (ahora - b.t) / 2600) * 0.5
      ctx.lineWidth = b.w
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke()
    }
    if (trazo.length) requestAnimationFrame(dibujar); else corriendo = false
  }
}

/** Scenes that play once when they come into view (the list is taken, the homework is handed in, the report card prints). */
export function alVer() {
  const animar = !quieto()
  const io = new IntersectionObserver((es) => {
    for (const e of es) {
      if (!e.isIntersecting) continue
      io.unobserve(e.target)
      e.target.classList.add('visto')
      const reloj = e.target.querySelector<HTMLElement>('[data-reloj]')
      if (reloj && animar) {
        const fin = Number(reloj.dataset.reloj), t0 = performance.now() + 300
        const paso = (t: number) => {
          const s = Math.min(fin, Math.max(0, Math.floor(((t - t0) / 2600) * fin)))
          reloj.textContent = `00:${String(s).padStart(2, '0')}`
          if (s < fin) requestAnimationFrame(paso)
        }
        requestAnimationFrame(paso)
      }
    }
  }, { rootMargin: '0px 0px -30% 0px' })
  document.querySelectorAll<HTMLElement>('[data-al-ver]').forEach((el) => { if (animar) el.classList.add('espera'); io.observe(el) })
}
