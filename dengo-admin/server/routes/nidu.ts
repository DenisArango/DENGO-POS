import type { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import type { Config } from '../config.js'
import { services } from '../lib/services.js'
import { pm2List, health } from '../lib/pm2.js'
import { checkDns } from '../lib/system.js'
import { maskEnv } from '../lib/registry.js'
import { currentRelease, listSchools, pm2Name, readSchool, type SchoolRecord } from '../lib/nidu.js'
import type { Step } from '../jobs/engine.js'
import {
  niduArchiveSteps, niduBackupSteps, niduCaddySteps, niduDeploySteps, niduProvisionSchema, niduProvisionSteps, niduPurgeSteps,
  niduResetAccessSteps, niduResetTotpSteps, niduRestartSteps, niduUnarchiveSteps, planSchool, capacityFor, niduDemoSteps, isDemoSchool,
} from '../jobs/nidu.js'
import { backupOverview, startNiduBackup } from '../jobs/nidu-backups.js'

const issues = (e: { issues: { path: (string | number)[]; message: string }[] }) =>
  e.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))

/** Secrets never leave the server: every URL loses its password (OWNER_DATABASE_URL, SMTP_URL…), keys their value. */
export function maskSchoolEnv(env: Record<string, string>): Record<string, string> {
  const masked = maskEnv(env)
  for (const [k, v] of Object.entries(env)) if (k.endsWith('_URL')) masked[k] = v.replace(/(\/\/[^:/@]+):[^@]*@/, '$1:••••@')
  return masked
}

export type SchoolStatus = 'online' | 'down' | 'stopped' | 'archived'

