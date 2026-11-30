// TEMP (not committed): captures of the demo POS for the floating screens in the street video.
import { chromium } from '@playwright/test'
import fs from 'node:fs'
const OUT = 'renders/pos'; fs.mkdirSync(OUT, { recursive: true })
const login = await (await fetch('http://127.0.0.1:3011/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@dengo.gt', password: 'Admin1234!' }) })).json()
const b = await chromium.launch({ channel: 'chrome' })
const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 })
await ctx.addInitScript((auth) => {
  if (!localStorage.getItem('auth-storage')) localStorage.setItem('auth-storage', JSON.stringify({ state: { token: auth.token, user: auth.user, isAuthenticated: true }, version: 0 }))
}, login)
const p = await ctx.newPage()
for (const route of (process.argv[2] || 'dashboard,pos,reports').split(',').map((r) => '/' + r)) {
  await p.goto('http://127.0.0.1:5180' + route)
  await p.waitForTimeout(3500)
  const name = route.replace(/\W+/g, '_')
  await p.screenshot({ path: `${OUT}/${name}.png` })
  console.log('shot', route, p.url())
}
const nav = await p.locator('nav a, aside a').evaluateAll((els) => els.map((e) => e.getAttribute('href') + ' | ' + e.textContent.trim().slice(0, 30)))
console.log(nav.join('\n'))
await b.close()
