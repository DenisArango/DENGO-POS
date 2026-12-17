import { test, expect, type Page } from '@playwright/test'

// /soluciones/colegios: Nidu, próximamente. The uniform swatches repaint the sample app.
const errores = (page: Page) => {
  const lista: string[] = []
  page.on('console', (m) => { if (m.type() === 'error') lista.push(m.text()) })
  page.on('pageerror', (e) => lista.push(String(e)))
  return lista
}

test.describe('sin JavaScript', () => {
  test.use({ javaScriptEnabled: false })
  test('el día del colegio se lee como texto y se puede pedir Nidu', async ({ page }) => {
    await page.goto('/soluciones/colegios')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Que ninguna familia tenga que llamar para saber cómo va su hijo.')
    await expect(page.getByText('Próximamente', { exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: /La lista, en menos de 15 segundos/ })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Más adelante' })).toBeVisible()
    const href = await page.getByRole('link', { name: 'Quiero Nidu en mi colegio' }).first().getAttribute('href')
    expect(decodeURIComponent(href!)).toContain('quiero Nidu en mi colegio')
  })
})

test('carga sin errores y el uniforme pinta la app', async ({ page }) => {
  const e = errores(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/soluciones/colegios')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.getByRole('button', { name: 'Vino y gris' }).click()
  await expect(page.getByRole('button', { name: 'Vino y gris' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.nidu')).toHaveAttribute('data-uniforme', 'vino', { timeout: 4000 })
  // the header eases into the new colour
  await expect.poll(() => page.locator('.n-app-cabeza').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(122, 31, 43)')
  const href = decodeURIComponent((await page.locator('[data-pedir-nidu]').first().getAttribute('href'))!)
  expect(href).toContain('Los colores de nuestro uniforme son vino y gris.')
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await page.waitForTimeout(800)
  expect(e).toEqual([])
})

test.describe('reducir movimiento', () => {
  test.use({ reducedMotion: 'reduce' })
  test('el color cambia al instante, sin gota', async ({ page }) => {
    await page.goto('/soluciones/colegios')
    await expect(page.locator('.n-hero')).toHaveClass(/n-hero--quieto/)
    await page.getByRole('button', { name: 'Verde y amarillo' }).click()
    await expect(page.locator('.nidu')).toHaveAttribute('data-uniforme', 'verde')
  })
})
