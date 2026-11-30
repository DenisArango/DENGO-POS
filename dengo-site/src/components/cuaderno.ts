// «El cuaderno que se vacía»: a hand-written sales notebook whose ink lifts off the page, particle by particle, and
// lands as the real DENGO till (the same sale, demo data). Scroll drives it; nothing moves on its own.
//   cuaderno(root): root holds <canvas>, a fallback <img data-final> (the capture) and steps [data-paso].

export const LINEAS: [string, string][] = [  // what the shopkeeper wrote: the same sale as the capture
  ['Cuaderno cosido 80 hojas', '8.10'],
  ['Corrector de cinta', '16.00'],
  ['Borrador blanco pequeño', '2.00'],
  ['Regla plástica 30 cm', '5.00'],
  ['Crayones 12 colores', '18.00'],
]

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
/** Scroll progress of a tall section whose stage sticks: 0 when it reaches the top, 1 when it leaves. */
export function progress(top: number, height: number, viewport: number): number {
  return clamp(-top / Math.max(1, height - viewport))
}

const W = 1600, H = 1000  // scene units = the capture's own pixels (16:10)
const INK = [28, 58, 140]

function paper(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#fbf8ec'; ctx.fillRect(0, 0, W, H)
  ctx.strokeStyle = 'rgba(70, 120, 190, 0.22)'; ctx.lineWidth = 2
  for (let x = 40; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke() }
  for (let y = 40; y < H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke() }
  ctx.strokeStyle = 'rgba(200, 60, 60, 0.55)'; ctx.lineWidth = 3
  ctx.beginPath(); ctx.moveTo(200, 0); ctx.lineTo(200, H); ctx.stroke()
}

function ink(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = `rgb(${INK})`; ctx.strokeStyle = `rgb(${INK})`; ctx.textBaseline = 'alphabetic'
  ctx.font = '600 78px Caveat, cursive'; ctx.fillText('Ventas del jueves 26', 240, 125)
  ctx.font = '600 64px Caveat, cursive'
  LINEAS.forEach(([what, q], i) => {
    const y = 245 + i * 100
    ctx.save(); ctx.translate(240, y); ctx.rotate((i % 2 ? 0.6 : -0.5) * Math.PI / 180)
    ctx.fillText(what, 0, 0); ctx.fillText('Q' + q, 1060, 4); ctx.restore()
  })
  ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(1180, 735); ctx.lineTo(1420, 727); ctx.stroke()
  ctx.font = '600 70px Caveat, cursive'; ctx.fillText('Total  Q48.10', 900, 815)
  ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(1110, 795); ctx.lineTo(1330, 790); ctx.stroke()  // crossed out: the sum was wrong
  ctx.fillStyle = 'rgb(185, 50, 40)'; ctx.font = '600 62px Caveat, cursive'; ctx.fillText('¿49.10?', 1340, 880)
  ctx.fillStyle = `rgb(${INK})`; ctx.font = '600 54px Caveat, cursive'
  ctx.fillText('¿quedan crayones en bodega? preguntar', 240, 950)
}

/** Pixels that carry ink (dark or saturated), as [x, y, r, g, b], sampled down to about n points. */
function sample(img: ImageData, n: number, dark: number): number[][] {
  const pts: number[][] = []; const d = img.data
  for (let y = 0; y < img.height; y += 2) for (let x = 0; x < img.width; x += 2) {
    const i = (y * img.width + x) * 4, r = d[i], g = d[i + 1], b = d[i + 2]
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255, sat = (Math.max(r, g, b) - Math.min(r, g, b)) / 255
    if (d[i + 3] > 100 && (lum < dark || sat > 0.35)) pts.push([x, y, r, g, b])  // transparent = no ink
  }
  for (let i = pts.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pts[i], pts[j]] = [pts[j], pts[i]] }
  return pts.slice(0, n)
}

