// WebGL stage behind the street beats: photo keys crossfaded with depth parallax (2.5D), plus the live
// DENGO hexagon and the handwritten notes in 3D, aligned with the Blender camera of each key.
import * as THREE from 'three'
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js'
import { chooseTier, readSignals } from '../lib/tier'
import { storyAt, coverFov, lerpCamera, lerpVec, blenderToThree, noteState, type StreetManifest, type StoryPoint } from '../lib/story'

const VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`
const FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tA, tB, dA, dB;
uniform float mixT, zoomA, zoomB, time, glow, whip;
uniform vec2 offA, offB, cover;
vec2 fit(vec2 uv, float zoom){ return ((uv - 0.5) * cover) / zoom + 0.5; }
vec3 photo(sampler2D t, sampler2D d, vec2 uv, vec2 off, float zoom){
  vec2 u = fit(uv, zoom);
  float dep = texture2D(d, u).r;
  u += off * (dep - 0.3);
  if (abs(whip) < 0.001) return texture2D(t, clamp(u, 0.001, 0.999)).rgb;
  // whip pan between two stops: motion blur along the travel direction
  vec3 acc = vec3(0.0);
  for (int k = 0; k < 9; k++) {
    float f = float(k) / 8.0 - 0.5;
    acc += texture2D(t, clamp(u + vec2(whip * f, 0.0), 0.001, 0.999)).rgb;
  }
  return acc / 9.0;
}
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec3 a = photo(tA, dA, vUv, offA, zoomA);
  vec3 b = photo(tB, dB, vUv, offB, zoomB);
  vec3 c = mix(a, b, mixT);
  // the moment a place lights up: a short warm bloom
  c += vec3(1.0, 0.62, 0.3) * glow * 0.18;
  float v = smoothstep(1.25, 0.35, length(vUv - 0.5));
  c *= mix(0.72, 1.0, v);
  c += (hash(vUv * 900.0 + time) - 0.5) * 0.025;
  gl_FragColor = vec4(c, 1.0);
}`

const supportsAvif = () => new Promise<boolean>((res) => {
  const i = new Image()
  i.onload = () => res(i.width > 0); i.onerror = () => res(false)
  i.src = 'data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADybWV0YQAAAAAAAAAoaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAGxpYmF2aWYAAAAADnBpdG0AAAAAAAEAAAAeaWxvYwAAAABEAAABAAEAAAABAAABGgAAAB0AAAAoaWluZgAAAAAAAQAAABppbmZlAgAAAAABAABhdjAxQ29sb3IAAAAAamlwcnAAAABLaXBjbwAAABRpc3BlAAAAAAAAAAIAAAACAAAAEHBpeGkAAAAAAwgICAAAAAxhdjFDgQ0MAAAAABNjb2xybmNseAACAAIAAYAAAAAXaXBtYQAAAAAAAAABAAEEAQKDBAAAACVtZGF0EgAKCBgANogQEAwgMg8f8D///8WfhwB8+ErK42A='
})

