// Video frames → web sequence: AVIF (+WebP fallback) per orientation and tier, a manifest, chapter posters
// for the no-JS / reduced-motion version, and the chapter timeline for the page.
//   node scripts/encode-video.mjs [horizontal|vertical ...]
// Input: renders/anim/<orientation>/f####.jpg (Blender, 1 of every STEP frames) + renders/anim/timeline.json
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..')
const R = (...p) => path.join(ROOT, ...p)
const STEP = 2
const TIERS = { horizontal: { alto: 1920, medio: 1600 }, vertical: { alto: 1080, medio: 810 } }  // Denis: never below 1080-class sharpness
const Q = { avif: 52, webp: 70 }
const orients = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(TIERS)
const timeline = JSON.parse(fs.readFileSync(R('renders', 'anim', 'timeline.json'), 'utf8'))
const chapters = Object.entries(timeline.marks).filter(([id]) => id in timeline.clock).map(([id, f]) => ({ id, frame: Math.round(f / STEP) }))

async function pool(items, n, fn) {
  const q = [...items]
  await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()) }))
}

for (const orient of orients) {
  const src = process.env.ANIM_SRC ? R(process.env.ANIM_SRC) : R('renders', 'anim', orient)  // ANIM_SRC: test with the preview frames
  if (!fs.existsSync(src)) { console.log('sin render:', orient); continue }
  const files = fs.readdirSync(src).filter((f) => /^f\d{4}\.jpg$/.test(f)).sort()
  for (const [tier, width] of Object.entries(TIERS[orient])) {
    const out = R('public', 'calle', 'video', `${orient}-${tier}`)
    fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true })
    let bytes = 0
    await pool(files.map((f, i) => [f, i]), 3, async ([f, i]) => {
      const name = `f${String(i).padStart(4, '0')}`
      const img = sharp(path.join(src, f)).resize({ width })
      await img.clone().avif({ quality: Q.avif, effort: 5 }).toFile(path.join(out, `${name}.avif`))
      await img.clone().webp({ quality: Q.webp }).toFile(path.join(out, `${name}.webp`))
      bytes += fs.statSync(path.join(out, `${name}.avif`)).size
    })
    const meta = await sharp(path.join(src, files[0])).metadata()
    const height = Math.round(width * meta.height / meta.width)
    fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({
      frames: files.length, width, height, pattern: 'f%04d.avif', fallback: 'f%04d.webp',
      stops: chapters.map((c) => ({ lugar: c.id, frame: c.frame })), camera: '',
    }))
    console.log(`${orient}-${tier}: ${files.length} cuadros, ${(bytes / 1048576).toFixed(1)} MB en AVIF`)
  }
  // posters: one still per chapter (no-JS and reduced motion), taken a bit after it starts so the place is lit
  const posters = R('public', 'calle', 'video', `${orient}-posters`); fs.mkdirSync(posters, { recursive: true })
  for (const c of chapters) {
    const i = Math.min(files.length - 1, c.frame + 30)
    const img = sharp(path.join(src, files[i])).resize({ width: TIERS[orient].medio })
    await img.clone().avif({ quality: 55 }).toFile(path.join(posters, `${c.id}.avif`))
    await img.clone().webp({ quality: 72 }).toFile(path.join(posters, `${c.id}.webp`))
  }
  if (orient === 'horizontal') {
    fs.mkdirSync(R('public', 'og'), { recursive: true })
    await sharp(path.join(src, files[chapters.find((c) => c.id === 'tienda').frame + 34])).resize(1200, 630, { fit: 'cover' }).jpeg({ quality: 82 }).toFile(R('public', 'og', 'inicio.jpg'))
  }
}
fs.writeFileSync(R('src', 'content', 'calle-timeline.json'), JSON.stringify({ ...timeline, step: STEP }, null, 1))
console.log('línea de tiempo → src/content/calle-timeline.json')
