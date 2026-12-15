import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync, existsSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import bcrypt from 'bcryptjs'
import { loadConfig } from './config.js'
import { niduPaths } from './lib/nidu.js'
import {
  dailyBackupDue, guatemala, localPrunable, niduDailyBackupSteps, offsiteMissing, readBackupState, maybeRunDailyBackup,
} from './jobs/nidu-backups.js'

process.env.NODE_ENV = 'test'
const RECIPIENT = 'age1ql3z7hjy54pw3hyww5ayyfg7zqgvc7w3j2elw8zmrj2kg5sfn9aqmcac8p'
const cfg = (extra: Record<string, string> = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'dadm-resp-'))
  return loadConfig({
    ADMIN_MODE: 'simulate', ADMIN_PASSWORD_HASH: bcrypt.hashSync('clave-correcta-123', 4), SESSION_SECRET: 'x'.repeat(40),
    DENGO_ROOT: root, NIDU_ROOT: join(root, 'nidu'), ...extra,
  })
}
const school = (code: string) => ({
  file: { code, name: `Colegio ${code}`, host: `${code}.dengogt.com`, port: 5101, archived: false },
  env: { DATABASE_URL: `postgresql://nidu_${code}_app:x@localhost/nidu_${code}` }, dir: `/n/schools/${code}`,
}) as never

/** Runs the steps like the engine does (warn marks the step, a throw ends the job). */
async function run(steps: ReturnType<typeof niduDailyBackupSteps>, sh: (cmd: string, args: string[]) => { code: number; out: string }) {
  const calls: string[][] = []
  const warnings: string[] = []
  const ctx = {
    data: {}, result: {} as Record<string, unknown>, log: () => {}, secret: () => {},
    warn: (n: string) => warnings.push(n),
    sh: async (cmd: string, args: string[]) => { calls.push([cmd, ...args]); return sh(cmd, args) },
  }
  let error: string | null = null
  for (const s of steps) {
    try { await s.run(ctx as never) } catch (e) { error = (e as Error).message; break }
  }
  return { calls, warnings, error, result: ctx.result }
}

test('respaldos: Guatemala es UTC-6 todo el año', () => {
  assert.deepEqual(guatemala(new Date('2026-12-15T07:30:00Z')), { date: '2026-12-15', month: '2026-12', hour: 1 })
  assert.deepEqual(guatemala(new Date('2027-01-01T05:59:00Z')), { date: '2026-12-31', month: '2026-12', hour: 23 })
})

test('respaldos: tocan una vez al día desde la hora configurada, y se ponen al día si el panel estuvo apagado', () => {
  const at = (iso: string) => new Date(iso)
  assert.equal(dailyBackupDue(at('2026-12-15T07:59:00Z'), 2, '2026-12-14'), false) // 1:59 en Guatemala
  assert.equal(dailyBackupDue(at('2026-12-15T08:00:00Z'), 2, '2026-12-14'), true)
  assert.equal(dailyBackupDue(at('2026-12-15T08:05:00Z'), 2, '2026-12-15'), false) // ya corrió hoy
  assert.equal(dailyBackupDue(at('2026-12-15T17:00:00Z'), 2, '2026-12-13'), true)
  assert.equal(dailyBackupDue(at('2026-12-15T17:00:00Z'), null, null), false) // NIDU_BACKUP_HOUR=off
})

test('respaldos: la hora inválida vuelve a las 2 y «off» los apaga', () => {
  assert.equal(cfg().nidu.backup.hour, 2)
  assert.equal(cfg({ NIDU_BACKUP_HOUR: '3' }).nidu.backup.hour, 3)
  assert.equal(cfg({ NIDU_BACKUP_HOUR: '25' }).nidu.backup.hour, 2)
  assert.equal(cfg({ NIDU_BACKUP_HOUR: 'off' }).nidu.backup.hour, null)
})

