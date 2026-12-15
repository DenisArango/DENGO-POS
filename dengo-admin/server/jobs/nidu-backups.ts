/**
 * Daily backups of the Nidu schools (Nidu's docs/SECURITY.md, "Respaldos", and its ADR 0010).
 *
 * Every day at NIDU_BACKUP_HOUR (Guatemala) the panel dumps each active school (database and
 * uploaded files, readable only by the panel's user) into ~/nidu/backups. When both
 * NIDU_BACKUP_AGE_RECIPIENT and NIDU_BACKUP_REMOTE are set, each file is encrypted with age
 * and copied with rclone to <remote>/diario/<código>/, and the first one of each month also to
 * <remote>/mensual/<código>/. Nothing leaves the server unencrypted, and the private key that
 * opens the files is not on the server.
 *
 * Retention: on the server, 7 days of daily backups and 30 of manual and deploy ones (the ones
 * taken when archiving stay). Off the server, 31 days of daily and 366 of monthly ones.
 * One school failing does not stop the others; the job ends failed and says which.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { readdir, stat, unlink } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { Config } from '../config.js'
import type { JobManager, JobStatus, Step, StepCtx } from './engine.js'
import { listSchools, niduPaths, type SchoolRecord } from '../lib/nidu.js'
import { backupSchool } from './nidu.js'

/** The lock the backup job holds: a deploy (global lock) makes it wait for the next tick. */
export const BACKUP_LOCK = 'nidu-respaldos'
/** An age X25519 public key: "age1" and 58 bech32 characters. */
export const AGE_RECIPIENT = /^age1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{58}$/
const DAY = 86_400_000
const LOCAL_KEEP_DAYS: Record<string, number> = { diario: 7, manual: 30, deploy: 30 }
export const REMOTE_KEEP = { diario: '31d', mensual: '366d' } as const

/** Guatemala has no daylight saving time: UTC-6 all year. */
export function guatemala(now: Date) {
  const t = new Date(now.getTime() - 6 * 3600_000)
  return { date: t.toISOString().slice(0, 10), month: t.toISOString().slice(0, 7), hour: t.getUTCHours() }
}

/** Due once a day, from the configured hour on (a panel that was down at that hour catches up). */
export function dailyBackupDue(now: Date, hour: number | null, lastDate: string | null): boolean {
  if (hour === null) return false
  const g = guatemala(now)
  return g.hour >= hour && lastDate !== g.date
}

/** What is missing for backups to leave the server; empty = ready. */
export function offsiteMissing(c: Config): string[] {
  const b = c.nidu.backup
  const missing: string[] = []
  if (!b.ageRecipient) missing.push('NIDU_BACKUP_AGE_RECIPIENT')
  else if (!AGE_RECIPIENT.test(b.ageRecipient)) missing.push('NIDU_BACKUP_AGE_RECIPIENT (no es una llave pública de age: empieza con age1)')
  if (!b.remote) missing.push('NIDU_BACKUP_REMOTE')
  return missing
}

/** <código>-<AAAAMMDD-HHMM>-<motivo>.sql.gz or …-archivos.tar.gz, as backupSchool names them. */
const BACKUP_FILE = /^(.+)-(\d{8}-\d{4})-(diario|manual|deploy|archivo)(\.sql\.gz|-archivos\.tar\.gz)$/

/** Local files past their retention, only of the schools given (the ones backed up just now). */
export function localPrunable(files: { name: string; mtimeMs: number }[], codes: string[], now: number): string[] {
  return files.filter((f) => {
    const m = BACKUP_FILE.exec(f.name)
    if (!m || !codes.includes(m[1]!)) return false
    const keep = LOCAL_KEEP_DAYS[m[3]!]
    return keep !== undefined && now - f.mtimeMs > keep * DAY
  }).map((f) => f.name)
}

// ── State: the last daily run and the month each school last got its monthly copy ──────────

export interface BackupState { lastDate: string | null; jobId: string | null; monthly: Record<string, string> }
const statePath = (c: Config) => join(c.adminDir, 'nidu-respaldos.json')
export function readBackupState(c: Config): BackupState {
  try { return { lastDate: null, jobId: null, monthly: {}, ...JSON.parse(readFileSync(statePath(c), 'utf8')) } }
  catch { return { lastDate: null, jobId: null, monthly: {} } }
}
function writeBackupState(c: Config, patch: (s: BackupState) => BackupState) {
  mkdirSync(c.adminDir, { recursive: true })
  writeFileSync(statePath(c), JSON.stringify(patch(readBackupState(c))))
}

// ── The job ────────────────────────────────────────────────────────────────────────────────

/** Encrypts each file with age and copies it with rclone; the .age copy is deleted afterwards. */
async function sendOffsite(c: Config, ctx: StepCtx, code: string, files: string[], monthly: boolean) {
  const { ageRecipient, remote } = c.nidu.backup
  for (const file of files) {
    const enc = `${file}.age`
    const a = await ctx.sh('age', ['-r', ageRecipient, '-o', enc, file])
    if (a.code !== 0) throw new Error(`age no pudo cifrar ${basename(file)}`)
    try {
      for (const kind of monthly ? ['diario', 'mensual'] : ['diario']) {
        const r = await ctx.sh('rclone', ['copyto', enc, `${remote}/${kind}/${code}/${basename(enc)}`])
        if (r.code !== 0) throw new Error(`rclone no pudo subir ${basename(enc)} a ${remote}/${kind}`)
      }
    } finally {
      await unlink(enc).catch(() => {})
    }
  }
}

