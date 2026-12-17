// Mise hero: «todo en su lugar». One drop of herb oil falls onto the plate, its ripple reveals the headline, and
// the prep that is scattered over the table goes back to its bowl wherever the pointer (or a finger) passes.
// Tiers (lib/tier.ts): minimo draws the finished table once and never animates; medio uses fewer pieces.
import type { Tier } from '../../lib/tier'

type Forma = 'hoja' | 'semilla' | 'aro' | 'pepita' | 'grano'
interface Ingrediente { forma: Forma; color: string; tam: [number, number]; cuantos: number }
// everything in the Botanical Graphite palette: salvia, musgo, lino, hueso
const INGREDIENTES: Ingrediente[] = [
  { forma: 'hoja', color: '#7d9a83', tam: [4, 7], cuantos: 0.24 }, // cilantro
  { forma: 'semilla', color: '#e9e5d8', tam: [1.6, 2.6], cuantos: 0.22 }, // ajonjolí
  { forma: 'aro', color: '#d9d4c3', tam: [4, 7], cuantos: 0.14 }, // cebolla
  { forma: 'pepita', color: '#a5a58d', tam: [2.4, 3.6], cuantos: 0.22 }, // pepitoria
  { forma: 'grano', color: '#f8f7f2', tam: [1, 1.7], cuantos: 0.18 }, // sal
]

interface Pieza {
  x: number; y: number; vx: number; vy: number; hx: number; hy: number
  a: number; ha: number; va: number; r: number; t: number; llamada: boolean; fase: number
}

