import { randomBytes } from 'node:crypto'
import type { Config } from '../config.js'

export interface FelInput {
  nit: string
  /** Digifact's login is per NIT: the user/password Digifact gave this emisor. Empty = the panel's global. */
  user?: string
  password?: string
  frases: string
  docType: 'FACT' | 'FPEQ'
  establishment: string
  env: 'test' | 'production'
  sellerName?: string
  allowCf?: boolean
  sendEmail?: boolean
}

export const hex = (bytes: number) => randomBytes(bytes).toString('hex')
/** A Prisma-compatible id for rows the panel inserts with plain SQL. */
export const newId = () => `c${hex(12)}`

/** The client's DATABASE_URL: its own user (same name as its database) and password. */
export function databaseUrl(c: Config, db: string, user: string, password: string) {
  return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${c.db.host}:${c.db.port}/${db}?schema=public`
}

/** The Digifact/FEL part of a client's .env. Usuario y clave son los globales del panel. */
export function felEnv(c: Config, enabled: boolean, fel: FelInput | null): Record<string, string> {
  if (!enabled || !fel) return { FEL_PROVIDER: 'none' }
  return {
    FEL_PROVIDER: 'digifact',
    DIGIFACT_ENV: fel.env,
    DIGIFACT_NIT: fel.nit.replace(/[^0-9Kk]/g, '').toUpperCase(),
    DIGIFACT_USER: fel.user?.trim() || c.globals.digifactUser,
    DIGIFACT_PASSWORD: fel.password || c.globals.digifactPassword,
    ...(fel.user?.trim() ? { DIGIFACT_CREDS: 'cliente' } : {}),
    DIGIFACT_ESTABLISHMENT: fel.establishment || '1',
    DIGIFACT_FRASES: fel.frases || '1:1',
    DIGIFACT_SELLER_NAME: fel.sellerName ?? '',
    FEL_DOC_TYPE: fel.docType,
    FEL_ALLOW_CF: String(!!fel.allowCf),
    FEL_SEND_EMAIL: String(!!fel.sendEmail),
  }
}

// ── Several emisores (family businesses: each branch under a different person's NIT) ──

export interface FelEmisorInput {
  nit: string
  user: string
  /** Empty = keep the password already saved for this NIT. */
  password?: string
  sellerName?: string
  docType: 'FACT' | 'FPEQ'
  frases: string
  establishment?: string
}

export interface FelSettingsInput {
  env: 'test' | 'production'
  allowCf?: boolean
  sendEmail?: boolean
  emisores: FelEmisorInput[]
}

export const MAX_EMISORES = 20
export const cleanNit = (v: string) => v.replace(/[^0-9Kk]/g, '').replace(/^0+(?=.)/, '').toUpperCase()
const prefix = (i: number) => (i === 0 ? 'DIGIFACT_' : `DIGIFACT_${i + 1}_`)
const EMISOR_KEYS = ['NIT', 'USER', 'PASSWORD', 'SELLER_NAME', 'FRASES', 'DOC_TYPE', 'ESTABLISHMENT', 'AFILIACION']

/** The emisores written in a client's .env (the main one first), passwords included. */
export function readEmisores(env: Record<string, string>): (FelEmisorInput & { password: string })[] {
  const out: (FelEmisorInput & { password: string })[] = []
  for (let i = 0; i < MAX_EMISORES; i++) {
    const p = prefix(i)
    const nit = cleanNit(env[`${p}NIT`] ?? '')
    if (!nit) continue
    out.push({
      nit,
      user: env[`${p}USER`] ?? '',
      password: env[`${p}PASSWORD`] ?? '',
      sellerName: env[`${p}SELLER_NAME`] ?? '',
      docType: ((i === 0 ? env.FEL_DOC_TYPE : env[`${p}DOC_TYPE`]) === 'FPEQ' ? 'FPEQ' : 'FACT'),
      frases: env[`${p}FRASES`] || '1:1',
      establishment: env[`${p}ESTABLISHMENT`] || '1',
    })
  }
  return out
}

/**
 * The .env keys for FEL with one or more emisores. Every DIGIFACT_N_* slot is
 * rewritten (unused ones removed), so a deleted emisor leaves nothing behind.
 * A blank password keeps the one saved for that NIT; throws if there is none.
 */
export function felEnvMulti(c: Config, input: FelSettingsInput, current: Record<string, string>): Record<string, string | null> {
  const saved = new Map(readEmisores(current).map(e => [e.nit, e]))
  const out: Record<string, string | null> = {
    FEL_PROVIDER: 'digifact',
    DIGIFACT_ENV: input.env,
    FEL_ALLOW_CF: String(!!input.allowCf),
    FEL_SEND_EMAIL: String(!!input.sendEmail),
    DIGIFACT_CREDS: 'cliente',
  }
  for (let i = 0; i < MAX_EMISORES; i++) for (const k of EMISOR_KEYS) out[`${prefix(i)}${k}`] = null
  input.emisores.forEach((e, i) => {
    const nit = cleanNit(e.nit)
    const p = prefix(i)
    const user = e.user.trim() || (i === 0 && !input.emisores.slice(1).length ? c.globals.digifactUser : '')
    const password = e.password || saved.get(nit)?.password || (user === c.globals.digifactUser ? c.globals.digifactPassword : '')
    if (!user || !password) throw Object.assign(new Error(`Falta el usuario o la contraseña de Digifact del NIT ${nit}`), { statusCode: 400 })
    Object.assign(out, {
      [`${p}NIT`]: nit,
      [`${p}USER`]: user,
      [`${p}PASSWORD`]: password,
      [`${p}SELLER_NAME`]: e.sellerName?.trim() ?? '',
      [`${p}FRASES`]: e.frases.trim() || '1:1',
      [`${p}ESTABLISHMENT`]: e.establishment?.trim() || '1',
    })
    if (i === 0) out.FEL_DOC_TYPE = e.docType
    else out[`${p}DOC_TYPE`] = e.docType
  })
  return out
}

export function aiEnv(c: Config): Record<string, string> {
  return {
    ANTHROPIC_API_KEY: c.globals.anthropicKey,
    ANTHROPIC_MODEL: c.globals.anthropicModel,
    ANTHROPIC_ANALYST_MODEL: c.globals.anthropicAnalystModel,
  }
}

export function corsFor(domain: string, web: boolean) {
  return [`https://pos.${domain}`, ...(web ? [`https://${domain}`, `https://www.${domain}`] : [])].join(',')
}
