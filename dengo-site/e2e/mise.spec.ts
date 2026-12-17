import { test, expect, type Page } from '@playwright/test'

// /soluciones/restaurantes: Mise, one service day and the plan calculator (prices: mise-by-rengo Docs/21).
const errores = (page: Page) => {
  const lista: string[] = []
  page.on('console', (m) => { if (m.type() === 'error') lista.push(m.text()) })
  page.on('pageerror', (e) => lista.push(String(e)))
  return lista
}
const total = (page: Page) => page.locator('#ticket-mise [data-total]')

test.describe('sin JavaScript', () => {
  test.use({ javaScriptEnabled: false })
  test('la historia y los precios se leen como texto', async ({ page }) => {
    await page.goto('/soluciones/restaurantes')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Todo en su lugar antes del servicio.')
    await expect(page.getByRole('heading', { name: 'Se fue el internet. El servicio no.' })).toBeVisible()
    await expect(page.getByText('La caja cobra con un QR')).toBeVisible()
    await expect(page.locator('.plan')).toHaveCount(3)
    await expect(total(page)).toHaveText('Q325')
  })
})

test('carga sin errores y el titular aparece tras la gota', async ({ page }) => {
  const e = errores(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/soluciones/restaurantes')
  await expect(page.locator('html')).not.toHaveClass(/mise-anim/, { timeout: 6000 })
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await page.waitForTimeout(800)
  expect(e).toEqual([])
})

test('la calculadora arma el total y el mensaje de WhatsApp', async ({ page }) => {
  await page.goto('/soluciones/restaurantes#precios')
  await expect(total(page)).toHaveText('Q325')
  await page.locator('label.plan--pro-fel').click()
  await expect(total(page)).toHaveText('Q350')
  const mas = page.getByRole('button', { name: 'Más sucursales' })
  await mas.click(); await mas.click()
  await expect(total(page)).toHaveText('Q600')
  await page.getByRole('button', { name: 'Más preguntas al asistente' }).click()
  await page.locator('.pago label', { hasText: 'El año' }).click()
  await expect(page.locator('#ticket-mise [data-ano]')).toHaveText('Q6,800') // 600 × 10 + 700 + 100
  await expect(page.locator('#ticket-mise')).toContainText('Te ahorras Q1,400')
  const href = decodeURIComponent((await page.locator('[data-pedir]').getAttribute('href'))!)
  expect(href).toContain('quiero Mise Pro con facturación con 3 sucursales y 100 preguntas al asistente con IA, pagando el año')
  expect(href).toContain('Q600 al mes y Q6,800 el primer año')
})

test('el Básico no tiene sucursales ni asistente', async ({ page }) => {
  await page.goto('/soluciones/restaurantes#precios')
  await page.getByRole('button', { name: 'Más sucursales' }).click()
  await page.locator('label.plan--basico').click()
  await expect(total(page)).toHaveText('Q300')
  await expect(page.getByRole('button', { name: 'Más sucursales' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Más preguntas al asistente' })).toBeDisabled()
  // back to Pro, the branch is still there
  await page.locator('label.plan--pro').click()
  await expect(total(page)).toHaveText('Q475')
})

test.describe('reducir movimiento', () => {
  test.use({ reducedMotion: 'reduce' })
  test('nada se esconde ni se fija con el scroll', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/soluciones/restaurantes')
    await expect(page.locator('html')).not.toHaveClass(/mise-anim/)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.waitForTimeout(1500)
    await expect(page.locator('.viva')).toHaveCount(0)
    await expect(page.locator('.tira--precuenta')).toBeVisible()
  })
})
