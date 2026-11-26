import { frameForProgress, loadOrder, nearestLoaded, frameUrl, type Manifest } from '../lib/sequence'

let avifOk: Promise<boolean> | null = null
function supportsAvif(): Promise<boolean> {
  avifOk ??= new Promise((res) => {
    const img = new Image()
    img.onload = () => res(img.width > 0)
    img.onerror = () => res(false)
    img.src = 'data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADybWV0YQAAAAAAAAAoaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAGxpYmF2aWYAAAAADnBpdG0AAAAAAAEAAAAeaWxvYwAAAABEAAABAAEAAAABAAABGgAAAB0AAAAoaWluZgAAAAAAAQAAABppbmZlAgAAAAABAABhdjAxQ29sb3IAAAAAamlwcnAAAABLaXBjbwAAABRpc3BlAAAAAAAAAAIAAAACAAAAEHBpeGkAAAAAAwgICAAAAAxhdjFDgQ0MAAAAABNjb2xybmNseAACAAIAAYAAAAAXaXBtYQAAAAAAAAABAAEEAQKDBAAAACVtZGF0EgAKCBgANogQEAwgMg8f8D///8WfhwB8+ErK42A='
  })
  return avifOk
}

/**
 * Draws a pre-rendered sequence on a canvas (object-fit: cover) and follows setProgress().
 * Frames download in the order from loadOrder(); until a frame arrives, the closest loaded
 * one is shown, so a fast scroll never shows a blank canvas.
 */
export class SequenceCanvas {
  readonly manifest: Manifest
  private frames: (ImageBitmap | undefined)[]
  private loaded = new Set<number>()
  private ctx: CanvasRenderingContext2D
  private want = 0
  private drawn = -1
  private aborted = false

  private constructor(private canvas: HTMLCanvasElement, private base: string, manifest: Manifest, private ext: 'avif' | 'webp') {
    this.manifest = manifest
    this.frames = new Array(manifest.frames)
    this.ctx = canvas.getContext('2d', { alpha: false })!
    this.resize()
    addEventListener('resize', this.resize)
  }

  static async open(canvas: HTMLCanvasElement, base: string): Promise<SequenceCanvas> {
    const manifest = (await (await fetch(`${base}/manifest.json`)).json()) as Manifest
    const s = new SequenceCanvas(canvas, base, manifest, (await supportsAvif()) ? 'avif' : 'webp')
    void s.load()
    return s
  }

  /** 0..1 along the story. */
  setProgress(p: number) {
    this.want = frameForProgress(p, this.manifest.frames)
    this.draw()
  }

  /** Jump to an exact frame (the street uses its own scroll map with stops). */
  setFrame(i: number) {
    this.want = Math.min(this.manifest.frames - 1, Math.max(0, Math.round(i)))
    this.draw()
  }

  get frame() { return this.drawn }

  destroy() {
    this.aborted = true
    removeEventListener('resize', this.resize)
    this.frames.forEach(f => f?.close())
  }

  private resize = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2)
    const r = this.canvas.getBoundingClientRect()
    this.canvas.width = Math.max(1, Math.round(r.width * dpr))
    this.canvas.height = Math.max(1, Math.round(r.height * dpr))
    this.drawn = -1
    this.draw()
  }

  private draw() {
    const i = nearestLoaded(this.want, this.loaded)
    if (i < 0 || i === this.drawn) return
    const img = this.frames[i]!
    const { width: cw, height: ch } = this.canvas
    const s = Math.max(cw / img.width, ch / img.height)
    const w = img.width * s, h = img.height * s
    this.ctx.drawImage(img, (cw - w) / 2, (ch - h) / 2, w, h)
    this.drawn = i
  }

  private async load() {
    const m = this.manifest
    const pattern = this.ext === 'avif' ? m.pattern : m.fallback
    const queue = loadOrder(m.frames, 8, m.stops.map(s => s.frame))
    const worker = async () => {
      while (queue.length && !this.aborted) {
        const i = queue.shift()!
        try {
          const blob = await (await fetch(frameUrl(this.base, pattern, i))).blob()
          this.frames[i] = await createImageBitmap(blob)
          this.loaded.add(i)
          if (Math.abs(i - this.want) <= Math.abs(this.drawn - this.want) || this.drawn < 0) this.draw()
        } catch { /* a missing frame just keeps its neighbour on screen */ }
      }
    }
    await Promise.all(Array.from({ length: 6 }, worker))
  }
}
