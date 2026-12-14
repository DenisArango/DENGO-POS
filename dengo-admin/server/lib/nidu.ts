/**
 * Nidu (the school platform) inside the panel. Schools live apart from the DENGO clients:
 *
 *   ~/nidu/repo/              clone of the Nidu repository
 *   ~/nidu/releases/<sha>/    one built release per deploy
 *   ~/nidu/current            → the newest release (new schools start on it)
 *   ~/nidu/schools/<código>/  .env, colegio.json, files/ and app → the release it runs
 *   ~/nidu/backups/           pg_dump and files of each school
 *
 * Each school pins its own release through schools/<código>/app: a deploy moves a school only
 * after its migration succeeded, so a school whose migration failed keeps running the code
 * that matches its database, even if its process restarts.
 *
 * The operations of the DENGO clients (deploy, keys, metrics, licenses) never see these.
 */
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, mkdir, readdir, readFile, readlink, rmdir, symlink, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Config } from '../config.js'
import { parseEnv, renderEnv } from './env-file.js'
import { adminDb } from './pgadmin.js'

/** Same rule as Nidu's SCHOOL_CODE: it becomes the subdomain, the pm2 name and the database. */
export const SCHOOL_CODE = /^[a-z0-9][a-z0-9-]{1,29}$/
export const NIDU_FIRST_PORT = 5101

export function niduPaths(c: Config) {
  const root = c.nidu.root
  return {
    root,
    repo: join(root, 'repo'),
    releases: join(root, 'releases'),
    current: join(root, 'current'),
    schools: join(root, 'schools'),
    backups: join(root, 'backups'),
  }
}

export const schoolDir = (c: Config, code: string) => join(niduPaths(c).schools, code)
/** The release a school runs (a link inside its folder). */
export const schoolApp = (c: Config, code: string) => join(schoolDir(c, code), 'app')
export const pm2Name = (code: string) => `nidu-${code}`

/** Database and roles: nidu_<código> owns the database (migrations); nidu_<código>_app runs the API (T19). */
export function dbNames(code: string) {
  const base = `nidu_${code.replace(/-/g, '_')}`
  return { db: base, owner: base, app: `${base}_app` }
}

