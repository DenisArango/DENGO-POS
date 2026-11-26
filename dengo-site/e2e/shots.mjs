// Visual check of the homepage at several story points: node e2e/shots.mjs [outDir]
import { chromium } from '@playwright/test'
import fs from 'node:fs'

const out = process.argv[2] || 'renders/shots'
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const [name, vp] of [['pc', { width: 1440, height: 900 }], ['cel', { width: 390, height: 844 }]]) {
  const page = await browser.newPage({ viewport: vp, deviceScaleFactor: 1 })
  page.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text()) })
  page.on('pageerror', (e) => console.log('pageerror:', e.message))
  await page.goto('http://127.0.0.1:4510/', { waitUntil: 'load' })
  await page.waitForTimeout(2500)
  const beats = await page.evaluate(() => document.querySelectorAll('.beat').length)
  const H = vp.height
  for (const [label, at] of [['0-intro', 0], ['1-tienda-off', 1], ['1b-tienda-encendiendo', 1.5], ['2-tienda-on', 2], ['3-viaje', 2.55], ['11-amanecer', beats - 1]]) {
    await page.evaluate((y) => scrollTo(0, y), at * H)
    await page.waitForTimeout(1200)
    await page.screenshot({ path: `${out}/${name}-${label}.png` })
  }
  await page.evaluate(() => document.getElementById('soluciones').scrollIntoView())
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${out}/${name}-soluciones.png`, fullPage: false })
  await page.evaluate(() => document.querySelector('.evolucion').scrollIntoView())
  await page.evaluate(() => scrollBy(0, innerHeight * 1.2))
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${out}/${name}-evolucion.png` })
  await page.evaluate(() => document.querySelector('.cierre').scrollIntoView())
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${out}/${name}-cierre.png` })
  await page.close()
}
await browser.close()
console.log('capturas en', out)
