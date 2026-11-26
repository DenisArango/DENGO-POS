import { test, expect } from '@playwright/test'

const LUGARES = ['La tienda', 'La oficina', 'El restaurante', 'El colegio', 'La farmacia']

test.describe('sin JavaScript', () => {
  test.use({ javaScriptEnabled: false })
  test('la calle se lee como texto con sus enlaces a soluciones', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('¿Cuál es tu problema?')
    for (const l of LUGARES) await expect(page.getByRole('heading', { name: l })).toBeVisible()
    const enlaces = page.locator('.beat--on a[href^="/soluciones/"]')
    expect(await enlaces.count()).toBeGreaterThanOrEqual(5)
    // each stop shows its photo
    await expect(page.locator('.beat--intro .foto img')).toBeVisible()
  })
})

test('con JavaScript: al llegar a la tienda la escena cambia y aparece su frase', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('html')).toHaveClass(/con-escena/, { timeout: 20_000 })
  await page.locator('#tienda').scrollIntoViewIfNeeded()
  await page.evaluate(() => {
    const el = document.getElementById('tienda')!
    scrollTo(0, el.getBoundingClientRect().top + scrollY)
  })
  await expect(page.locator('canvas.escena')).not.toHaveAttribute('data-key', 'intro', { timeout: 10_000 })
  await expect(page.getByText('Cada venta cuenta, y ahora sabes cuánto.')).toBeVisible()
})

test('celular vertical carga la versión vertical', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const manifest = page.waitForRequest((r) => r.url().includes('manifest.json'), { timeout: 20_000 })
  await page.goto('/')
  expect((await manifest).url()).toContain('/calle/vertical-medio/manifest.json')
})

test.describe('reducir movimiento', () => {
  test.use({ reducedMotion: 'reduce' })
  test('fotos fijas, sin WebGL', async ({ page }) => {
    let pidioManifiesto = false
    page.on('request', (r) => { if (r.url().includes('manifest.json')) pidioManifiesto = true })
    await page.goto('/')
    await expect(page.locator('#calle')).toHaveAttribute('data-tier', 'minimo', { timeout: 20_000 })
    await expect(page.locator('html')).not.toHaveClass(/con-escena/)
    await expect(page.locator('.beat--intro .foto img')).toBeVisible()
    expect(pidioManifiesto).toBe(false)
  })
})

test('la escena de la calle no tapa la sección siguiente', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('html')).toHaveClass(/con-escena/, { timeout: 20_000 })
  await page.evaluate(() => scrollTo(0, document.getElementById('soluciones')!.offsetTop))
  await page.waitForTimeout(300)
  const encima = await page.evaluate(() => {
    const h = document.getElementById('sol-titulo')!.getBoundingClientRect()
    const el = document.elementFromPoint(h.left + 10, h.top + h.height / 2)
    return el?.id || el?.closest('[id]')?.id
  })
  expect(encima).toBe('sol-titulo')
})
