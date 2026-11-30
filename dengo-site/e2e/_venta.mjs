// TEMP (not committed): one demo sale in the POS, screenshots at each step.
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
const shot = async (n) => { await p.waitForTimeout(1200); await p.screenshot({ path: `${OUT}/venta-${n}.png` }); console.log('shot', n) }
await p.goto('http://127.0.0.1:5180/pos'); await p.waitForTimeout(3000)
const caja = p.getByText('Caja principal #1'); if (await caja.count()) { await caja.first().click(); await p.waitForTimeout(1500) }
await shot('1-vacia')
const search = p.getByPlaceholder(/buscar producto/i)
for (const q of (process.argv[2] || 'Cuaderno,Lapicero,Borrador,Regla').split(',')) {
  await search.fill(q); await p.waitForTimeout(1200)
  const opt = p.locator('button').filter({ hasText: new RegExp(q, 'i') }).filter({ hasText: /Stock/ }).first()
  if (await opt.count()) { await opt.click(); await p.waitForTimeout(700) }
}
await p.waitForTimeout(3500)  // let the toast go
await shot('2-carrito')
if (process.argv[3] === 'cobrar') {
  await p.getByText('¿Generar factura?').click(); await p.waitForTimeout(800)
  await shot('3-factura-marcada')
  await p.getByRole('button', { name: /^Cobrar/ }).click(); await p.waitForTimeout(2000)
  await shot('4-cobrar')
  for (const t of [/Confirmar/i, /Completar/i, /Cobrar/i, /Aceptar/i]) {
    const btn = p.getByRole('dialog').getByRole('button', { name: t })
    if (await btn.count()) { await btn.first().click(); await p.waitForTimeout(5000); await shot('5-despues'); break }
  }
  await shot('6-final')
}
const buttons = await p.locator('button').evaluateAll((els) => els.map((e) => e.textContent.trim()).filter(Boolean))
console.log('botones:', buttons.slice(0, 60).join(' | '))
await b.close()