export async function niduRoutes(app: FastifyInstance, { config }: { config: Config }) {
  const { jobs, sh } = services(config)

  const summary = async (r: SchoolRecord, procs: Awaited<ReturnType<typeof pm2List>>) => {
    const proc = procs.find((p) => p.name === pm2Name(r.file.code)) ?? null
    const h = r.file.archived ? { ok: false } : await health(config, r.file.port, proc?.status === 'online')
    const status: SchoolStatus = r.file.archived ? 'archived' : proc?.status === 'stopped' ? 'stopped' : h.ok ? 'online' : 'down'
    return { ...r.file, status, proc, health: h }
  }

  app.get('/api/nidu', async () => {
    const [records, procs, release] = await Promise.all([listSchools(config), pm2List(config, sh), currentRelease(config)])
    return {
      mode: config.mode,
      release,
      domain: config.nidu.domain,
      hasRepo: !!config.nidu.repoUrl,
      hasSmtp: !!config.nidu.smtpUrl && !!config.nidu.mailFrom,
      schools: await Promise.all(records.map((r) => summary(r, procs))),
      capacity: await capacityFor(config).catch(() => null),
      backups: backupOverview(config, jobs),
    }
  })

  app.get<{ Params: { code: string } }>('/api/nidu/schools/:code', async (req, reply) => {
    const r = await readSchool(config, req.params.code)
    if (!r) return reply.status(404).send({ error: 'No existe ese colegio' })
    const procs = await pm2List(config, sh)
    return { ...(await summary(r, procs)), env: maskSchoolEnv(r.env), dns: await checkDns(r.file.host, config.serverIp) }
  })

  app.post('/api/nidu/plan', async (req, reply) => {
    const body = niduProvisionSchema.safeParse(req.body)
    if (!body.success) return reply.status(400).send({ error: 'Revisa los datos', issues: issues(body.error) })
    return planSchool(config, body.data)
  })

  const start = (reply: FastifyReply, kind: string, title: string, client: string | null, steps: Step[]) => {
    try {
      const job = jobs.start({ kind, title, client, steps })
      return reply.status(202).send({ jobId: job.id })
    } catch (e: any) {
      return reply.status(e.statusCode ?? 500).send({ error: e.message, jobId: e.jobId })
    }
  }

  app.post('/api/nidu/schools', async (req, reply) => {
    const body = niduProvisionSchema.safeParse(req.body)
    if (!body.success) return reply.status(400).send({ error: 'Revisa los datos', issues: issues(body.error) })
    // 'alta' is shared with DENGO: one alta at a time, since ports are reserved when the ficha is written.
    return start(reply, 'nidu-provision', `Alta del colegio ${body.data.name}`, 'alta', niduProvisionSteps(config, body.data))
  })

  /** Every active school now, the same job as the daily one (to try the setup or before a risky change). */
  app.post('/api/nidu/backup', async (_req, reply) => {
    try {
      const jobId = await startNiduBackup(config, jobs)
      if (!jobId) return reply.status(409).send({ error: 'No hay colegios activos para respaldar' })
      return reply.status(202).send({ jobId })
    } catch (e: any) {
      return reply.status(e.statusCode ?? 500).send({ error: e.message, jobId: e.jobId })
    }
  })

  app.post<{ Body: { ref?: string } }>('/api/nidu/deploy', async (req, reply) => {
    const ref = z.object({ ref: z.string().regex(/^[\w./-]{1,80}$/).optional() }).safeParse(req.body ?? {})
    if (!ref.success) return reply.status(400).send({ error: 'Referencia de git inválida' })
    return start(reply, 'nidu-deploy', 'Desplegar Nidu', null, niduDeploySteps(config, ref.data))
  })

  const ops: Record<string, { title: string; steps: (r: SchoolRecord) => Step[] }> = {
    restart: { title: 'Reiniciar', steps: (r) => niduRestartSteps(config, r) },
    backup: { title: 'Respaldar', steps: (r) => niduBackupSteps(config, r) },
    caddy: { title: 'Aplicar dominio', steps: (r) => niduCaddySteps(config, r) },
    archive: { title: 'Archivar', steps: (r) => niduArchiveSteps(config, r) },
    unarchive: { title: 'Reactivar', steps: (r) => niduUnarchiveSteps(config, r) },
    'purge-audit': { title: 'Limpiar la bitácora', steps: (r) => niduPurgeSteps(r) },
    demo: { title: 'Datos de demostración', steps: (r) => niduDemoSteps(r) },
  }

  app.post<{ Params: { code: string; op: string } }>('/api/nidu/schools/:code/:op', async (req, reply) => {
    const r = await readSchool(config, req.params.code)
    if (!r) return reply.status(404).send({ error: 'No existe ese colegio' })
    const op = ops[req.params.op]
    if (!op) return reply.status(404).send({ error: 'Operación desconocida' })
    if (req.params.op === 'demo' && !isDemoSchool(r.file.code)) return reply.status(409).send({ error: 'Solo en un colegio de demostración (código que empiece con «demo»)' })
    return start(reply, `nidu-${req.params.op}`, `${op.title}: ${r.file.name}`, `nidu:${r.file.code}`, op.steps(r))
  })

  const emailBody = z.object({ email: z.string().trim().toLowerCase().email() })
  const accountOps: Record<string, { title: (email: string) => string; steps: (r: SchoolRecord, email: string) => Step[] }> = {
    'reset-totp': { title: (e) => `Autenticador de ${e}`, steps: niduResetTotpSteps },
    'reset-access': { title: (e) => `Acceso de ${e}`, steps: niduResetAccessSteps },
  }
  for (const [op, { title, steps }] of Object.entries(accountOps)) {
    app.post<{ Params: { code: string } }>(`/api/nidu/schools/:code/${op}`, async (req, reply) => {
      const r = await readSchool(config, req.params.code)
      if (!r) return reply.status(404).send({ error: 'No existe ese colegio' })
      const body = emailBody.safeParse(req.body)
      if (!body.success) return reply.status(400).send({ error: 'Correo inválido' })
      return start(reply, `nidu-${op}`, `${title(body.data.email)}: ${r.file.name}`, `nidu:${r.file.code}`, steps(r, body.data.email))
    })
  }
}