test('respaldos: sin llave de age válida y sin destino, el panel dice qué falta', () => {
  assert.deepEqual(offsiteMissing(cfg()), ['NIDU_BACKUP_AGE_RECIPIENT', 'NIDU_BACKUP_REMOTE'])
  assert.match(offsiteMissing(cfg({ NIDU_BACKUP_AGE_RECIPIENT: 'AGE-SECRET-KEY-1XYZ', NIDU_BACKUP_REMOTE: 'r2:x' }))[0]!, /no es una llave pública/)
  assert.deepEqual(offsiteMissing(cfg({ NIDU_BACKUP_AGE_RECIPIENT: RECIPIENT, NIDU_BACKUP_REMOTE: 'r2:nidu-respaldos/' })), [])
})

test('respaldos: en el servidor quedan 7 días de diarios y 30 de los demás; los de archivar no se borran', () => {
  const now = Date.parse('2026-12-15T12:00:00Z')
  const ago = (d: number) => now - d * 86_400_000
  const files = [
    { name: 'demo-20261207-0200-diario.sql.gz', mtimeMs: ago(8) },
    { name: 'demo-20261207-0200-diario-archivos.tar.gz', mtimeMs: ago(8) },
    { name: 'demo-20261210-0200-diario.sql.gz', mtimeMs: ago(5) },
    { name: 'demo-20261101-1000-deploy.sql.gz', mtimeMs: ago(44) },
    { name: 'demo-20261201-1000-manual.sql.gz', mtimeMs: ago(14) },
    { name: 'demo-20250101-1000-archivo.sql.gz', mtimeMs: ago(400) },
    { name: 'demo-lospinos-20261201-0200-diario.sql.gz', mtimeMs: ago(14) }, // otro colegio, no respaldado hoy
    { name: 'notas.txt', mtimeMs: ago(400) },
  ]
  assert.deepEqual(localPrunable(files, ['demo'], now), [
    'demo-20261207-0200-diario.sql.gz', 'demo-20261207-0200-diario-archivos.tar.gz', 'demo-20261101-1000-deploy.sql.gz',
  ])
  assert.deepEqual(localPrunable(files, ['demo-lospinos'], now), ['demo-lospinos-20261201-0200-diario.sql.gz'])
})

test('respaldos: cada archivo se cifra con age antes de que rclone lo suba, y el primero del mes va también a mensual', async () => {
  const c = cfg({ NIDU_BACKUP_AGE_RECIPIENT: RECIPIENT, NIDU_BACKUP_REMOTE: 'r2:nidu-respaldos' })
  const now = new Date('2026-12-15T08:00:00Z')
  const first = await run(niduDailyBackupSteps(c, [school('demo')], now), () => ({ code: 0, out: '' }))
  assert.equal(first.error, null)
  const ofKind = (calls: string[][], cmd: string) => calls.filter((x) => x[0] === cmd)
  const ages = ofKind(first.calls, 'age')
  const uploads = ofKind(first.calls, 'rclone').filter((x) => x[1] === 'copyto')
  assert.equal(ages.length, 2)
  for (const a of ages) assert.deepEqual(a.slice(1, 3), ['-r', RECIPIENT])
  // only .age files leave, and each one after its own age call
  for (const u of uploads) {
    assert.ok(u[2]!.endsWith('.age'))
    const enc = first.calls.findIndex((x) => x[0] === 'age' && x[4] === u[2])
    assert.ok(enc >= 0 && enc < first.calls.indexOf(u))
  }
  assert.deepEqual(uploads.map((u) => u[3]!.split('/').slice(1, 3).join('/')).sort(), ['diario/demo', 'diario/demo', 'mensual/demo', 'mensual/demo'])
  assert.deepEqual(ofKind(first.calls, 'rclone').filter((x) => x[1] === 'delete').map((x) => x.slice(2)), [
    ['r2:nidu-respaldos/diario', '--min-age', '31d'], ['r2:nidu-respaldos/mensual', '--min-age', '366d'],
  ])
  assert.equal(readBackupState(c).monthly.demo, '2026-12')

  const second = await run(niduDailyBackupSteps(c, [school('demo')], new Date('2026-12-16T08:00:00Z')), () => ({ code: 0, out: '' }))
  assert.ok(ofKind(second.calls, 'rclone').filter((x) => x[1] === 'copyto').every((u) => u[3]!.includes('/diario/')))
})

