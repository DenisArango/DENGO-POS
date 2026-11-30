import { test, expect } from '@playwright/test'

// Portada «La calle que se enciende» (30-nov-2026): the street is a selector, the page goes from night to noon.

test.describe('sin JavaScript', () => {
  test.use({ javaScriptEnabled: false })
  test('todo se lee como texto: qué es DENGO, la tienda, las siete soluciones y cotizar', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Tu negocio, con la luz encendida')
    await expect(page.getByText('Punto de venta, facturación FEL, páginas web y sistemas con IA')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'La tienda' })).toBeVisible()
    await expect(page.locator('.local')).toHaveCount(5)
    await expect(page.locator('.fila')).toHaveCount(7)
    await expect(page.getByRole('heading', { name: 'Cuéntanos qué te pasa' })).toBeAttached()
  })
})

test('tocar un negocio lo enciende y muestra su panel', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Colegio' }).click()
  await expect(page.getByRole('button', { name: 'Colegio' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('heading', { name: 'El colegio' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'La tienda' })).toBeHidden()
})

test('el cielo y el reloj siguen la sección: al cotizar es mediodía', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-hora', 'noche')
  await page.evaluate(() => document.getElementById('cotizar')!.scrollIntoView({ block: 'center' }))
  await expect(page.locator('html')).toHaveAttribute('data-hora', 'mediodia')
  await expect(page.locator('[data-reloj-hora]')).toHaveText('12:00 p. m.')
})

test('el armador compone el mensaje de WhatsApp', async ({ page }) => {
  await page.goto('/')
  await page.locator('#armador label', { hasText: 'una farmacia' }).click()
  await page.locator('#armador label', { hasText: 'Mis reportes son un Excel eterno' }).click()
  await expect(page.locator('[data-mensaje]')).toHaveText('Hola DENGO, tengo una farmacia. Quiero resolver esto: mis reportes son un Excel eterno.')
  const href = await page.locator('[data-enviar]').getAttribute('href')
  expect(decodeURIComponent(href!)).toContain('tengo una farmacia')
})

test('«Cotizar para mi tienda» llega con la tienda elegida', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Oficina' }).click()
  await page.getByRole('link', { name: 'Cotizar para mi oficina' }).click()
  await expect(page.locator('[data-mensaje]')).toHaveText('Hola DENGO, tengo una oficina.')
})

test('la portada pesa poco: menos de 1.5 MB al cargar', async ({ page }) => {
  await page.goto('/')
  await page.waitForTimeout(2500)
  const bytes = await page.evaluate(() => performance.getEntriesByType('resource').reduce((a, r) => a + ((r as PerformanceResourceTiming).transferSize || 0), 0))
  expect(bytes).toBeLessThan(1.5e6)
})

test.describe('reducir movimiento', () => {
  test.use({ reducedMotion: 'reduce' })
  test('la calle queda quieta pero se puede elegir', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Farmacia' }).click()
    await expect(page.getByRole('heading', { name: 'La farmacia' })).toBeVisible()
  })
})