export function miseHero(root: HTMLElement, tier: Tier, gsap: typeof import('gsap').gsap | null) {
  const canvas = root.querySelector<HTMLCanvasElement>('canvas')!
  const plato = root.querySelector<HTMLElement>('.m-plato')!
  const texto = root.querySelector<HTMLElement>('.m-hero-texto')!
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const quieto = tier === 'minimo' || !gsap
  const total = tier === 'alto' ? 460 : 240
  const dpr = Math.min(devicePixelRatio || 1, tier === 'alto' ? 2 : 1.5)
  let W = 0, H = 0
  let piezas: Pieza[] = []
  let cuencos: { x: number; y: number; rx: number; ry: number }[] = []

  const azar = (a: number, b: number) => a + Math.random() * (b - a)

  function medir() {
    const r = root.getBoundingClientRect()
    W = r.width; H = r.height
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr)
    canvas.style.width = `${W}px`; canvas.style.height = `${H}px`
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0)
    // the bowls sit around the plate, like a cook's mise en place
    const p = plato.getBoundingClientRect()
    const cx = p.left - r.left + p.width / 2
    const cy = p.top - r.top + p.height * 0.7
    const R = p.width * 0.5
    const angulos = [198, 232, 270, 308, 342].map((g) => (g * Math.PI) / 180)
    const rb = Math.max(22, R * 0.17)
    cuencos = angulos.map((g) => ({ x: cx + Math.cos(g) * R * 1.12, y: cy + Math.sin(g) * R * 0.95, rx: rb, ry: rb * 0.5 }))
  }

  function sembrar() {
    const t = texto.getBoundingClientRect(), r = root.getBoundingClientRect()
    const libre = (x: number, y: number) => !(x > t.left - r.left - 20 && x < t.right - r.left + 20 && y > t.top - r.top - 10 && y < t.bottom - r.top + 10)
    piezas = []
    INGREDIENTES.forEach((ing, t) => {
      const n = Math.round(total * ing.cuantos)
      const c = cuencos[t]
      for (let i = 0; i < n; i++) {
        // home: a little heap, denser in the middle of the bowl
        const ang = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * 0.78
        const hx = c.x + Math.cos(ang) * c.rx * d, hy = c.y + Math.sin(ang) * c.ry * d - (1 - d) * c.ry * 0.5
        let x = 0, y = 0, k = 0
        do { x = azar(0, W); y = azar(70, H); k++ } while (!libre(x, y) && k < 12)
        piezas.push({ x, y, vx: 0, vy: 0, hx, hy, a: azar(0, Math.PI * 2), ha: azar(0, Math.PI * 2), va: azar(-0.02, 0.02),
          r: azar(...ing.tam), t, llamada: false, fase: azar(0, 1000) })
      }
    })
  }

  function dibujarPieza(p: Pieza, alfa: number) {
    const ing = INGREDIENTES[p.t]
    const c = ctx!
    c.save(); c.translate(p.x, p.y); c.rotate(p.a); c.globalAlpha = alfa
    c.fillStyle = ing.color; c.strokeStyle = ing.color
    switch (ing.forma) {
      case 'hoja':
        c.beginPath(); c.ellipse(0, 0, p.r, p.r * 0.55, 0, 0, Math.PI * 2); c.fill()
        c.globalAlpha = alfa * 0.5; c.strokeStyle = '#3d5449'; c.lineWidth = 0.7
        c.beginPath(); c.moveTo(-p.r * 0.8, 0); c.lineTo(p.r * 0.8, 0); c.stroke(); break
      case 'semilla': c.beginPath(); c.ellipse(0, 0, p.r * 1.5, p.r * 0.8, 0, 0, Math.PI * 2); c.fill(); break
      case 'aro': c.lineWidth = 1.2; c.beginPath(); c.ellipse(0, 0, p.r, p.r * 0.8, 0, 0, Math.PI * 2); c.stroke(); break
      case 'pepita': c.beginPath(); c.ellipse(0, 0, p.r * 1.3, p.r * 0.75, 0, 0, Math.PI * 2); c.fill(); break
      case 'grano': c.fillRect(-p.r, -p.r, p.r * 2, p.r * 2); break
    }
    c.restore()
  }

  function dibujarCuencos(llenos: number[]) {
    const c = ctx!
    cuencos.forEach((b, i) => {
      c.save()
      // the bowl: a ceramic rim catching the light
      c.globalAlpha = 0.16 + llenos[i] * 0.2
      c.fillStyle = '#0f1a18'
      c.beginPath(); c.ellipse(b.x, b.y + b.ry * 0.35, b.rx * 1.05, b.ry * 1.05, 0, 0, Math.PI * 2); c.fill()
      c.globalAlpha = 0.22 + llenos[i] * 0.4
      c.strokeStyle = '#e9e5d8'; c.lineWidth = 1.2
      c.beginPath(); c.ellipse(b.x, b.y, b.rx, b.ry, 0, 0, Math.PI * 2); c.stroke()
      c.restore()
    })
  }

  let ultimo = performance.now()
  let corriendo = false, visible = true
  const llenos = INGREDIENTES.map(() => 0)

  function cuadro(ahora: number) {
    const dt = Math.min(2.5, (ahora - ultimo) / 16.7)
    ultimo = ahora
    const c = ctx!
    c.clearRect(0, 0, W, H)
    const enCasa = INGREDIENTES.map(() => 0), cuantos = INGREDIENTES.map(() => 0)
    let quietas = 0
    for (const p of piezas) {
      cuantos[p.t]++
      if (p.llamada) {
        // a spring toward its place in the bowl, with a little overshoot
        p.vx += (p.hx - p.x) * 0.018 * dt; p.vy += (p.hy - p.y) * 0.018 * dt
        p.vx *= Math.pow(0.84, dt); p.vy *= Math.pow(0.84, dt)
        p.a += (p.ha - p.a) * 0.08 * dt
        const d = Math.abs(p.hx - p.x) + Math.abs(p.hy - p.y)
        if (d < 2) { enCasa[p.t]++; if (Math.abs(p.vx) + Math.abs(p.vy) < 0.05) quietas++ }
      } else {
        // scattered: a slow drift, like crumbs on a table that someone keeps bumping
        p.fase += 0.006 * dt
        p.vx += Math.sin(p.fase * 1.3 + p.hx) * 0.004 * dt; p.vy += Math.cos(p.fase + p.hy) * 0.004 * dt
        p.vx *= 0.98; p.vy *= 0.98; p.a += p.va * dt
      }
      p.x += p.vx * dt; p.y += p.vy * dt
    }
    INGREDIENTES.forEach((_, i) => { llenos[i] += ((cuantos[i] ? enCasa[i] / cuantos[i] : 0) - llenos[i]) * 0.1 })
    dibujarCuencos(llenos)
    for (const p of piezas) dibujarPieza(p, p.llamada ? 0.95 : 0.55)
    if (quietas === piezas.length) { corriendo = false; return } // all in place: stop spending battery
    if (visible) requestAnimationFrame(cuadro); else corriendo = false
  }
  const arrancar = () => { if (!corriendo && visible && !quieto) { corriendo = true; ultimo = performance.now(); requestAnimationFrame(cuadro) } }

  function llamar(x: number, y: number, radio: number) {
    let alguna = false
    for (const p of piezas) {
      if (p.llamada) continue
      const dx = p.x - x, dy = p.y - y
      if (dx * dx + dy * dy < radio * radio) { p.llamada = true; p.vx += dx * 0.02; p.vy += dy * 0.02; alguna = true }
    }
    if (alguna) { root.classList.add('m-hero--tocado'); arrancar() }
  }

  function ordenarTodo() {
    for (const p of piezas) { p.llamada = true; p.x = p.hx; p.y = p.hy; p.a = p.ha; p.vx = p.vy = 0 }
    ctx!.clearRect(0, 0, W, H)
    dibujarCuencos(INGREDIENTES.map(() => 1))
    for (const p of piezas) dibujarPieza(p, 0.95)
  }

  medir(); sembrar()
  if (quieto) ordenarTodo()
  else {
    const local = (e: PointerEvent) => { const r = root.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const }
    root.addEventListener('pointermove', (e) => { const [x, y] = local(e); llamar(x, y, e.pointerType === 'mouse' ? 120 : 90) }, { passive: true })
    root.addEventListener('pointerdown', (e) => { const [x, y] = local(e); llamar(x, y, 170) }, { passive: true })
    // nobody touches the table: a few pieces go home on their own every second, so it ends tidy anyway
    const solas = setInterval(() => {
      const sueltas = piezas.filter((p) => !p.llamada)
      if (!sueltas.length) return clearInterval(solas)
      for (let i = 0; i < Math.ceil(sueltas.length * 0.05) + 2; i++) sueltas[Math.floor(Math.random() * sueltas.length)].llamada = true
      arrancar()
    }, 1100)
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; arrancar() }).observe(root)
    document.addEventListener('visibilitychange', () => { visible = !document.hidden; arrancar() })
    arrancar()
  }
  let ancho = innerWidth
  addEventListener('resize', () => {
    if (Math.abs(innerWidth - ancho) < 40) return // phones resize on every scroll as the toolbar hides
    ancho = innerWidth
    const llamadas = piezas.filter((p) => p.llamada).length / Math.max(1, piezas.length)
    medir(); sembrar()
    piezas.forEach((p) => { p.llamada = Math.random() < llamadas })
    if (quieto) ordenarTodo(); else arrancar()
  })

  // ── the drop
  if (quieto || !gsap) { root.classList.add('m-hero--servido'); return }
  const gota = plato.querySelector('.m-gota')!, charco = plato.querySelector('.m-charco')!
  const ondas = plato.querySelectorAll('.m-ondas ellipse'), salpica = plato.querySelectorAll('.m-salpica circle')
  const h1 = texto.querySelector('h1')!
  // the ripple travels from the plate to the headline: its origin in the text's own coordinates
  const t = texto.getBoundingClientRect(), pr = plato.getBoundingClientRect()
  const ox = ((pr.left + pr.width / 2 - t.left) / t.width) * 100, oy = ((pr.top + pr.height * 0.72 - t.top) / t.height) * 100
  texto.style.setProperty('--ox', `${ox}%`); texto.style.setProperty('--oy', `${oy}%`)
  gsap.set([charco, ...ondas], { transformOrigin: '50% 50%' })
  gsap.set(gota, { transformOrigin: '50% 100%' })
  const tl = gsap.timeline({ delay: 0.35, onComplete: () => { document.documentElement.classList.remove('mise-anim'); root.classList.add('m-hero--servido') } })
  tl.fromTo(gota, { y: -460, scaleY: 1.3, opacity: 1 }, { y: 0, scaleY: 1.12, duration: 1.05, ease: 'power2.in' })
    .to(gota, { scaleX: 2.2, scaleY: 0.15, opacity: 0, duration: 0.16, ease: 'power2.out' })
    .fromTo(charco, { scale: 0, opacity: 0.2 }, { scale: 1, opacity: 1, duration: 1.9, ease: 'expo.out' }, '<')
    .fromTo(ondas, { scale: 0.2, opacity: 0.9 }, { scale: (i) => 2.6 + i * 0.9, opacity: 0, duration: 2.2, ease: 'power2.out', stagger: 0.22 }, '<')
    .fromTo(salpica, { opacity: 1, scale: 1 }, { opacity: 0, scale: 0.4, duration: 0.9, ease: 'power1.in' }, '<')
  // each splash droplet flies on its own little arc
  salpica.forEach((s, i) => {
    const ang = (-160 + (i * 140) / Math.max(1, salpica.length - 1)) * (Math.PI / 180)
    const dist = 40 + (i % 3) * 22
    tl.to(s, { x: Math.cos(ang) * dist, duration: 0.85, ease: 'power1.out' }, 1.05)
    tl.to(s, { keyframes: [{ y: Math.sin(ang) * dist * 0.9 - 30, duration: 0.4, ease: 'power2.out' }, { y: 6, duration: 0.45, ease: 'power2.in' }] }, 1.05)
  })
  tl.fromTo(texto, { '--r': '0%' }, { '--r': '160%', duration: 1.7, ease: 'power3.out' }, 1.15)
    .fromTo(h1, { fontVariationSettings: "'wdth' 118" }, { fontVariationSettings: "'wdth' 68", duration: 1.7, ease: 'expo.out' }, 1.2)
}
