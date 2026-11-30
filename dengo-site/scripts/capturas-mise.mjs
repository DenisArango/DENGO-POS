// Pantallas reales de Mise (sistema para restaurantes), tomadas en local con los usuarios demo.
// Fuente: capturas @2x en la carpeta que se pase como argumento.
import sharp from 'sharp'
const SRC = process.argv[2]
const OUT = 'public/capturas/mise'
const JOBS = [
  ['ana-terraza.png', 'mesas', { left: 0, top: 0, width: 780, height: 1280 }, 520],
  ['ana-modificador.png', 'pedido', { left: 0, top: 0, width: 780, height: 1688 }, 520],
  ['ana-pedido.png', 'revisar', { left: 0, top: 0, width: 780, height: 1688 }, 520],
  ['kds-tarjeta.png', 'cocina', null, 620],
  ['caja-1.png', 'caja', { left: 580, top: 130, width: 1420, height: 1300 }, 760],
]
for (const [f, name, crop, w] of JOBS) {
  let img = sharp(`${SRC}/${f}`)
  if (crop) img = img.extract(crop)
  await img.resize({ width: w }).webp({ quality: 80 }).toFile(`${OUT}/${name}.webp`)
  console.log('ok', name)
}
