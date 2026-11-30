// Photos → web: AVIF (+WebP fallback) per orientation and tier, depth maps, notes, evolution, OG image.
//   node scripts/encode.mjs
// Inputs come from ai/keys.sh (renders/keys/<orientation>/foto, *_depth.png, keys.json) and ai/evolucion.sh.
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..')
const R = (...p) => path.join(ROOT, ...p)
const TIERS = { horizontal: { alto: 1920, medio: 1280 }, vertical: { alto: 1080, medio: 720 } }
const kb = (f) => fs.statSync(f).size / 1024

async function photo(src, dst, width) {
  const img = sharp(src).resize({ width })
  await img.clone().avif({ quality: 62, effort: 6 }).toFile(dst + '.avif')
  await img.clone().webp({ quality: 72 }).toFile(dst + '.webp')
}

async function streets() {
  const notesOut = R('public', 'calle', 'notas'); fs.mkdirSync(notesOut, { recursive: true })
  for (const orient of Object.keys(TIERS)) {
    const dir = R('renders', 'keys', orient)
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'keys.json'), 'utf8'))
    for (const [tier, width] of Object.entries(TIERS[orient])) {
      const out = R('public', 'calle', `${orient}-${tier}`); fs.mkdirSync(out, { recursive: true })
      const base = `/calle/${orient}-${tier}`
      let total = 0
      const keys = []
      for (const k of meta.keys) {
        const src = path.join(dir, 'foto', `${k.id}.png`)
        if (!fs.existsSync(src)) throw new Error(`falta la foto ${src} (corre ai/keys.sh)`)
        await photo(src, path.join(out, k.id), width)
        await sharp(path.join(dir, `${k.id}_depth.png`)).greyscale().resize({ width: Math.round(width / 2) }).blur(1.2)
          .webp({ quality: 80 }).toFile(path.join(out, `${k.id}-d.webp`))
        total += kb(path.join(out, `${k.id}.avif`)) + kb(path.join(out, `${k.id}-d.webp`))
        keys.push({ ...k, img: `${base}/${k.id}.avif`, fallback: `${base}/${k.id}.webp`, depth: `${base}/${k.id}-d.webp` })
      }
      const h = Math.round(width * meta.height / meta.width)
      const notes = meta.notes.map((n) => ({ ...n, src: `/calle/notas/${n.tex}.webp` }))
      fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ width, height: h, keys, notes }))
      console.log(`${orient}-${tier}: ${keys.length} llaves, ${(total / 1024).toFixed(2)} MB (AVIF + profundidad)`)
    }
    for (const n of meta.notes) {
      await sharp(R('blender', 'cache', 'gen', `${n.tex}.png`)).resize({ width: 512 }).webp({ quality: 82, alphaQuality: 90 })
        .toFile(path.join(notesOut, `${n.tex}.webp`))
    }
  }
}

async function evolution() {
  const out = R('public', 'evolucion'); fs.mkdirSync(out, { recursive: true })
  for (const n of ['1_cuaderno', '2_caja', '3_factura', '4_pedidos', '5_crece']) {
    const src = R('renders', 'evolucion', 'foto', `${n}_final.png`)
    if (!fs.existsSync(src)) { console.log('sin evolución:', src); return }
    await photo(src, path.join(out, n), 1600)
    await photo(src, path.join(out, `${n}-800`), 800)
  }
  console.log('evolución: 5 etapas')
}

async function og() {
  const src = R('renders', 'keys', 'horizontal', 'foto', 'tienda_on.png')
  fs.mkdirSync(R('public', 'og'), { recursive: true })
  await sharp(src).resize(1200, 630, { fit: 'cover' }).jpeg({ quality: 82 }).toFile(R('public', 'og', 'inicio.jpg'))
  console.log('og: /og/inicio.jpg')
}

await streets()
await evolution()
await og()
