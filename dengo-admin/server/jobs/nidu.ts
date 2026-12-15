/**
 * Jobs for Nidu schools (docs/designs/alta-de-colegios.md in the Nidu repository): the alta,
 * the deploy with releases (Nidu's T16) and the operations on one school. They reuse the
 * panel's engine (undo in reverse order, live log, masked secrets), shell, Postgres admin
 * role, port allocator and Caddy, but never touch the DENGO clients.
 */
import { existsSync, mkdirSync } from 'node:fs'
import { lstat, readdir, rm, rmdir, stat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { Config } from '../config.js'
import type { Step, StepCtx } from './engine.js'
import { applyCaddy } from '../lib/caddy.js'
import { checkDns } from '../lib/system.js'
import { health } from '../lib/pm2.js'
import { nextFreePort, isListening } from '../lib/ports.js'
import { takenPorts } from '../lib/registry.js'
import { hex } from '../lib/client-env.js'
import {
  HOST, NIDU_FIRST_PORT, SCHOOL_CODE, caddyName, createNiduDb, currentRelease, dbNames, dropNiduDb, linkTarget,
  listSchools, makeSchoolDir, niduDatabaseUrl, niduDbExists, niduPaths, pm2Name, pointLink,
  releaseDir, renderSchoolCaddy, renderSchoolEnv, schoolApp, schoolDir, schoolHost, writeSchoolFile,
  type SchoolRecord,
} from '../lib/nidu.js'

const HEX = /^#[0-9a-fA-F]{6}$/

export const niduProvisionSchema = z.object({
  code: z.string().trim().toLowerCase().regex(SCHOOL_CODE, 'Minúsculas, números y guiones; de 2 a 30 caracteres (ej. lospinos)'),
  name: z.string().trim().min(2).max(120),
  /** Empty: <código>.<dominio del panel>. Otherwise the school's own domain, e.g. plataforma.colegiolospinos.edu.gt. */
  customHost: z.string().trim().toLowerCase().max(190).optional().default(''),
  primaryColor: z.string().regex(HEX, 'Formato #RRGGBB'),
  secondaryColor: z.string().regex(HEX, 'Formato #RRGGBB'),
  director: z.object({ name: z.string().trim().min(2).max(120), email: z.string().trim().toLowerCase().email() }),
  applyCaddy: z.boolean().default(true),
}).superRefine((v, ctx) => {
  if (v.customHost && !HOST.test(v.customHost.replace(/^https?:\/\//, '').replace(/\/.*$/, ''))) {
    ctx.addIssue({ code: 'custom', path: ['customHost'], message: 'Dominio inválido (ej. plataforma.colegio.edu.gt)' })
  }
})
export type NiduProvisionInput = z.infer<typeof niduProvisionSchema>

/** Host, port and database the school would get, without changing anything. */
export async function planSchool(c: Config, input: NiduProvisionInput) {
  const taken = await takenPorts(c)
  const listening = c.mode === 'simulate' ? async () => false : isListening
  return {
    code: input.code,
    host: schoolHost(c, input.code, input.customHost),
    port: await nextFreePort(NIDU_FIRST_PORT, taken, listening),
    ...dbNames(input.code),
    release: await currentRelease(c),
  }
}

// ── Running Nidu's own programs ────────────────────────────────────────────────────────────

const apiDir = (app: string) => join(app, 'apps', 'api')

/** `prisma migrate deploy` of a release against a database, as the owner. Never `db push`. */
async function migrate(ctx: StepCtx, app: string, ownerUrl: string) {
  const prisma = join(apiDir(app), 'node_modules', 'prisma', 'build', 'index.js')
  const r = await ctx.sh('node', [prisma, 'migrate', 'deploy'], { cwd: apiDir(app), env: { DATABASE_URL: ownerUrl } })
  if (r.code !== 0) throw new Error('prisma migrate deploy falló')
}

/**
 * Nidu's operator CLI with the school's .env. With `owner`, DATABASE_URL is the owner's (the
 * environment wins over --env-file). Returns the JSON line it prints.
 */
async function niduCli(ctx: StepCtx, school: { dir: string; app: string; ownerUrl?: string }, args: string[]): Promise<Record<string, any>> {
  const cli = join(apiDir(school.app), 'dist', 'cli', 'index.js')
  const r = await ctx.sh('node', [`--env-file=${join(school.dir, '.env')}`, cli, ...args, '--json'], {
    cwd: school.dir,
    env: school.ownerUrl ? { DATABASE_URL: school.ownerUrl } : {},
    // The JSON line may carry a temporary password: keep it out of the log.
    filter: (line) => (line.trim().startsWith('{') ? null : line),
  })
  const last = r.out.split(/\r?\n/).filter((l) => l.trim().startsWith('{')).pop()
  const result = last ? (JSON.parse(last) as Record<string, any>) : null
  if (r.code !== 0 || !result?.ok) throw new Error(result?.error ?? `«cli ${args[0]}» terminó con código ${r.code}`)
  return result
}

/** Memory per school (Nidu's ADR 0002, T18): about 150 MB in use; pm2 restarts it past 300 MB. */
export const SCHOOL_MEMORY_MB = 300
const pm2Start = (school: { code: string; dir: string; app: string }) => [
  'start', join(apiDir(school.app), 'dist', 'server.js'),
  '--name', pm2Name(school.code), '--cwd', school.dir,
  `--node-args=--env-file=${join(school.dir, '.env')} --max-old-space-size=256`,
  '--max-memory-restart', `${SCHOOL_MEMORY_MB}M`,
]

/** Connections each school may hold (DB_POOL_MAX in its .env). */
export const SCHOOL_POOL = 5

/**
 * Room for one more school (T18): Postgres connections in use plus the new pool must stay
 * under 85% of max_connections, and the machine needs the school's memory free. Measured,
 * not estimated, so DENGO's own processes count as they really are.
 */
export async function capacityFor(c: Config): Promise<{ ok: boolean; reason: string | null; connections: { used: number; max: number }; freeMb: number }> {
  const { adminDb } = await import('../lib/pgadmin.js')
  const { freemem } = await import('node:os')
  const { used, max } = await adminDb(c, async (db) => {
    const r = await db.query<{ used: string; max: string }>("SELECT (SELECT count(*) FROM pg_stat_activity)::text AS used, current_setting('max_connections') AS max")
    return { used: Number(r.rows[0]!.used), max: Number(r.rows[0]!.max) }
  })
  const freeMb = Math.round(freemem() / 1024 / 1024)
  // Every school may open its whole pool at once; count them all, not just this one.
  const schools = (await listSchools(c)).filter((s) => !s.file.archived).length
  const reserved = (schools + 1) * SCHOOL_POOL
  if (used + SCHOOL_POOL > max * 0.85 || reserved > max * 0.6) {
    return { ok: false, reason: `PostgreSQL está cerca de su límite: ${used} de ${max} conexiones en uso y ${schools} colegios con ${SCHOOL_POOL} cada uno. Sube max_connections o usa otro servidor (ADR 0002 de Nidu).`, connections: { used, max }, freeMb }
  }
  if (c.mode !== 'simulate' && freeMb < SCHOOL_MEMORY_MB) {
    return { ok: false, reason: `Quedan ${freeMb} MB de RAM libres y un colegio puede usar hasta ${SCHOOL_MEMORY_MB} MB.`, connections: { used, max }, freeMb }
  }
  return { ok: true, reason: null, connections: { used, max }, freeMb }
}

async function waitHealthy(c: Config, ctx: StepCtx, port: number, seconds = 30) {
  for (let i = 0; i < seconds; i++) {
    const h = await health(c, port, true)
    if (h.ok) { ctx.log(`  En línea (${h.ms} ms)`); return }
    await new Promise((res) => setTimeout(res, 1000))
  }
  throw new Error(`El colegio no respondió en ${seconds} s (revisa pm2 logs)`)
}

async function caddyFor(c: Config, ctx: StepCtx, school: { code: string; host: string; port: number; dir: string }): Promise<'applied' | 'pending'> {
  const dns = await checkDns(school.host, c.serverIp)
  ctx.log(`  DNS ${dns.host} → ${dns.addresses.join(', ') || 'sin registro'} ${dns.ok ? '✓' : '✗'}`)
  if (c.mode !== 'simulate' && !dns.ok) return 'pending'
  const webDist = join(school.dir, 'app', 'apps', 'web', 'dist')
  await applyCaddy(c, ctx.sh, caddyName(school.code), renderSchoolCaddy(school.code, school.host, school.port, webDist))
  return 'applied'
}

// ── Alta ───────────────────────────────────────────────────────────────────────────────────

export function niduProvisionSteps(c: Config, input: NiduProvisionInput): Step[] {
  type Data = {
    host: string; port: number; dir: string; app: string; release: string
    ownerUrl: string; appUrl: string; ownerPassword: string; appPassword: string; caddyPending: boolean
  }
  const d = (ctx: StepCtx) => ctx.data as Data
  /** As the owner (grants); asApp runs with the school's own .env (the application role). */
  const asOwner = (ctx: StepCtx) => ({ dir: d(ctx).dir, app: d(ctx).app, ownerUrl: d(ctx).ownerUrl })
  const asApp = (ctx: StepCtx) => ({ dir: d(ctx).dir, app: d(ctx).app })

  return [
    {
      id: 'validate', title: 'Revisar código, dominio, base y puerto',
      run: async (ctx) => {
        const p = await planSchool(c, input)
        if (!p.release) throw new Error('Nidu todavía no está desplegado en el servidor: usa «Desplegar Nidu» primero')
        const dir = schoolDir(c, input.code)
        if (existsSync(dir)) throw new Error(`Ya existe la carpeta del colegio ${input.code}`)
        if (await niduDbExists(c, input.code)) throw new Error(`Ya existe la base ${p.db} o uno de sus roles`)
        const room = await capacityFor(c)
        ctx.log(`  Capacidad: ${room.connections.used}/${room.connections.max} conexiones en uso · ${room.freeMb} MB libres`)
        if (!room.ok) throw new Error(room.reason!)
        const ownerPassword = hex(24)
        const appPassword = hex(24)
        ctx.secret(ownerPassword); ctx.secret(appPassword)
        Object.assign(ctx.data, {
          host: p.host, port: p.port, dir, app: join(dir, 'app'), release: p.release, ownerPassword, appPassword, caddyPending: false,
          ownerUrl: niduDatabaseUrl(c, p.db, p.owner, ownerPassword), appUrl: niduDatabaseUrl(c, p.db, p.app, appPassword),
        } satisfies Data)
        ctx.log(`  ${input.name} · https://${p.host} · puerto ${p.port} · base ${p.db} · versión ${p.release.slice(0, 7)}`)
      },
    },
    {
      id: 'createdb', title: 'Crear la base y sus dos roles (dueño y aplicación)',
      run: async (ctx) => {
        await createNiduDb(c, input.code, d(ctx).ownerPassword, d(ctx).appPassword)
        const n = dbNames(input.code)
        ctx.log(`  CREATE ROLE ${n.owner} · CREATE ROLE ${n.app} · CREATE DATABASE ${n.db} OWNER ${n.owner}`)
      },
      undo: async (ctx) => { await dropNiduDb(c, input.code); ctx.log(`  DROP DATABASE ${dbNames(input.code).db} y sus roles`) },
    },
    {
      id: 'env', title: 'Carpeta, .env y versión del colegio',
      run: async (ctx) => {
        const x = d(ctx)
        await makeSchoolDir(c, input.code)
        const text = renderSchoolEnv(c, {
          code: input.code, name: input.name, host: x.host, port: x.port, appUrl: x.appUrl, ownerUrl: x.ownerUrl, filesDir: join(x.dir, 'files'),
        })
        for (const line of text.split('\n')) {
          const m = /^(TOKEN_SECRET|TOTP_ENCRYPTION_KEY|SMTP_URL)=(.*)$/.exec(line)
          if (m) ctx.secret(m[2]!.replace(/^'|'$/g, ''))
        }
        await writeFile(join(x.dir, '.env'), text, { mode: 0o600 })
        await pointLink(x.app, releaseDir(c, x.release))
        ctx.log(`  ${join(x.dir, '.env')} · app → releases/${x.release.slice(0, 7)}`)
        if (!c.nidu.smtpUrl) ctx.warn('Sin SMTP en el panel: los correos del colegio solo quedan en su log')
      },
      undo: async (ctx) => { await rm(d(ctx).dir, { recursive: true, force: true }); ctx.log(`  borrada ${d(ctx).dir}`) },
    },
    { id: 'migrate', title: 'Crear las tablas (prisma migrate deploy)', run: async (ctx) => migrate(ctx, d(ctx).app, d(ctx).ownerUrl) },
    {
      id: 'grants', title: 'Permisos del rol de la aplicación (bitácora de solo inserción)',
      run: async (ctx) => { await niduCli(ctx, asOwner(ctx), ['grant-app-role', dbNames(input.code).app]) },
    },
    {
      id: 'init', title: 'Nombre y colores del colegio',
      run: async (ctx) => { await niduCli(ctx, asApp(ctx), ['init-school', input.name, input.primaryColor, input.secondaryColor]) },
    },
    {
      id: 'director', title: 'Cuenta de dirección',
      run: async (ctx) => {
        const out = await niduCli(ctx, asApp(ctx), ['create-staff', input.director.email, input.director.name, 'director'])
        ctx.secret(String(out.temporaryPassword ?? ''))
        ctx.result.directorEmail = input.director.email
        ctx.result.directorPassword = out.temporaryPassword
        ctx.log(`  ${input.director.email}: contraseña temporal; en su primer ingreso configura su app autenticadora`)
      },
    },
    {
      id: 'pm2', title: 'Arrancar el proceso del colegio (pm2)',
      run: async (ctx) => {
        const r = await ctx.sh('pm2', pm2Start({ code: input.code, dir: d(ctx).dir, app: d(ctx).app }))
        if (r.code !== 0) throw new Error('pm2 no pudo arrancar el proceso')
        await ctx.sh('pm2', ['save'])
      },
      undo: async (ctx) => { await ctx.sh('pm2', ['delete', pm2Name(input.code)]); await ctx.sh('pm2', ['save']) },
    },
    { id: 'health', title: 'Esperar a que responda /api/health', run: async (ctx) => waitHealthy(c, ctx, d(ctx).port) },
    {
      id: 'caddy', title: 'Dominio en Caddy (HTTPS)',
      run: async (ctx) => {
        const x = d(ctx)
        if (!input.applyCaddy) { x.caddyPending = true; ctx.warn('Se dejó para después'); return }
        if ((await caddyFor(c, ctx, { code: input.code, host: x.host, port: x.port, dir: x.dir })) === 'pending') {
          x.caddyPending = true
          ctx.warn(`El DNS de ${x.host} aún no apunta a ${c.serverIp || 'este servidor'}: aplica Caddy desde la ficha cuando apunte`)
        }
      },
      undo: async (ctx) => { if (!d(ctx).caddyPending) await applyCaddy(c, ctx.sh, caddyName(input.code), null).catch(() => {}) },
    },
    {
      id: 'save', title: 'Guardar la ficha del colegio',
      run: async (ctx) => {
        const x = d(ctx)
        await writeSchoolFile(c, {
          code: input.code, name: input.name, host: x.host, port: x.port, createdAt: new Date().toISOString(), archived: false,
          release: x.release, caddyPending: x.caddyPending, directorEmail: input.director.email,
        })
        ctx.result.school = input.code
        ctx.result.url = `https://${x.host}`
        ctx.log(`  ✓ ${input.name} quedó listo en https://${x.host}`)
      },
    },
  ]
}

// ── Despliegue con releases (T16) ──────────────────────────────────────────────────────────

const stamp = () => new Date(Date.now() - 6 * 3600_000).toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-')

/** pg_dump of the school's database (as its owner) and a tar of its uploaded files. */
export async function backupSchool(c: Config, ctx: StepCtx, r: SchoolRecord, reason: string): Promise<string> {
  const dir = niduPaths(c).backups
  mkdirSync(dir, { recursive: true })
  const base = join(dir, `${r.file.code}-${stamp()}-${reason}`)
  const url = r.env.OWNER_DATABASE_URL || r.env.DATABASE_URL
  if (!url) throw new Error(`${r.file.code} no tiene DATABASE_URL`)
  const script = [
    'set -o pipefail',
    'umask 077',
    'pg_dump "$PGURL" --no-owner --no-privileges | gzip > "$OUT.sql.gz"',
    'tar -czf "$OUT-archivos.tar.gz" -C "$DIR" files',
  ].join('\n')
  const res = await ctx.sh('bash', ['-c', script], { env: { PGURL: url, OUT: base, DIR: r.dir } })
  if (res.code !== 0) throw new Error(`El respaldo de ${r.file.code} falló`)
  if (c.mode !== 'simulate') {
    const size = (await stat(`${base}.sql.gz`)).size
    if (size < 20) throw new Error(`El respaldo de ${r.file.code} salió vacío`)
    ctx.log(`  ${r.file.code} → ${base}.sql.gz (${(size / 1024).toFixed(0)} KB) y sus archivos`)
  }
  return base
}

/**
 * Fetch, build once, then move each school by itself: back it up, migrate it as its owner,
 * grant the app role, point it at the new release and reload it. A school whose migration
 * fails stays on its release and the others go on; it is reported at the end.
 */
export function niduDeploySteps(c: Config, opts: { ref?: string } = {}): Step[] {
  const paths = niduPaths(c)
  const ref = opts.ref ?? 'origin/main'
  type Data = { sha: string; release: string; moved: string[]; failed: string[] }
  const d = (ctx: StepCtx) => ctx.data as Data
  const pnpm = async (ctx: StepCtx, args: string[]) => {
    // A simulation does not install or compile: the release is a link to a working copy.
    if (c.mode === 'simulate') return 'skipped' as const
    const r = await ctx.sh('pnpm', args, { cwd: d(ctx).release })
    if (r.code !== 0) throw new Error(`pnpm ${args[0]} falló`)
    return undefined
  }
  const filters = ['--filter', '@nidu/api...', '--filter', '@nidu/web...']

  return [
    {
      id: 'fetch', title: 'Traer la versión nueva (git)',
      run: async (ctx) => {
        mkdirSync(paths.releases, { recursive: true })
        if (c.mode === 'simulate') {
          // A simulation deploys whatever `current` points to (made by hand in the sandbox).
          const current = await currentRelease(c)
          if (!current) throw new Error('Simulación: crea releases/<sha> y current a mano antes de desplegar')
          Object.assign(ctx.data, { sha: current, release: releaseDir(c, current), moved: [], failed: [] } satisfies Data)
          ctx.log(`  Simulación: release ${current}`)
          return
        }
        if (!existsSync(join(paths.repo, '.git'))) {
          if (!c.nidu.repoUrl) throw new Error('Falta NIDU_REPO en el .env del panel')
          const r = await ctx.sh('git', ['clone', '--quiet', c.nidu.repoUrl, paths.repo])
          if (r.code !== 0) throw new Error('git clone falló (¿llave de despliegue en GitHub?)')
        } else {
          const r = await ctx.sh('git', ['-C', paths.repo, 'fetch', '--quiet', 'origin'])
          if (r.code !== 0) throw new Error('git fetch falló')
        }
        const rev = await ctx.sh('git', ['-C', paths.repo, 'rev-parse', ref])
        const sha = rev.out.trim().split(/\s+/).pop() ?? ''
        if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`No se pudo leer el commit de ${ref}`)
        Object.assign(ctx.data, { sha, release: releaseDir(c, sha), moved: [], failed: [] } satisfies Data)
        ctx.log(`  ${ref} = ${sha.slice(0, 7)}`)
      },
    },
    {
      id: 'extract', title: 'Preparar la carpeta del release',
      run: async (ctx) => {
        if (existsSync(join(d(ctx).release, 'package.json'))) return 'skipped'
        mkdirSync(d(ctx).release, { recursive: true })
        const r = await ctx.sh('bash', ['-c', 'git -C "$REPO" archive --format=tar "$SHA" | tar -x -C "$DEST"'], { env: { REPO: paths.repo, SHA: d(ctx).sha, DEST: d(ctx).release } })
        if (r.code !== 0) throw new Error('No se pudo extraer el commit')
      },
      undo: async (ctx) => {
        // Only a release no school runs yet.
        const used = (await listSchools(c)).some((s) => s.file.release === d(ctx).sha)
        if (!used && d(ctx).sha !== (await currentRelease(c))) await rm(d(ctx).release, { recursive: true, force: true })
      },
    },
    { id: 'install', title: 'Dependencias (pnpm install)', run: (ctx) => pnpm(ctx, ['install', '--frozen-lockfile', ...filters]) },
    { id: 'build', title: 'Compilar API y web', run: (ctx) => pnpm(ctx, [...filters, 'build']) },
    {
      id: 'schools', title: 'Respaldar, migrar y mover cada colegio',
      run: async (ctx) => {
        const x = d(ctx)
        const schools = (await listSchools(c)).filter((s) => !s.file.archived)
        if (!schools.length) ctx.log('  Todavía no hay colegios.')
        for (const s of schools) {
          if (s.file.release === x.sha) { ctx.log(`  ${s.file.code}: ya está en esta versión`); continue }
          const before = await linkTarget(schoolApp(c, s.file.code))
          try {
            ctx.log(`  ── ${s.file.name} (${s.file.code})`)
            await backupSchool(c, ctx, s, 'deploy')
            const ownerUrl = s.env.OWNER_DATABASE_URL
            if (!ownerUrl) throw new Error('falta OWNER_DATABASE_URL en su .env')
            await migrate(ctx, x.release, ownerUrl)
            await niduCli(ctx, { dir: s.dir, app: x.release, ownerUrl }, ['grant-app-role', dbNames(s.file.code).app])
            await pointLink(schoolApp(c, s.file.code), x.release)
            const r = await ctx.sh('pm2', ['reload', pm2Name(s.file.code)])
            if (r.code !== 0) throw new Error('pm2 reload falló')
            await waitHealthy(c, ctx, s.file.port)
            await writeSchoolFile(c, { ...s.file, release: x.sha })
            x.moved.push(s.file.code)
          } catch (e) {
            x.failed.push(s.file.code)
            ctx.log(`  ✖ ${s.file.code}: ${(e as Error).message}. Se queda en su versión anterior.`)
            if (before) {
              await pointLink(schoolApp(c, s.file.code), before).catch(() => {})
              await ctx.sh('pm2', ['reload', pm2Name(s.file.code)])
            }
          }
        }
        if (x.failed.length) ctx.warn(`No se movieron: ${x.failed.join(', ')} (revisa el log; sus respaldos quedaron en backups/)`)
      },
    },
    {
      id: 'current', title: 'Marcar la versión para los colegios nuevos',
      run: async (ctx) => {
        await pointLink(paths.current, d(ctx).release)
        ctx.result.release = d(ctx).sha.slice(0, 7)
        ctx.result.moved = d(ctx).moved.length
        ctx.result.failed = d(ctx).failed
      },
    },
    {
      id: 'prune', title: 'Borrar releases viejos (se conservan 3 y los que usa algún colegio)',
      run: async (ctx) => {
        const used = new Set((await listSchools(c)).map((s) => s.file.release).filter(Boolean) as string[])
        used.add(d(ctx).sha)
        const all = await Promise.all((await readdir(paths.releases)).map(async (name) => ({ name, at: (await stat(join(paths.releases, name))).mtimeMs })))
        const keep = new Set(all.sort((a, b) => b.at - a.at).slice(0, 3).map((r) => r.name))
        for (const r of all) {
          if (keep.has(r.name) || used.has(r.name)) continue
          const path = join(paths.releases, r.name)
          // A link (only in a simulation) is removed as a link, never by walking into it.
          if ((await lstat(path)).isSymbolicLink()) await pointLinkRemove(path)
          else await rm(path, { recursive: true, force: true })
          ctx.log(`  borrado releases/${r.name.slice(0, 7)}`)
        }
      },
    },
  ]
}

// ── Operaciones sobre un colegio ───────────────────────────────────────────────────────────

export function niduRestartSteps(c: Config, r: SchoolRecord): Step[] {
  return [
    { id: 'restart', title: 'Reiniciar el proceso', run: async (ctx) => {
      const x = await ctx.sh('pm2', ['restart', pm2Name(r.file.code)])
      if (x.code !== 0) throw new Error('pm2 no pudo reiniciarlo')
    } },
    { id: 'health', title: 'Esperar a que responda', run: (ctx) => waitHealthy(c, ctx, r.file.port) },
  ]
}

export function niduBackupSteps(c: Config, r: SchoolRecord): Step[] {
  return [{ id: 'backup', title: 'Respaldar base y archivos', run: async (ctx) => { await backupSchool(c, ctx, r, 'manual') } }]
}

export function niduCaddySteps(c: Config, r: SchoolRecord): Step[] {
  return [{ id: 'caddy', title: `Aplicar ${r.file.host} en Caddy`, run: async (ctx) => {
    if ((await caddyFor(c, ctx, { code: r.file.code, host: r.file.host, port: r.file.port, dir: r.dir })) === 'pending') {
      throw new Error(`El DNS de ${r.file.host} aún no apunta a ${c.serverIp || 'este servidor'}`)
    }
    await writeSchoolFile(c, { ...r.file, caddyPending: false })
  } }]
}

/** Stops the school and takes its domain down. Nothing is deleted: database, folder and backups stay. */
export function niduArchiveSteps(c: Config, r: SchoolRecord): Step[] {
  return [
    { id: 'backup', title: 'Respaldar antes de archivar', run: async (ctx) => { await backupSchool(c, ctx, r, 'archivo') } },
    { id: 'caddy', title: 'Quitar el dominio', run: async (ctx) => { await applyCaddy(c, ctx.sh, caddyName(r.file.code), null) } },
    { id: 'pm2', title: 'Detener el proceso', run: async (ctx) => { await ctx.sh('pm2', ['delete', pm2Name(r.file.code)]); await ctx.sh('pm2', ['save']) } },
    { id: 'save', title: 'Marcarlo archivado', run: async () => { await writeSchoolFile(c, { ...r.file, archived: true }) } },
  ]
}

export function niduUnarchiveSteps(c: Config, r: SchoolRecord): Step[] {
  return [
    { id: 'pm2', title: 'Arrancar el proceso', run: async (ctx) => {
      const x = await ctx.sh('pm2', pm2Start({ code: r.file.code, dir: r.dir, app: schoolApp(c, r.file.code) }))
      if (x.code !== 0) throw new Error('pm2 no pudo arrancarlo')
      await ctx.sh('pm2', ['save'])
    } },
    { id: 'health', title: 'Esperar a que responda', run: (ctx) => waitHealthy(c, ctx, r.file.port) },
    { id: 'caddy', title: 'Devolver el dominio', run: async (ctx) => {
      const state = await caddyFor(c, ctx, { code: r.file.code, host: r.file.host, port: r.file.port, dir: r.dir })
      if (state === 'pending') ctx.warn('El DNS no apunta aquí: aplica Caddy desde la ficha cuando apunte')
      await writeSchoolFile(c, { ...r.file, archived: false, caddyPending: state === 'pending' })
    } },
  ]
}

/** A staff member lost their phone: their authenticator is reset (Nidu's T20, the only way for a director). */
export function niduResetTotpSteps(r: SchoolRecord, email: string): Step[] {
  return [{ id: 'totp', title: `Restablecer el autenticador de ${email}`, run: async (ctx) => {
    await niduCli(ctx, { dir: r.dir, app: join(r.dir, 'app') }, ['reset-totp', email])
    ctx.log('  Sus sesiones se cerraron; en su próximo ingreso configura la app de nuevo.')
  } }]
}

/**
 * Staff who lost both the password and the phone (or never saw the temporary password): Nidu's
 * `cli reset-access` sets a new one-time temporary password, clears TOTP and closes every session.
 * Families do not go through here: the office gives them a new activation code.
 */
export function niduResetAccessSteps(r: SchoolRecord, email: string): Step[] {
  return [{ id: 'access', title: `Restablecer el acceso de ${email}`, run: async (ctx) => {
    const out = await niduCli(ctx, { dir: r.dir, app: join(r.dir, 'app') }, ['reset-access', email])
    ctx.secret(String(out.temporaryPassword ?? ''))
    ctx.result.staffEmail = out.email ?? email
    ctx.result.staffPassword = out.temporaryPassword
    ctx.result.url = `https://${r.file.host}`
    ctx.log('  Sus sesiones se cerraron; en su próximo ingreso cambia la contraseña y configura su app autenticadora.')
  } }]
}

/** A demo school (code demo…) gets the demo accounts and a live term; the password is shown once. */
export const isDemoSchool = (code: string) => code.startsWith('demo')
export function niduDemoSteps(r: SchoolRecord): Step[] {
  return [{ id: 'demo', title: 'Cargar los datos de demostración', run: async (ctx) => {
    if (!isDemoSchool(r.file.code)) throw new Error('Solo en un colegio de demostración (código que empiece con «demo»)')
    const out = await niduCli(ctx, { dir: r.dir, app: join(r.dir, 'app') }, ['seed-demo'])
    ctx.secret(String(out.password ?? ''))
    ctx.result.demoPassword = out.password
    ctx.result.demoAccounts = out.accounts
    ctx.result.url = `https://${r.file.host}`
    ctx.log('  Listo: notas, listas, permisos, anuncios y un módulo en la unidad actual (docs/demo.md de Nidu).')
  } }]
}

/** Nidu's T11: audit log reads older than 2 years go, as the owner (the app role cannot delete). */
export function niduPurgeSteps(r: SchoolRecord): Step[] {
  return [{ id: 'purge', title: 'Borrar lecturas de más de 2 años de la bitácora', run: async (ctx) => {
    if (!r.env.OWNER_DATABASE_URL) throw new Error('Falta OWNER_DATABASE_URL en su .env')
    const out = await niduCli(ctx, { dir: r.dir, app: join(r.dir, 'app'), ownerUrl: r.env.OWNER_DATABASE_URL }, ['purge-audit-reads'])
    ctx.log(`  ${out.deleted ?? 0} lecturas borradas`)
  } }]
}


async function pointLinkRemove(path: string) {
  await unlink(path).catch(() => rmdir(path))
}
