import { test, expect } from '@playwright/test'

const LUGARES = ['La tienda', 'La oficina', 'El restaurante', 'El colegio', 'La farmacia']

test.describe('sin JavaScript', () => {
  test.use({ javaScriptEnabled: false })
  test('la calle se lee como texto, con una foto por momento y enlaces a soluciones', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('¿Cuál es tu problema?')
    for (const l of LUGARES) await expect(page.getByRole('heading', { name: l })).toBeVisible()
    expect(await page.locator('.momento--solucion a[href^="/soluciones/"]').count()).toBeGreaterThanOrEqual(5)
    await expect(page.locator('.momento--intro .foto img')).toBeVisible()
  })
})

test('con JavaScript: el video avanza con el scroll y el reloj marca la hora de la tienda', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('html')).toHaveClass(/con-video/, { timeout: 20_000 })
  await page.evaluate(() => scrollTo(0, document.getElementById('tienda')!.offsetTop))
  await expect(page.locator('canvas.video')).not.toHaveAttribute('data-frame', '0', { timeout: 10_000 })
  await expect(page.locator('.reloj-hora')).toHaveText('8:05 p. m.')
  await expect(page.getByText('Cada venta cuenta, y ahora sabes cuánto.')).toBeVisible()
})

test('celular vertical pide su video', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const manifest = page.waitForRequest((r) => r.url().includes('/calle/video/') && r.url().endsWith('manifest.json'), { timeout: 20_000 })
  await page.goto('/')
  expect((await manifest).url()).toMatch(/\/calle\/video\/(vertical|horizontal)-medio\/manifest\.json$/)
})

test.describe('reducir movimiento', () => {
  test.use({ reducedMotion: 'reduce' })
  test('fotos fijas, sin video', async ({ page }) => {
    let pidio = false
    page.on('request', (r) => { if (r.url().includes('manifest.json')) pidio = true })
    await page.goto('/')
    await expect(page.locator('#calle')).toHaveAttribute('data-tier', 'minimo', { timeout: 20_000 })
    await expect(page.locator('html')).not.toHaveClass(/con-video/)
    await expect(page.locator('.momento--intro .foto img')).toBeVisible()
    expect(pidio).toBe(false)
  })
})

test('la calle no tapa la sección siguiente', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('html')).toHaveClass(/con-video/, { timeout: 20_000 })
  await page.evaluate(() => scrollTo(0, document.getElementById('soluciones')!.getBoundingClientRect().top + scrollY - 80))
  await page.waitForTimeout(300)
  const encima = await page.evaluate(() => {
    const h = document.getElementById('sol-titulo')!.getBoundingClientRect()
    const el = document.elementFromPoint(h.left + 20, h.top + h.height / 2)
    return el?.closest('[id]')?.id
  })
  expect(encima).toBe('sol-titulo')
})