export async function boot(root: HTMLElement) {
  const html = document.documentElement
  const canvas = root.querySelector<HTMLCanvasElement>('canvas.escena')!
  const beats = [...root.querySelectorAll<HTMLElement>('.beat')]
  markCurrent(root, beats)

  const { tier, orientation } = chooseTier(await readSignals())
  root.dataset.tier = tier
  if (tier === 'minimo') return // fixed photos per beat, no WebGL (already in the HTML)

  let manifest: StreetManifest
  try {
    const r = await fetch(`/calle/${orientation}-${tier}/manifest.json`)
    if (!r.ok) throw new Error(String(r.status))
    manifest = await r.json()
  } catch { return }

  let renderer: THREE.WebGLRenderer
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  } catch { return }
  renderer.setPixelRatio(Math.min(devicePixelRatio, tier === 'alto' ? 2 : 1.5))
  renderer.autoClear = false
  renderer.outputColorSpace = THREE.SRGBColorSpace
  html.classList.add('con-escena')

  const avif = await supportsAvif()
  const keys = manifest.keys
  const n = keys.length
  const imgAspect = manifest.width / manifest.height

  // ── photo textures, loaded in story order; until one arrives the nearest loaded key stands in
  const loader = new THREE.TextureLoader()
  const photos: (THREE.Texture | null)[] = Array(n).fill(null)
  const depths: (THREE.Texture | null)[] = Array(n).fill(null)
  const load = (url: string, srgb: boolean) => new Promise<THREE.Texture>((res, rej) => loader.load(url, (t) => {
    t.colorSpace = THREE.NoColorSpace; void srgb
    t.minFilter = THREE.LinearFilter; t.generateMipmaps = false
    res(t)
  }, undefined, rej))
  const loadKey = async (i: number) => {
    if (photos[i]) return
    const [p, d] = await Promise.all([load(avif ? keys[i].img : keys[i].fallback, true), load(keys[i].depth, false)])
    photos[i] = p; depths[i] = d
  }
  const nearest = (i: number) => {
    for (let k = 0; k < n; k++) {
      if (photos[i - k]) return i - k
      if (photos[i + k]) return i + k
    }
    return -1
  }
  ;(async () => { for (let i = 0; i < n; i++) { try { await loadKey(i) } catch { /* keep the neighbour */ } } })()

  // ── background: full-screen quad with the photo shader
  const uniforms = {
    tA: { value: null as THREE.Texture | null }, tB: { value: null as THREE.Texture | null },
    dA: { value: null as THREE.Texture | null }, dB: { value: null as THREE.Texture | null },
    mixT: { value: 0 }, whip: { value: 0 }, zoomA: { value: 1 }, zoomB: { value: 1 }, time: { value: 0 }, glow: { value: 0 },
    offA: { value: new THREE.Vector2() }, offB: { value: new THREE.Vector2() }, cover: { value: new THREE.Vector2(1, 1) },
  }
  const bgScene = new THREE.Scene()
  const bgCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  bgScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, depthTest: false })))

  // ── live 3D: hexagon + notes, in Blender coordinates under a Z-up root
  const scene = new THREE.Scene()
  const cam = new THREE.PerspectiveCamera(40, 1, 0.1, 500)
  const zUp = new THREE.Group(); zUp.rotation.x = -Math.PI / 2; scene.add(zUp)
  scene.add(new THREE.AmbientLight(0x9fb4c8, 1.1))
  const key = new THREE.DirectionalLight(0xffd2a0, 1.6); key.position.set(-10, 12, 10); scene.add(key)

  const hexa = new THREE.Group(); scene.add(hexa)
  const hexGlow = new THREE.PointLight(0xff8c40, 30, 12); hexa.add(hexGlow)
  buildHexagon(hexa).catch(() => {})
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTexture(), color: 0xffa060, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }))
  halo.scale.set(5.5, 5.5, 1); halo.position.z = -0.4; hexa.add(halo)

  const notes = manifest.notes.map((nd) => {
    const mat = new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, color: 0xd8d2c0, depthWrite: false })
    loader.load(nd.src, (t) => { t.colorSpace = THREE.SRGBColorSpace; mat.map = t; mat.needsUpdate = true })
    // the quad exactly as in Blender, built around its centre so it can sway and fly
    const centre = new THREE.Vector3()
    nd.corners.forEach((c) => centre.add(new THREE.Vector3(...c)))
    centre.divideScalar(4)
    const pos = new Float32Array(nd.corners.flatMap((c) => [c[0] - centre.x, c[1] - centre.y, c[2] - centre.z]))
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(nd.uvs.flat()), 2))
    geo.setIndex([0, 1, 2, 0, 2, 3])
    const m = new THREE.Mesh(geo, mat)
    m.position.copy(centre)
    zUp.add(m)
    return { ...nd, centre, mesh: m, phase: Math.random() * Math.PI * 2 }
  })

  // ── input: scroll progress over the street, pointer for parallax
  let progress = 0
  const pointer = new THREE.Vector2()
  addEventListener('pointermove', (e) => { pointer.set(e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5) }, { passive: true })
  const readProgress = () => {
    const r = root.getBoundingClientRect()
    progress = Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - innerHeight)))
  }
  addEventListener('scroll', readProgress, { passive: true }); readProgress()

  let visible = true
  new IntersectionObserver(([e]) => { visible = e.isIntersecting }).observe(root)

  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight
    renderer.setSize(w, h, false)
    const screenAspect = w / h
    // «cover»: crop the photo's long side to the screen
    uniforms.cover.value.set(screenAspect < imgAspect ? screenAspect / imgAspect : 1, screenAspect < imgAspect ? 1 : imgAspect / screenAspect)
    cam.aspect = screenAspect
  }
  addEventListener('resize', resize); resize()

  const tmp = new THREE.Vector3()
  const t0 = performance.now()
  let lastKey = ''
  const frame = () => {
    requestAnimationFrame(frame)
    if (!visible) return
    const time = (performance.now() - t0) / 1000
    const s: StoryPoint = storyAt(progress, n)
    const ia = nearest(s.a), ib = nearest(s.b)
    if (ia < 0) return
    const ka = keys[s.a], kb = keys[s.b]
    const sameShot = ka.stop !== null && ka.stop === kb.stop // a place lighting up: no camera move
    uniforms.tA.value = photos[ia]; uniforms.dA.value = depths[ia]
    uniforms.tB.value = photos[ib < 0 ? ia : ib]; uniforms.dB.value = depths[ib < 0 ? ia : ib]
    // a place lighting up crossfades slowly; a trip to the next stop is a quick whip pan
    uniforms.mixT.value = sameShot ? s.t : Math.min(1, Math.max(0, (s.t - 0.38) / 0.24))
    uniforms.time.value = time
    uniforms.glow.value = sameShot ? Math.sin(Math.PI * s.t) : 0

    // camera travelling between two shots: push into the old photo, settle into the new one
    const dir = Math.sign(kb.camera.position[0] - ka.camera.position[0]) || 1
    const travel = sameShot ? 0 : s.t
    const drift = new THREE.Vector2(Math.sin(time * 0.21) * 0.006 + pointer.x * 0.02, Math.cos(time * 0.17) * 0.004 + pointer.y * 0.012)
    uniforms.zoomA.value = 1.02 + 0.1 * travel
    uniforms.zoomB.value = 1.02 + 0.1 * (sameShot ? 0 : 1 - s.t)
    uniforms.offA.value.set(drift.x - 0.05 * travel * dir, drift.y)
    uniforms.offB.value.set(drift.x + 0.05 * (sameShot ? 0 : 1 - s.t) * dir, drift.y)
    uniforms.whip.value = sameShot ? 0 : Math.pow(Math.sin(Math.PI * s.t), 2) * 0.09 * dir

    // live camera follows the Blender cameras
    const c = lerpCamera(ka.camera, kb.camera, s.t)
    const zoom = uniforms.zoomA.value + (uniforms.zoomB.value - uniforms.zoomA.value) * s.t
    const fov = coverFov(c.fov, imgAspect, cam.aspect)
    cam.fov = (2 * Math.atan(Math.tan((fov * Math.PI) / 360) / zoom) * 180) / Math.PI
    cam.position.set(...blenderToThree(c.position))
    cam.lookAt(tmp.set(...blenderToThree(c.target)))
    cam.updateProjectionMatrix()

    // hexagon: travels between key positions, bobs, faces the camera with a slow swing
    const hp = blenderToThree(lerpVec(ka.hexa, kb.hexa, s.t))
    hexa.position.set(hp[0], hp[1] + Math.sin(time * 1.3) * 0.15, hp[2])
    hexa.lookAt(cam.position)
    hexa.rotateY(Math.sin(time * 0.6) * 0.5 + (sameShot ? s.t * Math.PI * 2 : 0))
    hexGlow.intensity = 30 + 60 * uniforms.glow.value

    // notes: sway; the lit place's notes fly into the hexagon
    const hexBlender = new THREE.Vector3(...lerpVec(ka.hexa, kb.hexa, s.t))
    for (const nt of notes) {
      const st = noteState(nt.role, keys, s)
      nt.mesh.visible = st.visible
      if (!st.visible) continue
      const e = st.absorb * st.absorb
      tmp.copy(nt.centre).lerp(hexBlender, e)
      nt.mesh.position.copy(tmp)
      nt.mesh.position.z += Math.sin(time * 0.9 + nt.phase) * 0.08 * (1 - e)
      nt.mesh.rotation.set(Math.sin(time * 0.7 + nt.phase) * 0.05, 0, Math.sin(time * 0.5 + nt.phase) * 0.04 + e * 6)
      nt.mesh.scale.setScalar(1 - 0.92 * e)
    }

    renderer.clear()
    renderer.render(bgScene, bgCam)
    renderer.clearDepth()
    renderer.render(scene, cam)

    const current = keys[s.t < 0.5 ? s.a : s.b].id
    if (current !== lastKey) { canvas.dataset.key = current; lastKey = current }
  }
  frame()
}

