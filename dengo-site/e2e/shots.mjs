// Visual check of the homepage at several story moments: node e2e/shots.mjs [outDir]
import { chromium } from '@playwright/test'
import fs from 'node:fs'

const out = process.argv[2] || 'renders/shots'
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const MOMENTOS = ['inicio', 'tienda-problema', 'tienda', 'oficina', 'amanece', 'factura', 'crece']
for (const [name, vp] of [['pc', { width: 1440, height: 900 }], ['cel', { width: 390, height: 844 }]]) {
  const page = await browser.newPage({ viewport: vp, deviceScaleFactor: 1 })
  page.on('pageerror', (e) => console.log('pageerror:', e.message))
  await page.goto('http://127.0.0.1:4510/', { waitUntil: 'load' })
  await page.waitForTimeout(3000)
  for (const id of MOMENTOS) {
    await page.evaluate((i) => scrollTo(0, document.getElementById(i).offsetTop + document.getElementById('calle').offsetTop), id)
    await page.waitForTimeout(1200)
    await page.screenshot({ path: `${out}/${name}-${id}.png` })
  }
  for (const [label, sel] of [['soluciones', '#soluciones'], ['ruta', '.ruta'], ['cierre', '.cierre']]) {
    await page.evaluate((s) => { const el = document.querySelector(s); scrollTo(0, el.getBoundingClientRect().top + scrollY - 70) }, sel)
    await page.waitForTimeout(700)
    await page.screenshot({ path: `${out}/${name}-${label}.png` })
  }
  await page.close()
}
await browser.close()
console.log('capturas en', out)
