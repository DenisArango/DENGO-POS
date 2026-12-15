/** What the panel's /api/nidu routes return (server/routes/nidu.ts). */
export type SchoolStatus = 'online' | 'down' | 'stopped' | 'archived'

export interface School {
  code: string
  name: string
  host: string
  port: number
  createdAt: string
  archived: boolean
  release: string | null
  caddyPending: boolean
  directorEmail: string
  status: SchoolStatus
  proc: { status: string; memory: number; restarts: number; uptimeMs: number } | null
  health: { ok: boolean; ms?: number }
}

export interface NiduOverview {
  mode: 'real' | 'simulate'
  release: string | null
  domain: string
  hasRepo: boolean
  hasSmtp: boolean
  schools: School[]
  /** Room for one more school (Postgres connections and memory); null without PG_ADMIN_URL. */
  capacity: { ok: boolean; reason: string | null; connections: { used: number; max: number }; freeMb: number } | null
  /** Daily backups: the hour (Guatemala, null = off), what keeps them from leaving the server, and the last run. */
  backups: {
    hour: number | null
    offsiteMissing: string[]
    remote: string | null
    last: { jobId: string; status: 'running' | 'ok' | 'failed' | 'rolled_back'; startedAt: string; endedAt: string | null } | null
  }
}

export interface SchoolDetail extends School {
  env: Record<string, string>
  dns: { host: string; ok: boolean; addresses: string[] }
}

export const SCHOOL_STATUS: Record<SchoolStatus, { label: string; dot: string; pill: string }> = {
  online: { label: 'En línea', dot: 'bg-emerald-500', pill: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' },
  down: { label: 'Caído', dot: 'bg-rose-500', pill: 'bg-rose-50 text-rose-700 ring-rose-600/20' },
  stopped: { label: 'Detenido', dot: 'bg-amber-500', pill: 'bg-amber-50 text-amber-800 ring-amber-600/20' },
  archived: { label: 'Archivado', dot: 'bg-slate-400', pill: 'bg-slate-100 text-slate-600 ring-slate-500/20' },
}

/** «Colegio Mixto Los Pinos» → «lospinos»: a suggestion for the code (the subdomain). */
export function suggestCode(name: string): string {
  const words = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  const generic = new Set(['colegio', 'mixto', 'liceo', 'instituto', 'escuela', 'centro', 'educativo', 'de', 'del', 'la', 'el', 'los', 'las', 'y', 'privado'])
  const kept = words.filter((w) => !generic.has(w))
  return (kept.length ? kept : words).join('').slice(0, 30)
}