export function niduDailyBackupSteps(c: Config, schools: SchoolRecord[], now = new Date()): Step[] {
  const missing = offsiteMissing(c)
  const month = guatemala(now).month
  type Data = { ok: string[]; failed: string[] }
  const d = (ctx: StepCtx) => ctx.data as Data

  const steps: Step[] = [{
    id: 'check', title: 'Revisar el destino fuera del servidor', run: async (ctx) => {
      ctx.data.ok = []
      ctx.data.failed = []
      if (missing.length) {
        ctx.warn(`Los respaldos quedan solo en este servidor. Falta en el .env del panel: ${missing.join(', ')}`)
        return
      }
      ctx.log(`  Se cifran con age y se copian a ${c.nidu.backup.remote}`)
    },
  }]

  for (const r of schools) {
    steps.push({
      id: `school-${r.file.code}`, title: `Respaldar ${r.file.name}`, run: async (ctx) => {
        try {
          const base = await backupSchool(c, ctx, r, 'diario')
          if (!missing.length) {
            const monthly = readBackupState(c).monthly[r.file.code] !== month
            await sendOffsite(c, ctx, r.file.code, [`${base}.sql.gz`, `${base}-archivos.tar.gz`], monthly)
            if (monthly) writeBackupState(c, (s) => ({ ...s, monthly: { ...s.monthly, [r.file.code]: month } }))
            ctx.log(`  Copiado fuera del servidor${monthly ? ' (también como respaldo del mes)' : ''}.`)
          }
          d(ctx).ok.push(r.file.code)
        } catch (e) {
          d(ctx).failed.push(r.file.code)
          ctx.warn((e as Error).message)
        }
      },
    })
  }

  steps.push({
    id: 'prune', title: 'Borrar respaldos vencidos', run: async (ctx) => {
      const dir = niduPaths(c).backups
      if (existsSync(dir)) {
        const files = await Promise.all((await readdir(dir)).map(async (name) => ({ name, mtimeMs: (await stat(join(dir, name))).mtimeMs })))
        const old = localPrunable(files, d(ctx).ok, now.getTime())
        for (const name of old) await unlink(join(dir, name))
        ctx.log(`  En este servidor: ${old.length} ${old.length === 1 ? 'archivo borrado' : 'archivos borrados'} (7 días de diarios, 30 de los demás; los de archivar se quedan).`)
      }
      if (missing.length || !d(ctx).ok.length) return
      for (const [kind, age] of Object.entries(REMOTE_KEEP)) {
        const r = await ctx.sh('rclone', ['delete', `${c.nidu.backup.remote}/${kind}`, '--min-age', age])
        if (r.code !== 0) ctx.warn(`rclone no pudo limpiar ${kind}`)
      }
    },
  })

  steps.push({
    id: 'summary', title: 'Resumen', run: async (ctx) => {
      const { ok, failed } = d(ctx)
      ctx.result.backup = { ok: ok.length, total: schools.length, failed, offsite: !missing.length }
      if (failed.length) throw new Error(`No se respaldaron: ${failed.join(', ')}`)
      ctx.log(`  ${ok.length} de ${schools.length} colegios respaldados${missing.length ? ', solo en este servidor' : ' y copiados fuera del servidor'}.`)
    },
  })
  return steps
}

/** Starts the backup of every active school now (the daily one, or «Respaldar ahora»); null when there is none. */
export async function startNiduBackup(c: Config, jobs: JobManager, now = new Date()): Promise<string | null> {
  const schools = (await listSchools(c)).filter((r) => !r.file.archived)
  if (!schools.length) return null
  const { id } = jobs.start({ kind: 'nidu-backup-all', title: 'Respaldo de los colegios', client: BACKUP_LOCK, steps: niduDailyBackupSteps(c, schools, now) })
  writeBackupState(c, (s) => ({ ...s, jobId: id }))
  return id
}

/** One tick of the schedule: starts today's backup if it is due and nothing blocks it. */
export async function maybeRunDailyBackup(c: Config, jobs: JobManager, now = new Date()): Promise<string | null> {
  const state = readBackupState(c)
  if (!dailyBackupDue(now, c.nidu.backup.hour, state.lastDate)) return null
  if (jobs.busy(BACKUP_LOCK)) return null // a deploy or a manual backup: try again on the next tick
  const today = guatemala(now).date
  const jobId = await startNiduBackup(c, jobs, now)
  writeBackupState(c, (s) => ({ ...s, lastDate: today }))
  return jobId
}

export function startNiduBackupSchedule(c: Config, jobs: JobManager, everyMs = 5 * 60_000) {
  if (c.nidu.backup.hour === null) return
  const tick = () => { maybeRunDailyBackup(c, jobs).catch((e) => console.error('Respaldo diario de Nidu:', (e as Error).message)) }
  setTimeout(tick, 60_000).unref()
  setInterval(tick, everyMs).unref()
}

/** For the panel: the schedule, whether backups leave the server and how the last daily one went. */
export function backupOverview(c: Config, jobs: JobManager) {
  const s = readBackupState(c)
  const job = s.jobId ? jobs.get(s.jobId) : null
  return {
    hour: c.nidu.backup.hour,
    offsiteMissing: offsiteMissing(c),
    remote: c.nidu.backup.remote || null,
    last: job ? { jobId: job.id, status: job.status as JobStatus, startedAt: job.startedAt, endedAt: job.endedAt } : null,
  }
}