export async function cuaderno(root: HTMLElement) {
  const canvas = root.querySelector('canvas')!, final = root.querySelector<HTMLImageElement>('img[data-final]')!
  const pasos = [...root.querySelectorAll<HTMLElement>('[data-paso]')]
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduced) { root.classList.add('cuaderno--quieto'); return }
  await Promise.all([document.fonts.load('600 64px Caveat'), final.decode().catch(() => {})])

  const off = (draw: (c: CanvasRenderingContext2D) => void) => {
    const c = document.createElement('canvas'); c.width = W; c.height = H
    const x = c.getContext('2d', { willReadFrequently: true })!; draw(x); return { c, x }
  }
  const hoja = off(paper), tinta = off(ink), pantalla = off((c) => c.drawImage(final, 0, 0, W, H))
  const N = innerWidth < 700 ? 4200 : 9000
  const from = sample(tinta.x.getImageData(0, 0, W, H), N, 0.75)
  const to = sample(pantalla.x.getImageData(0, 0, W, H), from.length, 0.55)
  // rows go to rows: pair both sides in reading order, so the list on paper becomes the list on screen
  const order = (p: number[]) => Math.round(p[1] / 24) * W + p[0]
  from.sort((a, b) => order(a) - order(b)); to.sort((a, b) => order(a) - order(b))
  const P = from.map((f, i) => {
    const t = to[i % to.length]
    return { x0: f[0], y0: f[1], x1: t[0], y1: t[1], c: t, lift: 80 + Math.random() * 120, sway: (Math.random() - 0.5) * 70, delay: (f[1] / H) * 0.35 + Math.random() * 0.08 }
  })

  const ctx = canvas.getContext('2d')!
  const size = () => { const r = canvas.getBoundingClientRect(), k = Math.min(2, devicePixelRatio || 1); canvas.width = Math.round(r.width * k); canvas.height = Math.round(r.height * k); draw() }
  let p = 0, drawn = -1
  function draw() {
    const s = canvas.width / W; ctx.setTransform(s, 0, 0, s, 0, 0)
    // 0–.12 the page as it is · .12–.62 the ink lifts and flies · .62–.8 it settles as the screen · .8–1 the real till
    const fly = clamp((p - 0.12) / 0.5), settle = clamp((p - 0.62) / 0.18)
    ctx.globalAlpha = 1; ctx.drawImage(hoja.c, 0, 0)
    ctx.globalAlpha = ease(clamp((p - 0.3) / 0.4)); ctx.fillStyle = '#f8fafc'; ctx.fillRect(0, 0, W, H)  // the paper turns into the screen
    if (fly === 0) { ctx.globalAlpha = 1; ctx.drawImage(tinta.c, 0, 0) }
    else {
      ctx.globalAlpha = 1 - ease(settle) * 0.9
      for (const q of P) {
        const t = ease(clamp((fly - q.delay) / (1 - 0.43)))
        const u = 1 - t, mx = (q.x0 + q.x1) / 2 + q.sway, my = Math.min(q.y0, q.y1) - q.lift
        const x = u * u * q.x0 + 2 * u * t * mx + t * t * q.x1, y = u * u * q.y0 + 2 * u * t * my + t * t * q.y1
        const r = INK[0] + (q.c[2] - INK[0]) * t, g = INK[1] + (q.c[3] - INK[1]) * t, b = INK[2] + (q.c[4] - INK[2]) * t
        ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`; ctx.fillRect(x, y, 2.6, 2.6)
      }
    }
    ctx.globalAlpha = ease(clamp((p - 0.74) / 0.14)); if (ctx.globalAlpha > 0) ctx.drawImage(final, 0, 0, W, H)
    ctx.globalAlpha = 1
    const paso = p < 0.12 ? 0 : p < 0.74 ? 1 : 2
    pasos.forEach((el, i) => el.classList.toggle('activo', i === paso))
    drawn = p
  }
  let raf = 0
  const onScroll = () => {
    if (raf) return
    raf = requestAnimationFrame(() => {
      raf = 0; const r = root.getBoundingClientRect(); p = progress(r.top, r.height, innerHeight)
      if (Math.abs(p - drawn) > 0.0005) draw()
    })
  }
  root.classList.add('cuaderno--vivo')
  size(); onScroll()
  addEventListener('scroll', onScroll, { passive: true }); addEventListener('resize', size)
}
