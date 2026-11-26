// @ts-check
import { defineConfig } from 'astro/config'
import node from '@astrojs/node'

// Pages are pre-rendered; only /api/cotizar runs on the server (see src/pages/api).
export default defineConfig({
  site: 'https://dengogt.com',
  output: 'static',
  adapter: node({ mode: 'standalone' }),
  server: { port: 4500, host: '127.0.0.1' },
  security: { checkOrigin: true },
})
