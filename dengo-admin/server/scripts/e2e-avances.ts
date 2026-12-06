export {}
// Migración desde un respaldo de Avances (PHP Point of Sale) por la API, contra un panel en
// simulate + Postgres local. Da de alta un cliente de prueba si no existe.
//   npx tsx server/scripts/e2e-avances.ts <respaldo.sql> [Cliente] [CÓDIGO]
import { readFileSync } from 'node:fs'

const [sql, name = 'LibreriaPruebaAvances', code = 'JYM'] = process.argv.slice(2)
if (!sql) { console.error('Uso: npx tsx server/scripts/e2e-avances.ts <respaldo.sql> [Cliente] [CÓDIGO]'); process.exit(1) }
const BASE = process.env.ADMIN_URL ?? 'http://127.0.0.1:4900'
const login = await fetch(`${BASE}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'dengo-admin-dev' }) })
const cookie = login.headers.get('set-cookie')!.split(';')[0]!
const call = async (path: string, init: RequestInit = {}) => {
  const r = await fetch(`${BASE}${path}`, { ...init, headers: { cookie, ...(init.body && typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}), ...(init.headers ?? {}) } })
  const text = await r.text()
  try { return { status: r.status, body: JSON.parse(text) as any } } catch { return { status: r.status, body: text as any } }
}
const wait = async (jobId: string) => {
  let j: any
  for (let i = 0; i < 300; i++) { j = (await call(`/api/jobs/${jobId}`)).body; if (j.status !== 'running') break; await new Promise(r => setTimeout(r, 1000)) }
  return j
}

if ((await call(`/api/clients/${name}`)).status === 404) {
  const body = {
    displayName: name.replace(/([a-z])([A-Z])/g, '$1 $2'), domain: `https://www.${name.toLowerCase()}.com`,
    contact: { name: 'Prueba', phone: '5555 0000', email: 'prueba@avances.gt' },
    admin: { name: 'Admin Prueba', email: 'admin@avances.gt' },
    branches: [{ name: 'Tienda', code }],
    modules: { pos: true, maestros: false, page: false, fel: false, ai: false }, aiMonthlyLimit: 0,
    web: false,
  }
  const start = await call('/api/clients', { method: 'POST', body: JSON.stringify(body) })
  const j = await wait(start.body.jobId)
  console.log('alta', j.status, j.error ?? '')
  if (j.status !== 'ok') process.exit(1)
}

const fd = new FormData()
fd.append('format', 'avances')
fd.append('branch', code.toLowerCase())
fd.append('sql', new Blob([readFileSync(sql)]), 'respaldo-avances.sql')
const up = await call(`/api/clients/${name}/migrations`, { method: 'POST', body: fd })
console.log('subida', up.status, up.body.error ?? '', 'lote', up.body.batch, 'errores', up.body.validation?.errors.length, 'avisos', up.body.validation?.warnings.length)
console.log('  stats', JSON.stringify(up.body.meta?.stats))
if (up.status !== 200) process.exit(1)

const bad = new FormData(); bad.append('format', 'avances'); bad.append('branch', 'JYM'); bad.append('sql', new Blob(['SELECT 1;']), 'x.sql')
console.log('respaldo inválido →', (await call(`/api/clients/${name}/migrations`, { method: 'POST', body: bad })).body.error)

const notes = await call(`/api/clients/${name}/migrations/${up.body.batch}/notas`)
console.log('notas', notes.status, String(notes.body).split('\n')[0], `(${String(notes.body).length} caracteres)`)

const run = async (dry: boolean) => {
  const s = await call(`/api/clients/${name}/migrations/${up.body.batch}/run`, { method: 'POST', body: JSON.stringify({ dry }) })
  const j = await wait(s.body.jobId)
  console.log(dry ? 'revisión' : 'importación', j.status, j.error ?? '', j.steps.map((x: any) => `${x.id}:${x.status}`).join(' '))
  console.log('  resumen', JSON.stringify(j.result?.summary))
  for (const l of j.lines.filter((l: any) => /📄|🔗|⚠️|↩️|✅ ventas|Revisión: se|❌/.test(l.text)).slice(0, 12)) console.log('   ', l.text)
}
await run(true)
await run(false)
await run(false) // otra vez: no debe duplicar
