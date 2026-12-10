import type { FastifyInstance, FastifyReply } from 'fastify'
import { createReadStream, existsSync } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import type { Config } from '../config.js'
import { services } from '../lib/services.js'
import { readClient, writeClientFile, takenPorts, type ClientRecord } from '../lib/registry.js'
import { withClientDb, readLicense } from '../lib/clientdb.js'
import { felEnvMulti, readEmisores, cleanNit, MAX_EMISORES } from '../lib/client-env.js'
import { checkDigifact } from '../lib/digifact.js'
import { normalizeDomain } from '../lib/names.js'
import type { Step } from '../jobs/engine.js'
import { forgetMetrics } from './clients.js'
import {
  restartSteps, backupSteps, caddySteps, archiveSteps, unarchiveSteps, propagateSteps, deploySteps,
  patchClientEnv, listBackups, BACKUP_RE,
} from '../jobs/ops.js'

const licenseSchema = z.object({
  posEnabled: z.boolean(), maestrosEnabled: z.boolean(), pageEnabled: z.boolean(), aiEnabled: z.boolean(),
  aiMonthlyLimit: z.number().int().min(0).max(100_000).nullable(),
  suspended: z.boolean(), suspendedMessage: z.string().trim().max(300).nullable(),
}).partial()

const COLS: Record<string, string> = {
  posEnabled: 'POS_ENABLED', maestrosEnabled: 'MAESTROS_ENABLED', pageEnabled: 'PAGE_ENABLED', aiEnabled: 'AI_ENABLED',
  aiMonthlyLimit: 'AI_MONTHLY_LIMIT', suspended: 'SUSPENDED', suspendedMessage: 'SUSPENDED_MESSAGE',
}

const emisorSchema = z.object({
  nit: z.string().trim().min(5).max(20),
  user: z.string().trim().max(80),
  password: z.string().max(200).optional(),
  sellerName: z.string().max(200).optional(),
  docType: z.enum(['FACT', 'FPEQ']),
  frases: z.string().trim().regex(/^\d+:\d+(,\s*\d+:\d+)*$/),
  establishment: z.string().trim().max(5).optional(),
})

// Several emisores: each branch invoices under one NIT (Branch.felNit; empty = the first emisor).
const felSchema = z.object({
  enabled: z.boolean(),
  fel: z.object({
    env: z.enum(['test', 'production']),
    allowCf: z.boolean().optional(),
    sendEmail: z.boolean().optional(),
    emisores: z.array(emisorSchema).min(1).max(MAX_EMISORES),
    branches: z.array(z.object({
      id: z.string().min(1).max(40),
      felNit: z.string().trim().max(20).nullable(),
      felEstablishmentCode: z.string().trim().max(10).nullable(),
    })).max(200).optional(),
  }).nullable(),
})

const felCheckSchema = z.object({
  env: z.enum(['test', 'production']),
  nit: z.string().trim().min(5).max(20),
  user: z.string().trim().min(1).max(80),
  password: z.string().max(200).optional(),
})

const profileSchema = z.object({
  displayName: z.string().trim().min(2).max(120),
  domain: z.string().trim().max(190).nullable(),
  contact: z.object({ name: z.string().max(120).optional(), phone: z.string().max(40).optional(), email: z.string().max(150).optional() }),
  notes: z.string().max(2000),
  web: z.boolean(),
  webPort: z.number().int().min(1024).max(65535).nullable(),
  caddy: z.enum(['managed', 'manual']),
}).partial()

/** A client database we couldn't use: say what to do instead of a raw 500. */
const dbErrorStatus = (e: any) => e?.statusCode ?? (e?.code === '42703' || e?.code === '42P01' ? 409 : 502)
function dbErrorMessage(e: any): string {
  if (e?.code === '42703' || e?.code === '42P01') return 'La base de este cliente todavía no tiene esta función: despliega la versión nueva primero (Servidor → Desplegar).'
  if (e?.statusCode) return e.message
  return `No se pudo conectar con la base del cliente: ${e?.message ?? e}`
}

