// «La calle que se enciende»: the street is drawn once in flat channel colours on a hidden canvas, sampled on a
// dot grid, and every dot becomes a particle with a home. On load the dots start as stars and settle into the
// street from left to right; the pointer pushes them away and is followed by moths; the chosen business lights up.
// One 2D canvas, no libraries. Pauses off-screen; with reduced motion it draws still frames only.

export type Lugar = 'tienda' | 'oficina' | 'restaurante' | 'colegio' | 'farmacia'

interface Opts {
  canvas: HTMLCanvasElement
  host: HTMLElement // the hero: pointer area and size reference
  locales: { el: HTMLElement; lugar: Lugar; rotulo: string }[]
  ground: HTMLElement // the sidewalk line: its top edge is street level
  reduced: boolean
  onSigns?: (rects: { x: number; y: number; w: number; h: number }[]) => void // one board per business, css px in the host
}

// channel colours used on the hidden canvas → particle types
const T = { WALL: 0, EDGE: 1, SIGN: 2, LIGHT: 3, TEXT: 4, ACCENT: 5, LAMP: 6, ACCENT2: 7 } as const
const CHANNELS: [number, number, number][] = [
  [255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [255, 0, 255], [0, 255, 255], [255, 255, 255], [255, 128, 0],
]
const C = CHANNELS.map(([r, g, b]) => `rgb(${r},${g},${b})`)

type RGBA = [number, number, number, number]
// [dark, lit] colour per type. Accents depend on the business.
const BASE: Record<number, [RGBA, RGBA]> = {
  [T.WALL]: [[70, 120, 150, 0.32], [233, 162, 75, 0.4]],
  [T.EDGE]: [[132, 178, 204, 0.62], [255, 214, 150, 0.95]],
  [T.SIGN]: [[90, 130, 152, 0.16], [250, 244, 222, 0.95]],
  [T.LIGHT]: [[44, 78, 100, 0.34], [255, 196, 110, 1]],
  [T.TEXT]: [[214, 228, 234, 0.9], [24, 72, 95, 1]],
  [T.LAMP]: [[255, 205, 130, 0.95], [255, 220, 160, 1]],
}
const ACCENT: Record<Lugar | 'calle', [RGBA, RGBA, RGBA, RGBA]> = {
  // accent dark, accent lit, accent2 dark, accent2 lit
  tienda: [[150, 120, 60, 0.35], [242, 194, 48, 1], [120, 80, 60, 0.35], [216, 127, 83, 1]],
  oficina: [[90, 120, 140, 0.35], [170, 215, 235, 1], [90, 120, 140, 0.35], [170, 215, 235, 1]],
  restaurante: [[140, 70, 60, 0.4], [230, 86, 62, 1], [150, 140, 120, 0.35], [255, 240, 220, 1]],
  colegio: [[70, 120, 160, 0.4], [96, 170, 230, 1], [150, 160, 170, 0.35], [255, 255, 255, 1]],
  farmacia: [[50, 120, 90, 0.42], [60, 210, 130, 1], [50, 120, 90, 0.42], [60, 210, 130, 1]],
  calle: [[120, 168, 195, 0.4], [120, 168, 195, 0.4], [120, 168, 195, 0.4], [120, 168, 195, 0.4]],
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const mix = (a: RGBA, b: RGBA, t: number) =>
  `rgba(${Math.round(lerp(a[0], b[0], t))},${Math.round(lerp(a[1], b[1], t))},${Math.round(lerp(a[2], b[2], t))},${lerp(a[3], b[3], t).toFixed(3)})`

// ── the elevations, in css px. (x, y) is the top-left of the facade, ground at y + h.
type Ctx = CanvasRenderingContext2D
function rect(c: Ctx, t: number, x: number, y: number, w: number, h: number) { c.fillStyle = C[t]; c.fillRect(x, y, w, h) }
function frame(c: Ctx, x: number, y: number, w: number, h: number, lw = 2) { c.strokeStyle = C[T.EDGE]; c.lineWidth = lw; c.strokeRect(x, y, w, h) }
// sign boards are recorded so the page can set real lettering over them (dots can't carry small type)
let signOut: { x: number; y: number; w: number; h: number }[] = []
function sign(c: Ctx, _text: string, x: number, y: number, w: number, h: number, _minW: number) {
  rect(c, T.SIGN, x, y, w, h)
  frame(c, x, y, w, h)
  signOut.push({ x, y, w, h })
}
function wall(c: Ctx, x: number, y: number, w: number, h: number) {
  rect(c, T.WALL, x, y, w, h)
  rect(c, T.EDGE, x - 3, y, w + 6, 4) // cornice
  rect(c, T.EDGE, x, y, 2, h)
  rect(c, T.EDGE, x + w - 2, y, 2, h)
}

const ELEVATION: Record<Lugar, { alto: number; draw: (c: Ctx, x: number, y: number, w: number, h: number, txt: string, minW: number) => void }> = {
  tienda: {
    alto: 0.72,
    draw(c, x, y, w, h, txt, minW) {
      wall(c, x, y, w, h)
      sign(c, txt, x + w * 0.08, y + h * 0.1, w * 0.84, h * 0.2, minW)
      const ox = x + w * 0.14, oy = y + h * 0.4, ow = w * 0.72, oh = h * 0.6
      rect(c, T.LIGHT, ox, oy, ow, oh)
      for (let k = 0; k < 3; k++) rect(c, T.EDGE, ox, oy + k * 7, ow, 2) // rolled-up shutter
      rect(c, T.EDGE, ox, y + h * 0.74, ow, 3) // counter
      for (let k = 0; k < 4; k++) rect(c, k % 2 ? T.ACCENT2 : T.ACCENT, ox + ow * (0.12 + k * 0.2), y + h * 0.62, ow * 0.12, h * 0.1) // goods on the shelf
      rect(c, T.ACCENT, x + w * 0.02, y + h * 0.88, w * 0.1, h * 0.12) // crates by the door
      rect(c, T.ACCENT2, x + w * 0.88, y + h * 0.9, w * 0.09, h * 0.1)
    },
  },
  oficina: {
    alto: 1,
    draw(c, x, y, w, h, txt, minW) {
      wall(c, x, y, w, h)
      rect(c, T.EDGE, x, y + h * 0.48, w, 3)
      for (let i = 0; i < 3; i++) {
        const wx = x + w * (0.1 + i * 0.3), wy = y + h * 0.12
        rect(c, T.LIGHT, wx, wy, w * 0.2, h * 0.24)
        frame(c, wx, wy, w * 0.2, h * 0.24)
        rect(c, T.EDGE, wx + w * 0.1 - 1, wy, 2, h * 0.24)
      }
      sign(c, txt, x + w * 0.1, y + h * 0.54, w * 0.8, h * 0.13, minW)
      rect(c, T.LIGHT, x + w * 0.1, y + h * 0.73, w * 0.42, h * 0.2)
      frame(c, x + w * 0.1, y + h * 0.73, w * 0.42, h * 0.2)
      rect(c, T.ACCENT, x + w * 0.62, y + h * 0.72, w * 0.24, h * 0.28) // glass door
      frame(c, x + w * 0.62, y + h * 0.72, w * 0.24, h * 0.28)
    },
  },
  restaurante: {
    alto: 0.7,
    draw(c, x, y, w, h, txt, minW) {
      wall(c, x, y, w, h)
      sign(c, txt, x + w * 0.1, y + h * 0.08, w * 0.8, h * 0.2, minW)
      const ay = y + h * 0.32, ah = h * 0.11, n = 9, sw = (w * 0.9) / n
      for (let i = 0; i < n; i++) {
        rect(c, i % 2 ? T.ACCENT2 : T.ACCENT, x + w * 0.05 + i * sw, ay, sw, ah) // striped awning
        c.fillStyle = C[i % 2 ? T.ACCENT2 : T.ACCENT]
        c.beginPath(); c.arc(x + w * 0.05 + i * sw + sw / 2, ay + ah, sw / 2, 0, Math.PI); c.fill()
      }
      const ox = x + w * 0.12, oy = y + h * 0.5, ow = w * 0.76
      rect(c, T.LIGHT, ox, oy, ow, h * 0.5)
      for (let i = 0; i < 2; i++) { // two tables with their legs
        const tx = ox + ow * (0.14 + i * 0.46)
        rect(c, T.EDGE, tx, y + h * 0.8, ow * 0.3, 3)
        rect(c, T.EDGE, tx + 3, y + h * 0.8, 2, h * 0.2)
        rect(c, T.EDGE, tx + ow * 0.3 - 5, y + h * 0.8, 2, h * 0.2)
      }
    },
  },
  colegio: {
    alto: 0.88,
    draw(c, x, y, w, h, txt, minW) {
      wall(c, x, y, w, h)
      const px = x + w * 0.5
      rect(c, T.EDGE, px - 1, y - h * 0.3, 2, h * 0.3) // flagpole
      const fw = Math.max(w * 0.15, 18), fh = h * 0.11
      rect(c, T.ACCENT, px + 1, y - h * 0.3, fw / 3, fh) // celeste, blanco, celeste
      rect(c, T.ACCENT2, px + 1 + fw / 3, y - h * 0.3, fw / 3, fh)
      rect(c, T.ACCENT, px + 1 + (2 * fw) / 3, y - h * 0.3, fw / 3, fh)
      sign(c, txt, x + w * 0.24, y + h * 0.08, w * 0.52, h * 0.15, minW)
      for (let i = 0; i < 4; i++) {
        if (i === 1 || i === 2) continue
        const wx = x + w * (0.07 + i * 0.235)
        rect(c, T.LIGHT, wx, y + h * 0.34, w * 0.16, h * 0.22)
        frame(c, wx, y + h * 0.34, w * 0.16, h * 0.22)
      }
      // arched gate
      const gw = w * 0.26, gx = px - gw / 2, gy = y + h * 0.42
      c.fillStyle = C[T.LIGHT]
      c.beginPath(); c.moveTo(gx, y + h); c.lineTo(gx, gy + gw / 2); c.arc(px, gy + gw / 2, gw / 2, Math.PI, 0); c.lineTo(gx + gw, y + h); c.fill()
      c.strokeStyle = C[T.EDGE]; c.lineWidth = 2; c.stroke()
      for (let i = 1; i < 5; i++) rect(c, T.EDGE, gx + (gw * i) / 5 - 1, gy + gw * 0.2, 2, y + h - gy - gw * 0.2) // bars
    },
  },
  farmacia: {
    alto: 0.78,
    draw(c, x, y, w, h, txt, minW) {
      wall(c, x, y, w, h)
      const s = h * 0.24, cx = x + w * 0.07, cy = y + h * 0.08
      const k = s / 3 // green cross
      rect(c, T.ACCENT, cx + k, cy, k, s)
      rect(c, T.ACCENT, cx, cy + k, s, k)
      sign(c, txt, cx + s + w * 0.04, y + h * 0.1, x + w * 0.93 - (cx + s + w * 0.04), h * 0.19, minW)
      const gx = x + w * 0.12, gy = y + h * 0.42, gw = w * 0.76
      rect(c, T.LIGHT, gx, gy, gw, h * 0.58)
      frame(c, gx, gy, gw, h * 0.58)
      rect(c, T.EDGE, gx + gw / 3 - 1, gy, 2, h * 0.58)
      rect(c, T.EDGE, gx + (2 * gw) / 3 - 1, gy, 2, h * 0.58)
      rect(c, T.ACCENT, gx + gw * 0.42, gy + h * 0.32, gw * 0.16, 3) // shelf line, green
    },
  },
}

export function calleDeLuz(o: Opts) {
  const { canvas, host, locales, ground, reduced, onSigns } = o
  const ctx = canvas.getContext('2d')!
  const N = locales.length
  // per business: 0 dark … 1 lit; index N is the street furniture (always lamps on)
  const lit = new Float32Array(N + 1)
  const litTarget = new Float32Array(N + 1)
  let selected = -1
  let hovered = -1

  let W = 0, H = 0, dpr = 1, gap = 5
  let count = 0
  let x = new Float32Array(0), y = new Float32Array(0), vx = new Float32Array(0), vy = new Float32Array(0)
  let hx = new Float32Array(0), hy = new Float32Array(0), size = new Float32Array(0), phase = new Float32Array(0)
  let release = new Float32Array(0) // ms after start when the star drops into place
  let owner = new Int16Array(0), kind = new Uint8Array(0)
  let groups: { f: number; t: number; idx: Int32Array }[] = []
  let lamps: { x: number; y: number }[] = []
  let doors: { x: number; y: number; w: number }[] = []
  let stars: { x: number; y: number; r: number; p: number }[] = []
  const moths = Array.from({ length: reduced ? 0 : 22 }, () => ({ x: 0, y: 0, vx: 0, vy: 0, p: Math.random() * 6.28 }))

  const pointer = { x: -9999, y: -9999, active: false }
  let t0 = performance.now()
  let intro = !reduced
  let running = false
  let raf = 0

  // soft warm glow sprite, drawn with 'lighter'
  const glow = document.createElement('canvas')
  glow.width = glow.height = 128
  {
    const g = glow.getContext('2d')!
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64)
    r.addColorStop(0, 'rgba(255,196,110,0.55)')
    r.addColorStop(0.35, 'rgba(233,162,75,0.18)')
    r.addColorStop(1, 'rgba(233,162,75,0)')
    g.fillStyle = r
    g.fillRect(0, 0, 128, 128)
  }

  function build(keepIntro: boolean) {
    const box = host.getBoundingClientRect()
    W = Math.round(box.width)
    H = Math.round(box.height)
    dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round(W * dpr)
    canvas.height = Math.round(H * dpr)
    gap = W < 640 ? 4 : W < 1100 ? 4.5 : 5
    const minSignW = W < 640 ? 9999 : 60 // phones: no dot lettering, the labels do it

    const off = document.createElement('canvas')
    off.width = W
    off.height = H
    const c = off.getContext('2d', { willReadFrequently: true })!
    c.imageSmoothingEnabled = false
    const groundY = ground.getBoundingClientRect().top - box.top

    // facades
    const owners: { x0: number; x1: number; f: number }[] = []
    doors = []
    const boards: { x: number; y: number; w: number; h: number }[] = []
    locales.forEach((l, f) => {
      const r = l.el.getBoundingClientRect()
      const inset = Math.max(gap * 1.4, 6)
      const fx = r.left - box.left + inset
      const fw = r.width - inset * 2
      const e = ELEVATION[l.lugar]
      const band = groundY - (r.top - box.top)
      const fh = band * e.alto
      signOut = []
      e.draw(c, fx, groundY - fh, fw, fh, l.rotulo, minSignW)
      boards.push(signOut[0])
      owners.push({ x0: r.left - box.left, x1: r.right - box.left, f })
      doors.push({ x: fx + fw / 2, y: groundY - fh * 0.3, w: fw })
    })

    onSigns?.(boards)

    // street furniture: sidewalk, lamp posts between businesses, sagging cables between posts
    c.fillStyle = C[T.EDGE]
    c.fillRect(0, groundY, W, 3)
    lamps = []
    const posts: number[] = []
    locales.forEach((l, f) => {
      if (f === 0) return
      const r = l.el.getBoundingClientRect()
      posts.push(r.left - box.left)
    })
    posts.unshift(Math.max(gap * 2, 8))
    posts.push(W - Math.max(gap * 2, 8))
    const tallest = Math.max(...locales.map((l) => groundY - (l.el.getBoundingClientRect().top - box.top)))
    const postTop = groundY - tallest * 1.08
    for (const px of posts) {
      c.fillStyle = C[T.EDGE]
      c.fillRect(px - 1, postTop, 2.5, groundY - postTop)
      c.fillRect(px - 1, postTop, 14, 2)
      c.fillStyle = C[T.LAMP]
      c.fillRect(px + 9, postTop + 2, 7, 4)
      lamps.push({ x: px + 12, y: postTop + 6 })
    }
    c.strokeStyle = C[T.EDGE]
    c.lineWidth = 2.5
    for (let i = 0; i < posts.length - 1; i++) {
      const a = posts[i], b = posts[i + 1], top = postTop + 10
      c.beginPath(); c.moveTo(a, top); c.quadraticCurveTo((a + b) / 2, top + 26, b, top); c.stroke()
    }

    // sample the drawing on two grids: lines, lettering and accents on a fine one (they must read),
    // walls, sign boards and lit openings on a coarse one (they are texture)
    const img = c.getImageData(0, 0, W, H).data
    const pts: number[] = []
    const fine = gap / 2
    const cols = Math.floor(W / fine), rows = Math.floor(H / fine)
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const px = Math.floor(i * fine + fine / 2), py = Math.floor(j * fine + fine / 2)
        const k = (py * W + px) * 4
        if (img[k + 3] < 200) continue
        let best = -1, bd = 1e9
        for (let t = 0; t < CHANNELS.length; t++) {
          const ch = CHANNELS[t]
          const d = (img[k] - ch[0]) ** 2 + (img[k + 1] - ch[1]) ** 2 + (img[k + 2] - ch[2]) ** 2
          if (d < bd) { bd = d; best = t }
        }
        if (bd > 9000) continue // anti-aliased in-between colour
        const coarse = i % 2 === 0 && j % 2 === 0
        if (best === T.WALL && !(coarse && ((i >> 1) + (j >> 1)) % 2 === 0)) continue // walls: a loose weave
        if (best === T.LIGHT && !coarse) continue
        let f = N
        if (best !== T.LAMP) for (const ow of owners) if (px >= ow.x0 && px < ow.x1 && py < groundY) { f = ow.f; break }
        if (best === T.EDGE && py >= groundY - 1) f = N
        pts.push(px, py, best, f)
      }
    }

    count = pts.length / 4
    x = new Float32Array(count); y = new Float32Array(count); vx = new Float32Array(count); vy = new Float32Array(count)
    hx = new Float32Array(count); hy = new Float32Array(count); size = new Float32Array(count); phase = new Float32Array(count)
    release = new Float32Array(count); owner = new Int16Array(count); kind = new Uint8Array(count)
    const sky = Math.max(groundY - tallest * 1.2, 40)
    for (let n = 0; n < count; n++) {
      hx[n] = pts[n * 4]; hy[n] = pts[n * 4 + 1]; kind[n] = pts[n * 4 + 2]; owner[n] = pts[n * 4 + 3]
      const t = kind[n]
      size[n] = (t === T.WALL ? 0.3 : t === T.LIGHT ? 0.5 : t === T.SIGN ? 0.3 : 0.27) * gap
      phase[n] = Math.random() * Math.PI * 2
      if (keepIntro) {
        // a star somewhere in the sky; drops in a left-to-right sweep
        x[n] = Math.random() * W
        y[n] = Math.random() * sky
        release[n] = 80 + (hx[n] / W) * 620 + Math.random() * 220
      } else {
        x[n] = hx[n]; y[n] = hy[n]; release[n] = 0
      }
    }

    // groups share one fillStyle per frame
    const map = new Map<string, number[]>()
    for (let n = 0; n < count; n++) {
      const key = `${owner[n]}:${kind[n]}`
      let a = map.get(key)
      if (!a) map.set(key, (a = []))
      a.push(n)
    }
    groups = [...map].map(([k, a]) => {
      const [f, t] = k.split(':').map(Number)
      return { f, t, idx: Int32Array.from(a) }
    })

    stars = Array.from({ length: Math.round((W * sky) / 9000) }, () => ({
      x: Math.random() * W, y: Math.random() * sky * 0.9, r: Math.random() * 1.1 + 0.3, p: Math.random() * 6.28,
    }))
    for (const m of moths) {
      const l = lamps[Math.floor(Math.random() * lamps.length)] ?? { x: W / 2, y: H / 2 }
      m.x = l.x + (Math.random() - 0.5) * 60; m.y = l.y + (Math.random() - 0.5) * 60
    }
  }

  function colourOf(f: number, t: number, l: number) {
    if (t === T.ACCENT || t === T.ACCENT2) {
      const a = ACCENT[f === N ? 'calle' : locales[f].lugar]
      return t === T.ACCENT ? mix(a[0], a[1], l) : mix(a[2], a[3], l)
    }
    const b = BASE[t]
    return mix(b[0], b[1], l)
  }

  function step(now: number) {
    const el = now - t0
    // light levels ease toward their target
    for (let f = 0; f <= N; f++) {
      litTarget[f] = f === N ? 1 : f === selected ? 1 : f === hovered ? 0.42 : 0
      lit[f] += (litTarget[f] - lit[f]) * (reduced ? 1 : 0.075)
    }
    if (reduced) return
    const R = W < 640 ? 52 : 84
    const R2 = R * R
    const px = pointer.x, py = pointer.y
    let settling = false
    for (let n = 0; n < count; n++) {
      if (intro && el < release[n]) { settling = true; continue }
      const k = intro && el < release[n] + 500 ? 0.05 : 0.07
      let ax = (hx[n] - x[n]) * k
      let ay = (hy[n] - y[n]) * k
      if (pointer.active) {
        const dx = x[n] - px, dy = y[n] - py
        const d2 = dx * dx + dy * dy
        if (d2 < R2 && d2 > 0.01) {
          const d = Math.sqrt(d2)
          const f = (1 - d / R) * 3.4
          ax += (dx / d) * f
          ay += (dy / d) * f
        }
      }
      vx[n] = (vx[n] + ax) * 0.8
      vy[n] = (vy[n] + ay) * 0.8
      x[n] += vx[n]
      y[n] += vy[n]
    }
    if (intro && !settling && el > 2200) intro = false

    // moths: around the pointer when it is here, otherwise around the lamps
    for (const m of moths) {
      let tx: number, ty: number
      if (pointer.active) { tx = px; ty = py } else {
        let best = lamps[0], bd = 1e9
        for (const l of lamps) { const d = (l.x - m.x) ** 2 + (l.y - m.y) ** 2; if (d < bd) { bd = d; best = l } }
        tx = best?.x ?? W / 2; ty = best?.y ?? H / 2
      }
      m.p += 0.05 + Math.random() * 0.04
      const ox = Math.cos(m.p * 1.3) * 34, oy = Math.sin(m.p) * 26
      m.vx = (m.vx + (tx + ox - m.x) * 0.004 + (Math.random() - 0.5) * 0.6) * 0.94
      m.vy = (m.vy + (ty + oy - m.y) * 0.004 + (Math.random() - 0.5) * 0.6) * 0.94
      m.x += m.vx
      m.y += m.vy
    }
  }

  function draw(now: number) {
    const el = now - t0
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)

    // stars
    ctx.fillStyle = 'rgba(236,230,210,0.55)'
    for (const s of stars) {
      const a = reduced ? 1 : 0.5 + 0.5 * Math.sin(now * 0.0012 + s.p)
      ctx.globalAlpha = 0.25 + a * 0.6
      ctx.fillRect(s.x, s.y, s.r, s.r)
    }
    ctx.globalAlpha = 1

    // the street, one fillStyle per group
    for (const g of groups) {
      const l = lit[g.f]
      ctx.fillStyle = colourOf(g.f, g.t, l)
      const idx = g.idx
      for (let i = 0; i < idx.length; i++) {
        const n = idx[i]
        let s = size[n]
        if (intro && el < release[n]) {
          // still a star: small and twinkling
          s = 0.9 + 0.5 * Math.sin(now * 0.004 + phase[n])
        } else if (!reduced && (g.t === T.LIGHT || g.t === T.TEXT) && l > 0.5) {
          s *= 0.9 + 0.16 * Math.sin(now * 0.003 + phase[n]) // lit windows breathe
        }
        ctx.fillRect(x[n] - s / 2, y[n] - s / 2, s, s)
      }
    }

    // light: lamps, the lit doorway, the pointer and the moths
    ctx.globalCompositeOperation = 'lighter'
    for (const l of lamps) ctx.drawImage(glow, l.x - 46, l.y - 30, 92, 92)
    doors.forEach((d, f) => {
      const a = lit[f]
      if (a < 0.02) return
      const r = d.w * 1.5
      ctx.globalAlpha = a
      ctx.drawImage(glow, d.x - r / 2, d.y - r / 2, r, r)
    })
    ctx.globalAlpha = 1
    if (pointer.active && !reduced) ctx.drawImage(glow, pointer.x - 90, pointer.y - 90, 180, 180)
    ctx.fillStyle = 'rgba(255,220,160,0.95)'
    for (const m of moths) {
      ctx.drawImage(glow, m.x - 9, m.y - 9, 18, 18)
      ctx.fillRect(m.x - 1, m.y - 1, 2, 2)
    }
    ctx.globalCompositeOperation = 'source-over'
  }

  function frameLoop(now: number) {
    step(now)
    draw(now)
    raf = running ? requestAnimationFrame(frameLoop) : 0
  }
  function start() {
    if (running || reduced) return
    running = true
    raf = requestAnimationFrame(frameLoop)
  }
  function stop() {
    running = false
    cancelAnimationFrame(raf)
    raf = 0
  }
  const still = () => { const n = performance.now(); step(n); draw(n) }

  // pointer
  host.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect()
    pointer.x = e.clientX - r.left
    pointer.y = e.clientY - r.top
    pointer.active = true
  })
  host.addEventListener('pointerleave', () => { pointer.active = false; pointer.x = pointer.y = -9999 })

  // size
  let rz = 0
  let lastW = 0
  let lastH = 0
  const ro = new ResizeObserver(() => {
    clearTimeout(rz)
    rz = window.setTimeout(() => {
      const r = host.getBoundingClientRect()
      const w = Math.round(r.width), h = Math.round(r.height)
      if (w === lastW && h === lastH && count) return
      lastW = w
      lastH = h
      build(false)
      if (reduced) still()
    }, 140)
  })

  // only animate while the hero is on screen
  let onScreen = false
  const io = new IntersectionObserver(([e]) => {
    onScreen = e.isIntersecting
    if (onScreen && !document.hidden) start()
    else stop()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop()
    else if (onScreen) start()
  })

  return {
    async init() {
      // every face on the hero must be in before the street is measured, or the layout moves under it
      try {
        await Promise.race([
          Promise.all([document.fonts.load('400 40px Anton'), document.fonts.ready]),
          new Promise((r) => setTimeout(r, 1500)),
        ])
      } catch { /* draw with the fallback face */ }
      const r0 = host.getBoundingClientRect()
      lastW = Math.round(r0.width)
      lastH = Math.round(r0.height)
      build(!reduced)
      t0 = performance.now()
      ro.observe(host)
      io.observe(host)
      if (reduced) still()
    },
    select(i: number, burst = true) {
      selected = i
      if (burst && !reduced) {
        for (let n = 0; n < count; n++) {
          if (owner[n] !== i) continue
          vx[n] += (Math.random() - 0.5) * 7
          vy[n] += -Math.random() * 5
        }
      }
      if (reduced) still()
    },
    hover(i: number) {
      hovered = i
      if (reduced) still()
    },
  }
}
