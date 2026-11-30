// Recorta y comprime las capturas reales del sistema (renders/pos*) para la portada.
import sharp from 'sharp'
const SRC = 'renders'
const OUT = 'public/capturas'
// [archivo, nombre, recorte {left, top, width, height} en px del original]
const JOBS = [
  ['pos/venta-2-carrito.png', 'venta', { left: 300, top: 70, width: 1300, height: 812 }],
  ['pos/_fel.png', 'fel', { left: 0, top: 0, width: 800, height: 500 }],
  ['pos/web.png', 'web', { left: 300, top: 70, width: 1300, height: 812 }],
  ['pos/ia-1.png', 'ia', { left: 300, top: 70, width: 1300, height: 812 }],
  ['pos/_reports.png', 'reporte-ventas', { left: 300, top: 70, width: 1300, height: 812 }],
  ['pos/_dashboard.png', 'inicio', { left: 300, top: 70, width: 1300, height: 812 }],
]
for (const [f, name, crop] of JOBS) {
  const img = sharp(`${SRC}/${f}`).extract(crop)
  await img.clone().resize({ width: 1040 }).webp({ quality: 78 }).toFile(`${OUT}/${name}.webp`)
  await img.clone().resize({ width: 560 }).webp({ quality: 74 }).toFile(`${OUT}/${name}-560.webp`)
  console.log('ok', name)
}
