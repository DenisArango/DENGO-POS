// TEMP (not committed): asks the demo POS AI analyst one question and screenshots the answer; also the website screen.
import { chromium } from '@playwright/test'
const OUT = 'renders/pos'
const login = await (await fetch('http://127.0.0.1:3011/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@dengo.gt', password: 'Admin1234!' }) })).json()
const b = await chromium.launch({ channel: 'chrome' })
const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 })
await ctx.addInitScript((auth) => {
  if (!localStorage.getItem('auth-storage')) localStorage.setItem('auth-storage', JSON.stringify({ state: { token: auth.token, user: auth.user, isAuthenticated: true }, version: 0 }))
}, login)
const p = await ctx.newPage()
await p.goto('http://127.0.0.1:5180/website'); await p.waitForTimeout(3500)
await p.screenshot({ path: `${OUT}/web.png` })
await p.goto('http://127.0.0.1:5180/reports/custom'); await p.waitForTimeout(3500)
await p.screenshot({ path: `${OUT}/ia-0.png` })
const box = p.getByPlaceholder(/^Ej:/)
await box.fill('¿Qué productos me dejan más ganancia y cuáles se venden mucho pero con poco margen?')
await p.keyboard.press('Enter')
for (let i = 0; i < 24; i++) { await p.waitForTimeout(5000); await p.screenshot({ path: `${OUT}/ia-1.png` }); if (await p.getByText(/Q\s?[\d,]+/).count() > 3) break }
await p.waitForTimeout(3000)
await p.screenshot({ path: `${OUT}/ia-1.png` })
console.log('listo')
await b.close()