test('respaldos: sin llave o sin destino nada sale del servidor, y el trabajo lo advierte', async () => {
  const c = cfg({ NIDU_BACKUP_REMOTE: 'r2:nidu-respaldos' })
  const r = await run(niduDailyBackupSteps(c, [school('demo')]), () => ({ code: 0, out: '' }))
  assert.equal(r.error, null)
  assert.equal(r.calls.filter((x) => x[0] === 'rclone' || x[0] === 'age').length, 0)
  assert.match(r.warnings[0]!, /solo en este servidor.*NIDU_BACKUP_AGE_RECIPIENT/)
})

test('respaldos: si un colegio falla, los demás se respaldan igual y el trabajo termina fallido diciendo cuál', async () => {
  const c = cfg({ NIDU_BACKUP_AGE_RECIPIENT: RECIPIENT, NIDU_BACKUP_REMOTE: 'r2:nidu-respaldos' })
  const r = await run(niduDailyBackupSteps(c, [school('uno'), school('dos')]), (cmd, args) => {
    if (cmd === 'bash' && args[1]!.includes('pg_dump')) return { code: 0, out: '' }
    if (cmd === 'age' && args[4]!.includes('uno-')) return { code: 1, out: '' }
    return { code: 0, out: '' }
  })
  assert.equal(r.error, 'No se respaldaron: uno')
  assert.ok(r.calls.some((x) => x[0] === 'rclone' && x[1] === 'copyto' && x[3]!.includes('/diario/dos/')))
  assert.ok(!r.calls.some((x) => x[0] === 'rclone' && x[1] === 'copyto' && x[3]!.includes('/uno/')))
})

test('respaldos: el pg_dump deja los archivos legibles solo por el usuario del panel', async () => {
  const c = cfg()
  const r = await run(niduDailyBackupSteps(c, [school('demo')]), () => ({ code: 0, out: '' }))
  const script = r.calls.find((x) => x[0] === 'bash')![2]!
  assert.ok(script.indexOf('umask 077') < script.indexOf('pg_dump'))
})

test('respaldos: borra del servidor solo lo vencido', async () => {
  const c = cfg()
  const dir = niduPaths(c).backups
  mkdirSync(dir, { recursive: true })
  const old = join(dir, 'demo-20261201-0200-diario.sql.gz')
  const fresh = join(dir, 'demo-20261214-0200-diario.sql.gz')
  writeFileSync(old, 'x'); writeFileSync(fresh, 'x')
  const tenDaysAgo = new Date(Date.now() - 10 * 86_400_000)
  utimesSync(old, tenDaysAgo, tenDaysAgo)
  await run(niduDailyBackupSteps(c, [school('demo')]), () => ({ code: 0, out: '' }))
  assert.equal(existsSync(old), false)
  assert.equal(existsSync(fresh), true)
})

test('respaldos: el turno del día arranca una sola vez y espera si hay un despliegue', async () => {
  const c = cfg()
  const schoolsDir = niduPaths(c).schools
  mkdirSync(join(schoolsDir, 'demo'), { recursive: true })
  writeFileSync(join(schoolsDir, 'demo', 'colegio.json'), JSON.stringify({ code: 'demo', name: 'Demo', host: 'demo.dengogt.com', port: 5101, archived: false }))
  const started: string[] = []
  let busy: string | null = 'deploy-job'
  const jobs = {
    busy: () => busy,
    start: (o: { kind: string }) => { started.push(o.kind); return { id: `job-${started.length}` } },
    get: () => null,
  } as never
  const now = new Date('2026-12-15T09:00:00Z')
  assert.equal(await maybeRunDailyBackup(c, jobs, now), null)
  busy = null
  assert.equal(await maybeRunDailyBackup(c, jobs, now), 'job-1')
  assert.equal(await maybeRunDailyBackup(c, jobs, now), null)
  assert.deepEqual(started, ['nidu-backup-all'])
  assert.equal(readBackupState(c).lastDate, '2026-12-15')
})
