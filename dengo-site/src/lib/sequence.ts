// Scroll-scrubbed image sequences (the street, rendered in Blender).
// Progress 0..1 is the story position. Both renders (horizontal and vertical) place every
// stop at the same relative time, so a phone that rotates keeps its place in the story.

export interface Manifest {
  frames: number
  width: number
  height: number
  pattern: string // e.g. 'f%04d.avif'
  fallback: string // e.g. 'f%04d.webp'
  stops: { lugar: string; frame: number }[]
  camera: string // per-frame camera for the live 3D layer
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

export function frameForProgress(p: number, frames: number): number {
  return Math.round(clamp(p, 0, 1) * (frames - 1))
}

export function progressForFrame(m: Manifest, frame: number): number {
  return clamp(frame / (m.frames - 1), 0, 1)
}

export function progressForStop(m: Manifest, lugar: string): number {
  const s = m.stops.find(x => x.lugar === lugar)
  return s ? progressForFrame(m, s.frame) : 0
}

/**
 * Download order: the first frame, every stop, then a coarse pass (every `step`th frame) so a
 * fast scroll always has something close, then the rest in order.
 */
export function loadOrder(frames: number, step: number, stopFrames: number[] = []): number[] {
  const out: number[] = []
  const seen = new Set<number>()
  const add = (i: number) => { if (i >= 0 && i < frames && !seen.has(i)) { seen.add(i); out.push(i) } }
  add(0)
  stopFrames.forEach(add)
  for (let i = step; i < frames; i += step) add(i)
  for (let i = 0; i < frames; i++) add(i)
  return out
}

/** The loaded frame closest to `i` (ties go up: scrolling forward is the common case). -1 if none. */
export function nearestLoaded(i: number, loaded: Set<number>): number {
  if (loaded.has(i)) return i
  for (let d = 1; d <= 100000; d++) {
    if (loaded.has(i + d)) return i + d
    if (loaded.has(i - d)) return i - d
    if (i - d < 0 && i + d > 100000) break
  }
  return -1
}

export const frameUrl = (base: string, pattern: string, i: number) =>
  `${base}/${pattern.replace('%04d', String(i).padStart(4, '0'))}`