const ACTIONS = ['restart', 'backup', 'caddy', 'archive', 'unarchive'] as const

export async function clientOpsRoutes(app: FastifyInstance, { config }: { config: Config }) {
  const { jobs } = services(config)

  const load = async (name: string, reply: FastifyReply): Promise<ClientRecord | null> => {
    const r = await readClient(config, name)
    if (!r) { reply.status(404).send({ error: 'No existe ese cliente' }); return null }
    return r
  }
  const startJob = (reply: FastifyReply, kind: string, title: string, client: string | null, steps: Step[]) => {
    try {
      const j = jobs.start({ kind, title, client, steps })
      return reply.status(202).send({ jobId: j.id })
    } catch (e: any) {
      return reply.status(e.statusCode ?? 500).send({ error: e.message, jobId: e.jobId })
    }
  }

  // Modules, AI and suspension: straight into the client's LICENSE_CONFIG (its backend picks it up within 15 s).
  app.patch<{ Params: { name: string } }>('/api/clients/:name/license', async (req, reply) => {
    const r = await load(req.params.name, reply); if (!r) return
    const body = licenseSchema.safeParse(req.body)
    if (!body.success) return reply.status(400).send({ error: 'Datos inválidos' })
    const entries = Object.entries(body.data).filter(([, v]) => v !== undefined)
    if (!entries.length) return reply.status(400).send({ error: 'Nada que cambiar' })
    if (!r.env.DATABASE_URL) return reply.status(400).send({ error: 'Este cliente no tiene DATABASE_URL en su .env' })
    try {
      const license = await withClientDb(r.env.DATABASE_URL, async (db) => {
        const sets = entries.map(([k], i) => `"${COLS[k]}" = $${i + 1}`).join(', ')
        const u = await db.query(`UPDATE "LICENSE_CONFIG" SET ${sets}, "UPDATED_AT" = now()`, entries.map(([, v]) => v))
        if (!u.rowCount) throw Object.assign(new Error('El cliente no tiene licencia: ¿se corrió el seed?'), { statusCode: 409 })
        return readLicense(db)
      })
      forgetMetrics(r.file.name)
      return { license }
    } catch (e) {
      return reply.status(dbErrorStatus(e)).send({ error: dbErrorMessage(e) })
    }
  })

  // FEL (Digifact): the .env holds the certifier data, the licence shows/hides «factura»; then restart.
  app.patch<{ Params: { name: string } }>('/api/clients/:name/fel', async (req, reply) => {
    const r = await load(req.params.name, reply); if (!r) return
    const body = felSchema.safeParse(req.body)
    if (!body.success) return reply.status(400).send({ error: 'Revisa los datos de FEL' })
    if (body.data.enabled && !body.data.fel) return reply.status(400).send({ error: 'Faltan los datos de FEL' })
    if (jobs.busy(r.file.name)) return reply.status(409).send({ error: 'Hay un trabajo en curso para este cliente' })
    if (!r.env.DATABASE_URL) return reply.status(400).send({ error: 'Este cliente no tiene DATABASE_URL en su .env' })
    const fel = body.data.fel
    let updates: Record<string, string | null> = { FEL_PROVIDER: 'none' }
    if (body.data.enabled && fel) {
      const nits = fel.emisores.map(e => cleanNit(e.nit))
      if (new Set(nits).size !== nits.length) return reply.status(400).send({ error: 'Hay un NIT repetido entre los emisores' })
      const unknown = (fel.branches ?? []).find(b => b.felNit && !nits.includes(cleanNit(b.felNit)))
      if (unknown) return reply.status(400).send({ error: `Una sucursal usa el NIT ${unknown.felNit}, que no está entre los emisores` })
      try { updates = felEnvMulti(config, fel, r.env) } catch (e: any) { return reply.status(e?.statusCode ?? 400).send({ error: e.message }) }
    }
    try {
      await withClientDb(r.env.DATABASE_URL, async (db) => {
        if (body.data.enabled && fel?.branches?.length) {
          const main = cleanNit(fel.emisores[0]!.nit)
          for (const b of fel.branches) {
            // the main emisor is stored as empty, so changing its NIT later moves those branches along
            const nit = b.felNit && cleanNit(b.felNit) !== main ? cleanNit(b.felNit) : null
            await db.query('UPDATE "BRANCHES" SET "FEL_NIT" = $1, "FEL_ESTABLISHMENT_CODE" = $2 WHERE "ID" = $3', [nit, b.felEstablishmentCode || null, b.id])
          }
        }
        await db.query('UPDATE "LICENSE_CONFIG" SET "FEL_ENABLED" = $1, "UPDATED_AT" = now()', [body.data.enabled])
      })
    } catch (e: any) {
      if (e?.code === '42703') return reply.status(409).send({ error: 'La base de este cliente aún no tiene la columna de NIT por sucursal: primero «Actualizar todos» con la versión nueva' })
      return reply.status(dbErrorStatus(e)).send({ error: dbErrorMessage(e) })
    }
    // turning FEL off keeps the client's data in the .env (only the provider goes to none)
    await patchClientEnv(r, updates)
    forgetMetrics(r.file.name)
    return startJob(reply, 'restart', `FEL de ${r.file.displayName}: reinicio`, r.file.name, restartSteps(config, r))
  })

  // Tries a Digifact user (login + NIT lookup in the SAT). Blank password = the one saved for that NIT.
  app.post<{ Params: { name: string } }>('/api/clients/:name/fel/check', async (req, reply) => {
    const r = await load(req.params.name, reply); if (!r) return
    const body = felCheckSchema.safeParse(req.body)
    if (!body.success) return reply.status(400).send({ error: 'Pon el NIT y el usuario' })
    const nit = cleanNit(body.data.nit)
    const password = body.data.password || readEmisores(r.env).find(e => e.nit === nit)?.password || ''
    if (!password) return reply.status(400).send({ error: 'Pon la contraseña' })
    return checkDigifact(body.data.env, nit, body.data.user, password)
  })

  // Ficha: name, contact, notes, domain… (also how an older client gets its cliente.json).
  app.patch<{ Params: { name: string } }>('/api/clients/:name/profile', async (req, reply) => {
    const r = await load(req.params.name, reply); if (!r) return
    const body = profileSchema.safeParse(req.body)
    if (!body.success) return reply.status(400).send({ error: 'Datos inválidos' })
    const next = { ...r.file, ...body.data }
    // the web port must be free: not this client's API, not any other client's ports or pm2 process
    if (next.web) {
      if (!next.webPort) return reply.status(400).send({ error: 'Con página web hace falta su puerto' })
      const taken = await takenPorts(config, r.file.name)
      if (next.webPort === next.apiPort || taken.has(next.webPort)) return reply.status(400).send({ error: `El puerto ${next.webPort} ya lo usa otro proceso` })
    } else next.webPort = null
    if (body.data.domain !== undefined) {
      const d = body.data.domain ? normalizeDomain(body.data.domain) : null
      if (body.data.domain && !d) return reply.status(400).send({ error: 'Dominio inválido' })
      if (d !== r.file.domain && next.caddy === 'managed') next.caddyPending = true
      next.domain = d
    }
    await writeClientFile(config, next)
    forgetMetrics(r.file.name)
    return { client: next }
  })

  app.post<{ Params: { name: string; action: string } }>('/api/clients/:name/actions/:action', async (req, reply) => {
    const r = await load(req.params.name, reply); if (!r) return
    const a = req.params.action as (typeof ACTIONS)[number]
    if (!ACTIONS.includes(a)) return reply.status(404).send({ error: 'Acción desconocida' })
    if (a !== 'unarchive' && r.file.archived && a !== 'backup') return reply.status(400).send({ error: 'El cliente está archivado' })
    if (a === 'archive' || a === 'unarchive') {
      if (r.inferred) await writeClientFile(config, r.file) // freeze the inferred ficha first
    }
    const n = r.file.displayName
    const map = {
      restart: () => startJob(reply, 'restart', `Reiniciar ${n}`, r.file.name, restartSteps(config, r)),
      backup: () => startJob(reply, 'backup', `Respaldar ${n}`, r.file.name, backupSteps(config, r)),
      caddy: () => startJob(reply, 'caddy', `Dominio de ${n} en Caddy`, r.file.name, caddySteps(config, r)),
      archive: () => startJob(reply, 'archive', `Archivar ${n}`, r.file.name, archiveSteps(config, r)),
      unarchive: () => startJob(reply, 'unarchive', `Reactivar ${n}`, r.file.name, unarchiveSteps(config, r)),
    }
    return map[a]()
  })

  // Tail of the pm2 logs (error or out).
  app.get<{ Params: { name: string }; Querystring: { kind?: string; lines?: string } }>('/api/clients/:name/logs', async (req, reply) => {
    const r = await load(req.params.name, reply); if (!r) return
    const kind = req.query.kind === 'out' ? 'out' : 'error'
    const want = Math.min(Math.max(Number(req.query.lines) || 200, 10), 2000)
    const suffix = req.query.kind === 'web' ? '-web-error' : `-${kind}`
    const file = join(homedir(), '.pm2', 'logs', `${r.file.name}${suffix}.log`)
    if (!existsSync(file)) return { file, lines: [], missing: true }
    const size = (await stat(file)).size
    const len = Math.min(size, want * 400)
    const fh = await open(file, 'r')
    const buf = Buffer.alloc(len)
    await fh.read(buf, 0, len, size - len)
    await fh.close()
    return { file, lines: buf.toString('utf8').split('\n').slice(-want), missing: false }
  })

  app.get<{ Params: { name: string } }>('/api/clients/:name/backups', async (req) => ({ backups: await listBackups(config, req.params.name) }))
  app.get('/api/backups', async () => ({ backups: await listBackups(config) }))

  app.get<{ Params: { file: string } }>('/api/backups/:file', async (req, reply) => {
    if (!BACKUP_RE.test(req.params.file)) return reply.status(400).send({ error: 'Archivo inválido' })
    const p = join(config.backupsDir, req.params.file)
    if (!existsSync(p)) return reply.status(404).send({ error: 'No existe' })
    reply.header('content-type', 'application/gzip').header('content-disposition', `attachment; filename="${req.params.file}"`)
    return reply.send(createReadStream(p))
  })

  app.post('/api/deploy', async (req, reply) => {
    const acceptDataLoss = (req.body as { acceptDataLoss?: unknown } | null)?.acceptDataLoss === true
    return startJob(reply, 'deploy', `Desplegar versión nueva a todos${acceptDataLoss ? ' (aceptando avisos de Prisma)' : ''}`, null, deploySteps(config, { acceptDataLoss }))
  })
  app.post('/api/globals/propagate', async (_req, reply) => startJob(reply, 'propagate', 'Claves globales → todos los clientes', null, propagateSteps(config)))

  app.get('/api/globals', async () => ({
    anthropicKey: config.globals.anthropicKey ? `••••${config.globals.anthropicKey.slice(-4)}` : '',
    anthropicModel: config.globals.anthropicModel,
    anthropicAnalystModel: config.globals.anthropicAnalystModel,
    digifactUser: config.globals.digifactUser,
    digifactPassword: config.globals.digifactPassword ? '••••••' : '',
    serverIp: config.serverIp,
    root: config.root,
    mode: config.mode,
  }))
}
