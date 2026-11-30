import { defineConfig } from '@playwright/test'

// e2e against the built site (npm run build first): astro preview serves dist/.
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  use: { baseURL: 'http://127.0.0.1:4510', channel: 'chrome', headless: true },
  webServer: { command: 'npx astro preview --port 4510 --host 127.0.0.1', url: 'http://127.0.0.1:4510', reuseExistingServer: true, timeout: 60_000 },
  projects: [{ name: 'chrome', use: { launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } } }],
})