/** Highlights the beat whose card is in the middle of the screen (its lightbox switches on). */
function markCurrent(root: HTMLElement, beats: HTMLElement[]) {
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) e.target.classList.toggle('es-actual', e.isIntersecting)
  }, { rootMargin: '-45% 0px -45% 0px' })
  beats.forEach((b) => io.observe(b))
  root.dataset.listo = '1'
}

async function buildHexagon(group: THREE.Group) {
  const data = await new SVGLoader().loadAsync('/brand/Logo_simbolo_dengo.svg')
  const g = new THREE.Group()
  for (const path of data.paths) {
    const fill = ((path.userData as { style?: { fill?: string } } | undefined)?.style?.fill) || '#18485F'
    const colour = new THREE.Color().setStyle(fill)
    const hsl = { h: 0, s: 0, l: 0 }; colour.getHSL(hsl)
    const warm = hsl.h < 0.15 && hsl.s > 0.3
    const mat = new THREE.MeshStandardMaterial({
      color: colour, metalness: warm ? 0.2 : 0.65, roughness: warm ? 0.35 : 0.3,
      emissive: colour, emissiveIntensity: warm ? 1.2 : 0.35,
    })
    for (const shape of SVGLoader.createShapes(path)) {
      g.add(new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 14, bevelEnabled: true, bevelThickness: 2, bevelSize: 1.5, bevelSegments: 2 }), mat))
    }
  }
  const box = new THREE.Box3().setFromObject(g)
  const size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3())
  g.children.forEach((m) => (m as THREE.Mesh).geometry.translate(-centre.x, -centre.y, -centre.z))
  const k = 2.4 / size.y
  g.scale.set(k, -k, k) // SVG y grows downwards
  group.add(g)
}

function radialTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128
  const x = c.getContext('2d')!
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64)
  g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.35, 'rgba(255,255,255,0.25)'); g.addColorStop(1, 'rgba(255,255,255,0)')
  x.fillStyle = g; x.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
  return t
}
