// node assemble.js <out_dir>: traces each layer mask with potrace and writes <name>.svg
const fs = require('fs'), path = require('path')
const { Potrace } = require(path.join(process.env.PW_DIR, 'node_modules', 'potrace'))
const out = process.argv[2]
const traceD = (file) => new Promise((res, rej) => {
  const p = new Potrace({ threshold: 128, turdSize: 600, alphaMax: 0.5, optCurve: true, optTolerance: 0.2, blackOnWhite: true })
  p.loadImage(file, (err) => {
    if (err) return rej(err)
    const tag = p.getPathTag()
    res((/ d="([^"]+)"/.exec(tag) || [])[1] || '')
  })
})
;(async () => {
  for (const f of fs.readdirSync(out).filter(f => f.endsWith('.json'))) {
    const m = JSON.parse(fs.readFileSync(path.join(out, f), 'utf8'))
    let defs = '', body = ''
    for (const l of m.layers) {
      const d = await traceD(l.mask)
      let fill = l.fill
      if (l.gradient) {
        const g = l.gradient
        defs = `<defs><linearGradient id="dengo-naranja" gradientUnits="userSpaceOnUse" x1="${g.x1.toFixed(1)}" y1="${g.y1.toFixed(1)}" x2="${g.x2.toFixed(1)}" y2="${g.y2.toFixed(1)}"><stop offset="0" stop-color="${g.c1}"/><stop offset="1" stop-color="${g.c2}"/></linearGradient></defs>`
        fill = 'url(#dengo-naranja)'
      }
      body += `<path id="${l.name}" fill="${fill}" fill-rule="evenodd" d="${d}"/>`
      fs.unlinkSync(l.mask)
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${m.W} ${m.H}" width="${m.w}" height="${m.h}" role="img" aria-label="DENGO">${defs}${body}</svg>\n`
    fs.writeFileSync(path.join(out, m.name + '.svg'), svg)
    fs.unlinkSync(path.join(out, f))
    console.log(`${m.name}.svg  ${m.w}x${m.h}  ${(svg.length / 1024).toFixed(0)} KB`)
  }
})().catch(e => { console.error(e); process.exit(1) })
