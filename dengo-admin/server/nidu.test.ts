import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import bcrypt from 'bcryptjs'
import { loadConfig } from './config.js'
import { parseEnv } from './lib/env-file.js'
import { takenPorts } from './lib/registry.js'
import { dbNames, listSchools, linkTarget, niduPaths, pointLink, renderSchoolCaddy, renderSchoolEnv, schoolHost, writeSchoolFile } from './lib/nidu.js'
import { niduProvisionSchema, planSchool } from './jobs/nidu.js'
import { maskSchoolEnv } from './routes/nidu.js'

process.env.NODE_ENV = 'test'
const cfg = (extra: Record<string, string> = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'dadm-nidu-'))
  return loadConfig({
    ADMIN_MODE: 'simulate', ADMIN_PASSWORD_HASH: bcrypt.hashSync('clave-correcta-123', 4), SESSION_SECRET: 'x'.repeat(40),
    DENGO_ROOT: root, NIDU_ROOT: join(root, 'nidu'), ...extra,
  })
}
const input = (extra: Record<string, unknown> = {}) => niduProvisionSchema.parse({
  code: 'lospinos', name: 'Colegio Mixto Los Pinos', primaryColor: '#1d3a8a', secondaryColor: '#f2b705',
  director: { name: 'Ana Lucía Morales', email: 'Directora@LosPinos.edu.gt' }, ...extra,
})

test('nidu: el colegio va en <código>.dengogt.com, o en su propio dominio', () => {
  const c = cfg()
  assert.equal(schoolHost(c, 'lospinos'), 'lospinos.dengogt.com')
  assert.equal(schoolHost(cfg({ NIDU_DOMAIN: 'Colegios.GT' }), 'lospinos'), 'lospinos.colegios.gt')
  assert.equal(schoolHost(c, 'lospinos', 'https://Plataforma.LosPinos.edu.gt/'), 'plataforma.lospinos.edu.gt')
})

test('nidu: el formulario valida código, dominio propio y colores', () => {
  assert.equal(input().director.email, 'directora@lospinos.edu.gt')
  assert.throws(() => input({ code: 'Los Pinos' }))
  assert.throws(() => input({ code: '-pinos' }))
  assert.throws(() => input({ customHost: 'no es dominio' }))
  assert.throws(() => input({ primaryColor: 'azul' }))
  assert.equal(input({ customHost: 'plataforma.lospinos.edu.gt' }).customHost, 'plataforma.lospinos.edu.gt')
})

test('nidu: base y roles a partir del código (guiones a guion bajo)', () => {
  assert.deepEqual(dbNames('san-jose'), { db: 'nidu_san_jose', owner: 'nidu_san_jose', app: 'nidu_san_jose_app' })
})

test('nidu: el .env trae llaves de 32 bytes en base64, el rol de la app y el SMTP del panel', () => {
  const c = cfg({ NIDU_SMTP_URL: 'smtp://u:p@smtp.resend.com:587', NIDU_MAIL_FROM: 'no-responder@dengogt.com' })
  const env = parseEnv(renderSchoolEnv(c, {
    code: 'lospinos', name: 'Los Pinos', host: 'lospinos.dengogt.com', port: 5101,
    appUrl: 'postgresql://nidu_lospinos_app:a@localhost:5432/nidu_lospinos', ownerUrl: 'postgresql://nidu_lospinos:o@localhost:5432/nidu_lospinos',
    filesDir: '/home/deploy/nidu/schools/lospinos/files',
  }))
  assert.equal(Buffer.from(env.TOKEN_SECRET!, 'base64').length, 32)
  assert.equal(Buffer.from(env.TOTP_ENCRYPTION_KEY!, 'base64').length, 32)
  assert.notEqual(env.TOKEN_SECRET, env.TOTP_ENCRYPTION_KEY)
  assert.match(env.DATABASE_URL!, /nidu_lospinos_app/)
  assert.match(env.OWNER_DATABASE_URL!, /\/\/nidu_lospinos:/)
  assert.equal(env.PUBLIC_ORIGIN, 'https://lospinos.dengogt.com')
  assert.equal(env.NODE_ENV, 'production')
  assert.equal(env.MAIL_DRIVER, 'smtp')
  assert.equal(env.SMTP_URL, 'smtp://u:p@smtp.resend.com:587')
  assert.equal(env.PUSH_DRIVER, 'expo')
  // Without SMTP in the panel, mail stays in the log.
  assert.equal(parseEnv(renderSchoolEnv(cfg(), { code: 'x1', name: 'X', host: 'x1.dengogt.com', port: 5102, appUrl: 'a', ownerUrl: 'o', filesDir: '/f' })).MAIL_DRIVER, 'console')
})

