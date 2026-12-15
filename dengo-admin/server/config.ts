import { readFileSync } from 'node:fs'
import { resolve, join } from 'node:path'

export type Mode = 'real' | 'simulate'

export interface Globals {
  anthropicKey: string
  anthropicModel: string
  anthropicAnalystModel: string
  digifactUser: string
  digifactPassword: string
}

export interface Config {
  mode: Mode
  port: number
  host: string
  passwordHash: string
  sessionSecret: string
  root: string
  appDir: string
  clientsDir: string
  backupsDir: string
  caddyDir: string
  adminDir: string
  frontendDist: string
  serverIp: string
  pgAdminUrl: string
  db: { host: string; port: number }
  globals: Globals
  nidu: NiduConfig
}

/** Nidu (the school platform of Dengo): its own folder, separate from the DENGO clients. */
export interface NiduConfig {
  /** ~/nidu: repo/, releases/<sha>/, current → the last release, schools/<código>/, backups/. */
  root: string
  /** Git URL of the Nidu repository (a deploy key on the server for a private repo). */
  repoUrl: string
  /** Schools get <código>.<domain> unless they bring their own domain. */
  domain: string
  /** SMTP relay for every school (Resend, Amazon SES, Brevo). Empty: mail goes to the log only. */
  smtpUrl: string
  mailFrom: string
  /** expo sends push notifications through Expo's service; none keeps them off. */
  pushDriver: 'expo' | 'none'
  /** Daily backups (Nidu's SECURITY.md): see jobs/nidu-backups.ts. */
  backup: NiduBackupConfig
}

export interface NiduBackupConfig {
  /** Hour in Guatemala (0-23) the daily backup starts; null turns it off (NIDU_BACKUP_HOUR=off). */
  hour: number | null
  /** age public key (age1…): files are encrypted with it before leaving the server. Its private key never lives here. */
  ageRecipient: string
  /** rclone destination (remote:bucket/path), e.g. r2:nidu-respaldos. Configured with `rclone config`. */
  remote: string
}

/** The panel's `.env` (in the working directory) as an object. It never goes into process.env,
 * so nothing in it can leak to the client processes the panel starts. */
export function readDotEnv(dir = process.cwd()): Record<string, string> {
  const out: Record<string, string> = {}
  try {
    const text = readFileSync(resolve(dir, '.env'), 'utf8')
    for (const line of text.split(/\r?\n/)) {
      const t = line.trim()
      if (!t || t.startsWith('#')) continue
      const i = t.indexOf('=')
      if (i < 0) continue
      out[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^["']|["']$/g, '')
    }
  } catch { /* no .env */ }
  return out
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const mode: Mode = env.ADMIN_MODE === 'simulate' ? 'simulate' : 'real'
  const root = resolve(env.DENGO_ROOT || (mode === 'simulate' ? './sandbox' : join(env.HOME || '/root', 'dengo')))
  const need = (k: string) => {
    const v = env[k]
    if (!v) throw new Error(`Falta ${k} en el .env de dengo-admin`)
    return v
  }
  return {
    mode,
    port: Number(env.PORT || 4900),
    host: env.HOST || '127.0.0.1',
    passwordHash: need('ADMIN_PASSWORD_HASH'),
    sessionSecret: need('SESSION_SECRET'),
    root,
    appDir: env.APP_DIR ? resolve(env.APP_DIR) : join(root, 'app'),
    clientsDir: join(root, 'clients'),
    backupsDir: join(root, 'backups'),
    caddyDir: join(root, 'caddy'),
    adminDir: join(root, 'admin'),
    frontendDist: env.FRONTEND_DIST || join(env.APP_DIR ? resolve(env.APP_DIR) : join(root, 'app'), 'dengo-frontend', 'dist'),
    serverIp: env.SERVER_IP || '',
    pgAdminUrl: env.PG_ADMIN_URL || '',
    db: {
      host: env.DB_HOST || 'localhost',
      port: Number(env.DB_PORT || 5432),
    },
    nidu: {
      root: resolve(env.NIDU_ROOT || (mode === 'simulate' ? './sandbox/nidu' : join(env.HOME || '/root', 'nidu'))),
      repoUrl: env.NIDU_REPO || '',
      domain: (env.NIDU_DOMAIN || 'dengogt.com').toLowerCase(),
      smtpUrl: env.NIDU_SMTP_URL || '',
      mailFrom: env.NIDU_MAIL_FROM || '',
      pushDriver: env.NIDU_PUSH === 'none' ? 'none' : 'expo',
      backup: {
        hour: env.NIDU_BACKUP_HOUR === 'off' ? null : backupHour(env.NIDU_BACKUP_HOUR),
        ageRecipient: (env.NIDU_BACKUP_AGE_RECIPIENT || '').trim(),
        remote: (env.NIDU_BACKUP_REMOTE || '').trim().replace(/\/+$/, ''),
      },
    },
    globals: {
      anthropicKey: env.ANTHROPIC_API_KEY || '',
      anthropicModel: env.ANTHROPIC_MODEL || 'claude-haiku-4-5-20251001',
      anthropicAnalystModel: env.ANTHROPIC_ANALYST_MODEL || 'claude-sonnet-5-5',
      digifactUser: env.DIGIFACT_USER || '',
      digifactPassword: env.DIGIFACT_PASSWORD || '',
    },
  }
}

/** NIDU_BACKUP_HOUR: 0-23 in Guatemala; empty or invalid keeps 2 a. m. */
function backupHour(raw: string | undefined): number {
  const n = Number(raw)
  return raw?.trim() && Number.isInteger(n) && n >= 0 && n <= 23 ? n : 2
}
