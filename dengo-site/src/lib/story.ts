// The homepage story: scroll progress → which two photo keys are on screen and how far between them.
// Keys come from blender/street.py (keys_mode) via scripts/encode.mjs → public/calle/<orientation>-<tier>/manifest.json.

export type Vec3 = [number, number, number]

export interface KeyCamera { position: Vec3; target: Vec3; lens: number; fov: number }

export interface Key {
  id: string
  stop: string | null
  lit: string[]
  camera: KeyCamera
  hexa: Vec3
}

export interface Note { role: string; tex: string; corners: [Vec3, Vec3, Vec3, Vec3]; uvs: [number, number][] }

export interface StreetManifest {
  width: number
  height: number
  keys: (Key & { img: string; fallback: string; depth: string })[]
  notes: (Note & { src: string })[]
}

export interface StoryPoint { a: number; b: number; t: number }

const HOLD = 0.2 // share of each key's stretch spent standing still before moving on

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const smooth = (x: number) => x * x * (3 - 2 * x)

/** Progress p (0..1) over n keys spread evenly; each key holds for a moment, then eases into the next. */
export function storyAt(p: number, n: number): StoryPoint {
  const pos = Math.round(clamp01(p) * (n - 1) * 1e9) / 1e9
  const a = Math.floor(pos)
  if (a >= n - 1) return { a: n - 1, b: n - 1, t: 0 }
  const local = pos - a
  return { a, b: a + 1, t: smooth(clamp01((local - HOLD) / (1 - 2 * HOLD))) }
}

/** Blender is Z-up, Three.js is Y-up. */
export function blenderToThree([x, y, z]: Vec3): Vec3 {
  return [x, z, -y]
}

/** The photo is drawn «cover»: on a screen wider than the photo the top and bottom are cropped,
 *  so the live 3D camera has to see less vertically to stay aligned. Degrees in, degrees out. */
export function coverFov(fovDeg: number, imageAspect: number, screenAspect: number): number {
  if (screenAspect <= imageAspect) return fovDeg
  const half = Math.atan(Math.tan((fovDeg * Math.PI) / 360) * (imageAspect / screenAspect))
  return (half * 360) / Math.PI
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]

export function lerpCamera(a: KeyCamera, b: KeyCamera, t: number): KeyCamera {
  return { position: lerp3(a.position, b.position, t), target: lerp3(a.target, b.target, t), lens: lerp(a.lens, b.lens, t), fov: lerp(a.fov, b.fov, t) }
}

export function lerpVec(a: Vec3, b: Vec3, t: number): Vec3 {
  return lerp3(a, b, t)
}

/** A place's notes float until it lights up; while it lights up they fly into the hexagon (absorb 0→1). */
export function noteState(role: string, keys: Pick<Key, 'lit'>[], s: StoryPoint): { visible: boolean; absorb: number } {
  const litA = keys[s.a].lit.includes(role)
  const litB = keys[s.b].lit.includes(role)
  if (litA) return { visible: false, absorb: 1 }
  if (litB) return { visible: s.t < 1, absorb: s.t }
  return { visible: true, absorb: 0 }
}