test('nidu: Caddy manda /api al proceso y lo demás a la web de su versión, con los encabezados de seguridad', () => {
  const block = renderSchoolCaddy('lospinos', 'lospinos.dengogt.com', 5101, '/home/deploy/nidu/schools/lospinos/app/apps/web/dist')
  assert.match(block, /^lospinos\.dengogt\.com \{/m)
  assert.match(block, /reverse_proxy 127\.0\.0\.1:5101/)
  assert.match(block, /root \* \/home\/deploy\/nidu\/schools\/lospinos\/app\/apps\/web\/dist/)
  assert.match(block, /Content-Security-Policy "default-src 'self';/)
  assert.match(block, /frame-ancestors 'none'/)
  assert.match(block, /try_files \{path\} \/index\.html/)
})

test('nidu: los puertos de los colegios cuentan como ocupados para todos, y el primero es 5101', async () => {
  const c = cfg()
  assert.equal((await planSchool(c, input())).port, 5101)
  mkdirSync(join(niduPaths(c).schools, 'lospinos'), { recursive: true })
  writeFileSync(join(niduPaths(c).schools, 'lospinos', '.env'), 'PORT=5101\n')
  await writeSchoolFile(c, {
    code: 'lospinos', name: 'Los Pinos', host: 'lospinos.dengogt.com', port: 5101, createdAt: new Date().toISOString(),
    archived: false, release: 'abc', caddyPending: false, directorEmail: 'd@x.gt',
  })
  assert.deepEqual((await listSchools(c)).map((s) => s.file.code), ['lospinos'])
  assert.ok((await takenPorts(c)).has(5101))
  assert.equal((await planSchool(c, input({ code: 'robles' }))).port, 5102)
})

test('nidu: cambiar el enlace de versión no toca lo que había en la anterior', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dadm-link-'))
  const a = join(root, 'a'); const b = join(root, 'b')
  mkdirSync(a); mkdirSync(b)
  writeFileSync(join(a, 'archivo.txt'), 'sigue aquí')
  const link = join(root, 'app')
  await pointLink(link, a)
  await pointLink(link, b)
  assert.match(String(await linkTarget(link)), /b$/)
  const { readFileSync } = await import('node:fs')
  assert.equal(readFileSync(join(a, 'archivo.txt'), 'utf8'), 'sigue aquí')
})

test('nidu: la ficha nunca muestra contraseñas de bases, SMTP ni llaves', () => {
  const masked = maskSchoolEnv({
    DATABASE_URL: 'postgresql://nidu_x_app:secreto1@localhost:5432/nidu_x',
    OWNER_DATABASE_URL: 'postgresql://nidu_x:secreto2@localhost:5432/nidu_x',
    SMTP_URL: 'smtp://resend:secreto3@smtp.resend.com:587',
    TOKEN_SECRET: 'abcdefghijklmnopsecreto4', TOTP_ENCRYPTION_KEY: 'abcdefghijsecreto5', PORT: '5101',
  })
  const text = JSON.stringify(masked)
  for (const secret of ['secreto1', 'secreto2', 'secreto3', 'secreto4', 'secreto5']) assert.ok(!text.includes(secret), secret)
  assert.equal(masked.PORT, '5101')
  assert.match(masked.SMTP_URL!, /^smtp:\/\/resend:••••@smtp\.resend\.com:587$/)
})

test('nidu: cada colegio arranca con límite de memoria y su .env', async () => {
  const { niduProvisionSteps } = await import('./jobs/nidu.js')
  const steps = niduProvisionSteps(cfg(), input())
  const pm2 = steps.find((st) => st.id === 'pm2')!
  const calls: string[][] = []
  await pm2.run({ data: { dir: '/n/schools/lospinos', app: '/n/schools/lospinos/app' }, sh: async (_cmd: string, args: string[]) => { calls.push(args); return { code: 0, out: '' } } } as never)
  const start = calls[0]!
  assert.equal(start[0], 'start')
  assert.ok(start.includes('--max-memory-restart') && start[start.indexOf('--max-memory-restart') + 1] === '300M')
  assert.ok(start.some((a) => a.startsWith('--node-args=--env-file=') && a.includes('--max-old-space-size=256')))
  assert.equal(start[start.indexOf('--name') + 1], 'nidu-lospinos')
})

test('nidu: los archivos subidos del colegio solo los lee su proceso', { skip: process.platform === 'win32' }, async () => {
  const { makeSchoolDir, schoolDir } = await import('./lib/nidu.js')
  const { statSync } = await import('node:fs')
  const c = cfg()
  await makeSchoolDir(c, 'lospinos')
  assert.equal(statSync(join(schoolDir(c, 'lospinos'), 'files')).mode & 0o777, 0o700)
})

test('nidu: los datos de demostración solo van a un colegio con código demo…', async () => {
  const { niduDemoSteps, isDemoSchool } = await import('./jobs/nidu.js')
  assert.ok(isDemoSchool('demo') && isDemoSchool('demo-lospinos'))
  assert.ok(!isDemoSchool('lospinos'))
  const real = { file: { code: 'lospinos', host: 'lospinos.dengogt.com' }, dir: '/n/schools/lospinos', env: {} } as never
  await assert.rejects(niduDemoSteps(real)[0]!.run({ sh: async () => ({ code: 0, out: '' }), secret: () => {}, result: {}, log: () => {} } as never), /demostración/)
})


test('nidu: restablecer el acceso llama a cli reset-access y la contraseña temporal no va al registro', async () => {
  const { niduResetAccessSteps } = await import('./jobs/nidu.js')
  const school = { file: { code: 'lospinos', host: 'lospinos.dengogt.com' }, dir: '/n/schools/lospinos', env: {} } as never
  const calls: string[][] = []
  const secrets: string[] = []
  const result: Record<string, unknown> = {}
  const json = JSON.stringify({ ok: true, userId: 'u1', email: 'ana@lospinos.edu.gt', temporaryPassword: 'Tmp-9f2k7Qx4wZ1a' })
  await niduResetAccessSteps(school, 'ana@lospinos.edu.gt')[0]!.run({
    sh: async (_cmd: string, args: string[]) => { calls.push(args); return { code: 0, out: `Acceso restablecido\n${json}\n` } },
    secret: (v: string) => secrets.push(v), result, log: () => {},
  } as never)
  const args = calls[0]!
  assert.deepEqual(args.slice(-3), ['reset-access', 'ana@lospinos.edu.gt', '--json'])
  assert.deepEqual(secrets, ['Tmp-9f2k7Qx4wZ1a'])
  assert.equal(result.staffPassword, 'Tmp-9f2k7Qx4wZ1a')
  assert.equal(result.staffEmail, 'ana@lospinos.edu.gt')
  assert.equal(result.url, 'https://lospinos.dengogt.com')
})

test('nidu: si el correo no es del personal, el error de Nidu llega al panel', async () => {
  const { niduResetAccessSteps } = await import('./jobs/nidu.js')
  const school = { file: { code: 'lospinos', host: 'lospinos.dengogt.com' }, dir: '/n/schools/lospinos', env: {} } as never
  const out = JSON.stringify({ ok: false, error: 'papa@gmail.com no es personal del colegio' })
  await assert.rejects(niduResetAccessSteps(school, 'papa@gmail.com')[0]!.run({
    sh: async () => ({ code: 1, out }), secret: () => {}, result: {}, log: () => {},
  } as never), /no es personal/)
})