/** <código>.<dominio del panel>, or the school's own domain. */
export function schoolHost(c: Config, code: string, customHost?: string | null): string {
  return (customHost?.trim().toLowerCase() || `${code}.${c.nidu.domain}`).replace(/^https?:\/\//, '').replace(/\/.*$/, '')
}

export const HOST = /^(?=.{4,190}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/

/** schools/<código>/colegio.json: what the panel knows besides the .env. */
export interface SchoolFile {
  code: string
  name: string
  host: string
  port: number
  createdAt: string
  archived: boolean
  /** The release (commit) it runs; null until the alta finishes. */
  release: string | null
  caddyPending: boolean
  directorEmail: string
}

export interface SchoolRecord {
  file: SchoolFile
  env: Record<string, string>
  dir: string
}

export async function readSchool(c: Config, code: string): Promise<SchoolRecord | null> {
  if (!SCHOOL_CODE.test(code)) return null
  const dir = schoolDir(c, code)
  const jsonPath = join(dir, 'colegio.json')
  if (!existsSync(jsonPath)) return null
  const file = JSON.parse(await readFile(jsonPath, 'utf8')) as SchoolFile
  const envPath = join(dir, '.env')
  const env = existsSync(envPath) ? parseEnv(await readFile(envPath, 'utf8')) : {}
  return { file: { ...file, code, port: Number(env.PORT ?? file.port) }, env, dir }
}

export async function listSchools(c: Config): Promise<SchoolRecord[]> {
  const dir = niduPaths(c).schools
  if (!existsSync(dir)) return []
  const out: SchoolRecord[] = []
  for (const entry of (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort()) {
    const r = await readSchool(c, entry)
    if (r) out.push(r)
  }
  return out
}

export async function writeSchoolFile(c: Config, file: SchoolFile) {
  await writeFile(join(schoolDir(c, file.code), 'colegio.json'), JSON.stringify(file, null, 2) + '\n')
}

/** Ports the schools claim, so DENGO clients and schools never collide. */
export async function schoolPorts(c: Config): Promise<Set<number>> {
  return new Set((await listSchools(c)).map((r) => r.file.port).filter(Boolean))
}

/** The release `current` points to, as its commit (folder name), or null before the first deploy. */
export async function currentRelease(c: Config): Promise<string | null> {
  // One level only: `current` points at releases/<sha>, and that name is the release.
  const target = await linkTarget(niduPaths(c).current)
  return target ? (target.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? null) : null
}

export const releaseDir = (c: Config, sha: string) => join(niduPaths(c).releases, sha)

/** Points `link` at `target`, replacing what was there. A junction on Windows (simulation), a symlink elsewhere. */
export async function pointLink(link: string, target: string) {
  // Only the link goes, never what it points to: unlink for a symlink, rmdir for a Windows junction.
  if (existsSync(link) || (await linkTarget(link)) !== null) {
    await unlink(link).catch(async () => {
      await rmdir(link)
    })
  }
  await symlink(target, link, process.platform === 'win32' ? 'junction' : 'dir')
}

export async function linkTarget(link: string): Promise<string | null> {
  try {
    return await readlink(link)
  } catch {
    return null
  }
}

/** The school's .env. TOKEN_SECRET and TOTP_ENCRYPTION_KEY are 32 bytes in base64 (Nidu rejects hex). */
export function renderSchoolEnv(
  c: Config,
  o: { code: string; name: string; host: string; port: number; appUrl: string; ownerUrl: string; filesDir: string; secrets?: { token: string; totp: string } },
): string {
  const secrets = o.secrets ?? { token: randomKey(), totp: randomKey() }
  const mail: Record<string, string> =
    c.nidu.smtpUrl && c.nidu.mailFrom ? { MAIL_DRIVER: 'smtp', SMTP_URL: c.nidu.smtpUrl, MAIL_FROM: c.nidu.mailFrom } : { MAIL_DRIVER: 'console' }
  return renderEnv([
    [`# ${o.name} (Nidu) — creado por dengo-admin el ${new Date().toISOString().slice(0, 10)}`, {
      NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(o.port), LOG_LEVEL: 'info',
      SCHOOL_CODE: o.code, PUBLIC_ORIGIN: `https://${o.host}`,
    }],
    ['# Base de datos: la API corre con el rol _app (T19); el dueño solo para migraciones y la bitácora', {
      DATABASE_URL: o.appUrl, DB_POOL_MAX: '5', OWNER_DATABASE_URL: o.ownerUrl,
    }],
    ['# Secretos propios del colegio (32 bytes en base64)', { TOKEN_SECRET: secrets.token, TOTP_ENCRYPTION_KEY: secrets.totp }],
    ['# Correo (SMTP del panel) y avisos push', { ...mail, PUSH_DRIVER: c.nidu.pushDriver }],
    ['# Archivos subidos (ruta absoluta, se respalda junto con la base)', { FILES_DIR: o.filesDir }],
  ])
}

/** 32 random bytes in base64: the format Nidu's configuration requires for its keys. */
export const randomKey = () => randomBytes(32).toString('base64')

const T = '\t'
const CSP = "default-src 'self'; img-src 'self' data: blob:; font-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"

/** The school's site: /api to its process, everything else its release's web build (designs/web.md headers). */
export function renderSchoolCaddy(code: string, host: string, port: number, webDist: string): string {
  return [
    `# nidu-${code} — escrito por dengo-admin; los cambios a mano se pierden al volver a aplicar desde el panel`,
    `${host} {`,
    `${T}encode zstd gzip`,
    `${T}handle /api/* {`,
    `${T}${T}reverse_proxy 127.0.0.1:${port}`,
    `${T}}`,
    `${T}handle {`,
    `${T}${T}root * ${webDist}`,
    `${T}${T}header {`,
    `${T}${T}${T}Content-Security-Policy "${CSP}"`,
    `${T}${T}${T}Referrer-Policy same-origin`,
    `${T}${T}${T}X-Content-Type-Options nosniff`,
    `${T}${T}${T}Strict-Transport-Security "max-age=31536000"`,
    `${T}${T}}`,
    `${T}${T}@assets path /assets/*`,
    `${T}${T}header @assets Cache-Control "public, max-age=31536000, immutable"`,
    `${T}${T}try_files {path} /index.html`,
    `${T}${T}file_server`,
    `${T}}`,
    `}`,
  ].join('\n') + '\n'
}

export const caddyName = (code: string) => pm2Name(code)

export function niduDatabaseUrl(c: Config, db: string, user: string, password: string) {
  return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${c.db.host}:${c.db.port}/${db}`
}

const ident = (s: string) => {
  if (!/^nidu_[a-z0-9_]{2,40}$/.test(s)) throw new Error(`Nombre de base inválido: ${s}`)
  return `"${s}"`
}
const literal = (s: string) => {
  if (!/^[A-Za-z0-9._~-]{16,128}$/.test(s)) throw new Error('Contraseña de base inválida')
  return `'${s}'`
}

export async function niduDbExists(c: Config, code: string): Promise<boolean> {
  const n = dbNames(code)
  return adminDb(c, async (db) => {
    const r = await db.query('SELECT 1 FROM pg_database WHERE datname = $1 UNION ALL SELECT 1 FROM pg_roles WHERE rolname = ANY($2)', [n.db, [n.owner, n.app]])
    return (r.rowCount ?? 0) > 0
  })
}

/**
 * Two login roles and the database, owned by the first. The panel keeps membership in both
 * roles so it can drop them again when an alta is undone (as with the DENGO clients).
 */
export async function createNiduDb(c: Config, code: string, ownerPassword: string, appPassword: string) {
  const n = dbNames(code)
  await adminDb(c, async (db) => {
    const created: string[] = []
    try {
      await db.query(`CREATE ROLE ${ident(n.owner)} LOGIN PASSWORD ${literal(ownerPassword)}`)
      created.push(n.owner)
      await db.query(`GRANT ${ident(n.owner)} TO CURRENT_USER`)
      await db.query(`CREATE ROLE ${ident(n.app)} LOGIN PASSWORD ${literal(appPassword)}`)
      created.push(n.app)
      await db.query(`GRANT ${ident(n.app)} TO CURRENT_USER`)
      await db.query(`CREATE DATABASE ${ident(n.db)} OWNER ${ident(n.owner)} ENCODING 'UTF8'`)
    } catch (e) {
      for (const role of created.reverse()) await db.query(`DROP ROLE IF EXISTS ${ident(role)}`).catch(() => {})
      throw e
    }
  })
}

export async function dropNiduDb(c: Config, code: string) {
  const n = dbNames(code)
  await adminDb(c, async (db) => {
    await db.query(`DROP DATABASE IF EXISTS ${ident(n.db)} WITH (FORCE)`)
    await db.query(`DROP ROLE IF EXISTS ${ident(n.app)}`)
    await db.query(`DROP ROLE IF EXISTS ${ident(n.owner)}`)
  })
}

/**
 * A folder for the school and its files. The uploads (doctors' notes, homework photos of
 * minors) are for the school's process only: other users of the machine, Caddy included,
 * cannot read them (Caddy only needs the web build under app/).
 */
export async function makeSchoolDir(c: Config, code: string) {
  const files = join(schoolDir(c, code), 'files')
  await mkdir(files, { recursive: true })
  await chmod(files, 0o700)
}
