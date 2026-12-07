import type { FastifyInstance } from 'fastify'
import { mkdir, writeFile, readdir, readFile, stat } from 'node:fs/promises'
import { existsSync, writeFileSync } from 'node:fs'
import { join, basename, extname } from 'node:path'
import AdmZip from 'adm-zip'
import { randomBytes } from 'node:crypto'
import type { Config } from '../config.js'
import { services } from '../lib/services.js'
import { readClient } from '../lib/registry.js'
import { withClientDb } from '../lib/clientdb.js'
import { buildTemplate, validateTemplate } from '../../../dengo-backend/scripts/plantilla-spec.js'
import { parseDump, isPhppos, convertPhppos } from '../../../dengo-backend/scripts/phppos.js'
import { backupClient } from '../jobs/ops.js'
import type { Step } from '../jobs/engine.js'

const LOYVERSE_FIELDS = ['items', 'inventory', 'customers', 'suppliers', 'employees'] as const
// Old batches are YYYYMMDD-HHMMSS; new ones add a random suffix so two uploads in one second never collide.
export const BATCH_RE = /^\d{8}-\d{6}(-[a-f0-9]{4})?$/
export const batchStamp = () =>
  `${new Date(Date.now() - 6 * 3600_000).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')}-${randomBytes(2).toString('hex')}`

interface BatchMeta {
  batch: string
  format: 'dengo' | 'loyverse' | 'avances'
  files: Record<string, string>
  images: number
  imageNotes?: string[]
  branch?: string
  /** avances: what the backup holds (shown before importing) */
  stats?: Record<string, number | string>
  createdAt: string
  lastRun?: { dry: boolean; ok: boolean; at: string; summary?: unknown }
}

/** Backend scripts load src/config.ts, which requires the client's JWT_SECRET (on the server the shared backend has no .env of its own). */
const scriptEnv = (env: Record<string, string>) => ({ DATABASE_URL: env.DATABASE_URL ?? '', JWT_SECRET: env.JWT_SECRET ?? '', NODE_ENV: 'production' })

const ZIP_LIMITS = { perFile: 25 * 1024 * 1024, total: 600 * 1024 * 1024, files: 8000 }

/**
 * Only image files, flattened to their base name (no paths from the zip ever reach the disk).
 * Sizes are checked from the zip's header before anything is unpacked (zip bombs), and a name
 * already taken (same photo in two folders) keeps the first one instead of silently replacing it.
 */
export function extractImages(zipBuf: Buffer, dir: string) {
  const zip = new AdmZip(zipBuf)
  const out = { saved: 0, duplicates: 0, tooBig: 0, skipped: 0, truncated: false }
  const seen = new Set<string>()
  let total = 0
  for (const e of zip.getEntries()) {
    if (e.isDirectory) continue
    const name = basename(e.entryName.replace(/\\/g, '/'))
    if (!/^[\w .-]{1,120}\.(jpe?g|png|webp)$/i.test(name) || name.startsWith('.') || name.includes('..')) { out.skipped++; continue }
    const size = e.header.size
    if (size > ZIP_LIMITS.perFile) { out.tooBig++; continue }
    if (total + size > ZIP_LIMITS.total || out.saved >= ZIP_LIMITS.files) { out.truncated = true; break }
    const key = name.toLowerCase()
    if (seen.has(key)) { out.duplicates++; continue }
    seen.add(key)
    writeFileSync(join(dir, name), e.getData())
    total += size
    out.saved++
  }
  return out
}

export async function migrationRoutes(app: FastifyInstance, { config }: { config: Config }) {
  const { jobs } = services(config)

  app.get('/api/template.xlsx', async (_req, reply) => {
    reply.header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', 'attachment; filename="Plantilla-DENGO.xlsx"')
    return reply.send(buildTemplate())
  })

  const branchesOf = async (url: string) => withClientDb(url, async db => (await db.query('SELECT "CODE" code, "NAME" name FROM "BRANCHES" ORDER BY "CREATED_AT"')).rows as { code: string; name: string }[])

  // The client's real branches (its database, not cliente.json): an import goes into one of them.
  app.get<{ Params: { name: string } }>('/api/clients/:name/branches', async (req, reply) => {
    const r = await readClient(config, req.params.name)
    if (!r) return reply.status(404).send({ error: 'No existe ese cliente' })
    try { return { branches: await branchesOf(r.env.DATABASE_URL!) } } catch (e: any) { return reply.status(502).send({ error: `No se pudo leer la base del cliente: ${e.message}` }) }
  })

  // Upload: plantilla DENGO (file + optional images zip) or the Loyverse exports.
  app.post<{ Params: { name: string } }>('/api/clients/:name/migrations', async (req, reply) => {
    const r = await readClient(config, req.params.name)
    if (!r) return reply.status(404).send({ error: 'No existe ese cliente' })
    const batch = batchStamp()
    const dir = join(r.dir, 'migracion', batch)
    await mkdir(join(dir, 'fotos'), { recursive: true })
    const meta: BatchMeta = { batch, format: 'dengo', files: {}, images: 0, createdAt: new Date().toISOString() }
    let newBranch = false
    for await (const part of req.parts()) {
      if (part.type === 'field') {
        if (part.fieldname === 'format' && (part.value === 'loyverse' || part.value === 'dengo' || part.value === 'avances')) meta.format = part.value
        if (part.fieldname === 'branch') meta.branch = String(part.value).trim().slice(0, 150)
        if (part.fieldname === 'newBranch') newBranch = part.value === 'true'
        continue
      }
      const buf = await part.toBuffer()
      const ext = extname(part.filename).toLowerCase()
      if (part.fieldname === 'sql') {
        if (ext !== '.sql') return reply.status(400).send({ error: 'El respaldo de Avances es un archivo .sql' })
        await writeFile(join(dir, 'respaldo.sql'), buf)
        meta.files.sql = 'respaldo.sql'
        continue
      }
      if (part.fieldname === 'images') {
        if (ext !== '.zip') return reply.status(400).send({ error: 'Las fotos van en un archivo .zip' })
        const x = extractImages(buf, join(dir, 'fotos'))
        meta.images = x.saved
        meta.imageNotes = [
          x.duplicates && `${x.duplicates} fotos con nombre repetido (se usó la primera)`,
          x.tooBig && `${x.tooBig} fotos de más de 25 MB omitidas`,
          x.truncated && 'el zip pasa de 600 MB: se cargó solo una parte',
        ].filter(Boolean) as string[]
        continue
      }
      if (!['.xlsx', '.xls', '.csv'].includes(ext)) return reply.status(400).send({ error: `«${part.filename}» no es Excel` })
      const key = part.fieldname === 'file' ? 'plantilla' : part.fieldname
      if (key !== 'plantilla' && !LOYVERSE_FIELDS.includes(key as any)) continue
      const fname = `${key}${ext}`
      await writeFile(join(dir, fname), buf)
      meta.files[key] = fname
    }
    if (meta.format === 'dengo' && !meta.files.plantilla) return reply.status(400).send({ error: 'Falta el archivo de la plantilla' })
    if (meta.format === 'avances') {
      if (!meta.files.sql) return reply.status(400).send({ error: 'Falta el respaldo .sql de Avances' })
      const code = (meta.branch ?? '').toUpperCase()
      if (!/^[A-Z0-9_-]{1,20}$/.test(code)) return reply.status(400).send({ error: 'Escribe el código de la sucursal (letras y números, sin espacios; ej. JYM)' })
      meta.branch = code
      // Import into a branch the client already has, unless a new one was asked for explicitly:
      // a typo here used to create a second branch holding all the stock and sales.
      const existing = await branchesOf(r.env.DATABASE_URL!).catch(() => null)
      if (existing && !newBranch && !existing.some(b => b.code.toUpperCase() === code)) {
        return reply.status(400).send({ error: `El cliente no tiene la sucursal ${code}. Elige una de las suyas (${existing.map(b => b.code).join(', ') || 'ninguna'}) o marca «Sucursal nueva».` })
      }
      // Avances = PHP Point of Sale: its backup becomes the DENGO template + the delivery notes,
      // and its sales history is loaded after the catalogue (import-phppos-sales.ts).
      let conv
      try {
        const dump = parseDump(await readFile(join(dir, 'respaldo.sql')))
        if (!isPhppos(dump)) return reply.status(400).send({ error: 'No parece un respaldo de Avances (PHP Point of Sale): no trae tablas phppos_' })
        conv = convertPhppos(dump, { branch: code, sourceName: basename(String(meta.files.sql)) })
      } catch (e: any) {
        return reply.status(400).send({ error: `No se pudo leer el respaldo: ${e.message}` })
      }
      await writeFile(join(dir, 'plantilla.xlsx'), conv.xlsx)
      await writeFile(join(dir, 'notas-migracion.md'), conv.notes)
      if (conv.logo) await writeFile(join(dir, 'logo.png'), conv.logo)
      if (conv.files.length) {
        await mkdir(join(dir, 'archivos'), { recursive: true })
        for (const f of conv.files) await writeFile(join(dir, 'archivos', f.name), f.data)
      }
      meta.files.plantilla = 'plantilla.xlsx'
      meta.files.notas = 'notas-migracion.md'
      meta.stats = conv.stats
    }
    if (meta.format === 'loyverse') {
      if (!Object.keys(meta.files).length) return reply.status(400).send({ error: 'Sube al menos un archivo de Loyverse' })
      if ((meta.files.items || meta.files.employees) && !meta.branch) return reply.status(400).send({ error: 'Loyverse necesita el nombre de la sucursal de estos archivos' })
      if (meta.files.inventory && !meta.files.items) return reply.status(400).send({ error: 'El inventario de Loyverse necesita también el archivo de artículos' })
    }
    await writeFile(join(dir, 'lote.json'), JSON.stringify(meta, null, 2))
    let validation = null
    if (meta.format === 'dengo' || meta.format === 'avances') {
      const branches = await branchesOf(r.env.DATABASE_URL!).catch(() => [])
      const { data: _d, ...v } = validateTemplate(await readFile(join(dir, meta.files.plantilla!)), { branchCodes: branches.map(b => b.code), branchNames: branches.map(b => b.name) })
      validation = v
    }
    return { batch, meta, validation }
  })

  app.get<{ Params: { name: string } }>('/api/clients/:name/migrations', async (req, reply) => {
    const r = await readClient(config, req.params.name)
    if (!r) return reply.status(404).send({ error: 'No existe ese cliente' })
    const base = join(r.dir, 'migracion')
    if (!existsSync(base)) return { batches: [] }
    const out: BatchMeta[] = []
    for (const b of (await readdir(base)).filter(b => BATCH_RE.test(b)).sort().reverse()) {
      try { out.push(JSON.parse(await readFile(join(base, b, 'lote.json'), 'utf8'))) } catch { /* incomplete upload */ }
    }
    return { batches: out }
  })

  // Run a batch: dry (review, writes nothing) or real (back up first).
  app.post<{ Params: { name: string; batch: string } }>('/api/clients/:name/migrations/:batch/run', async (req, reply) => {
    const r = await readClient(config, req.params.name)
    if (!r) return reply.status(404).send({ error: 'No existe ese cliente' })
    if (!BATCH_RE.test(req.params.batch)) return reply.status(400).send({ error: 'Lote inválido' })
    const dir = join(r.dir, 'migracion', req.params.batch)
    const metaPath = join(dir, 'lote.json')
    if (!existsSync(metaPath)) return reply.status(404).send({ error: 'No existe ese lote' })
    const meta = JSON.parse(await readFile(metaPath, 'utf8')) as BatchMeta
    const dry = (req.body as { dry?: unknown } | null)?.dry !== false
    const backend = join(config.appDir, 'dengo-backend')
    const hasImages = meta.images > 0 && existsSync(join(dir, 'fotos'))

    const args = meta.format !== 'loyverse'
      ? ['tsx', 'scripts/import-plantilla.ts', `--file=${join(dir, meta.files.plantilla!)}`, ...(hasImages ? [`--images=${join(dir, 'fotos')}`] : [])]
      : ['tsx', 'scripts/import-loyverse.ts', ...(meta.branch ? [`--branch=${meta.branch}`] : []),
        ...LOYVERSE_FIELDS.filter(f => meta.files[f]).map(f => `--${f}=${join(dir, meta.files[f]!)}`)]
    if (dry) args.push('--dry-run')

    const steps: Step[] = [
      ...(dry ? [] : [{ id: 'backup', title: 'Respaldo antes de importar', run: async (ctx: any) => { await backupClient(config, ctx, r, 'migracion') } } as Step]),
      {
        id: 'import', title: dry ? 'Revisar sin escribir (dry-run)' : 'Importar al sistema',
        run: async (ctx) => {
          const creds: string[] = []
          let resumen: any = null
          let inCreds = false
          const res = await ctx.sh('npx', args, {
            cwd: backend, env: scriptEnv(r.env),
            // temporary passwords and the machine summary never reach the saved log
            filter: (l) => {
              if (l.startsWith('@@RESUMEN ')) { try { resumen = JSON.parse(l.slice(10)) } catch { /* ignore */ } return null }
              if (/Contraseñas temporales|Credenciales temporales/.test(l)) { inCreds = true; return '🔑 Contraseñas temporales: se muestran al terminar (no se guardan)' }
              if (inCreds && /→/.test(l)) { creds.push(l.trim()); return null }
              inCreds = false
              return l
            },
          })
          if (creds.length) ctx.result.credentials = creds
          if (resumen) ctx.result.summary = resumen.summary ?? resumen
          meta.lastRun = { dry, ok: res.code === 0, at: new Date().toISOString(), summary: resumen?.summary }
          await writeFile(metaPath, JSON.stringify(meta, null, 2))
          if (res.code === 2) throw new Error('La plantilla tiene errores: corrígelos y vuelve a subirla')
          if (res.code !== 0) throw new Error('La importación falló (revisa el log)')
        },
      },
      // Avances: the sales history goes after the catalogue, linked to its products by SKU.
      ...(meta.format === 'avances' && meta.files.sql ? [{
        id: 'history', title: dry ? 'Revisar el historial de ventas' : 'Cargar el historial de ventas',
        run: async (ctx: any) => {
          let resumen: any = null
          const res = await ctx.sh('npx', ['tsx', 'scripts/import-phppos-sales.ts', `--sql=${join(dir, meta.files.sql!)}`, `--branch=${meta.branch}`, ...(dry ? ['--dry-run'] : [])], {
            cwd: backend, env: scriptEnv(r.env),
            filter: (l: string) => {
              if (l.startsWith('@@RESUMEN ')) { try { resumen = JSON.parse(l.slice(10)) } catch { /* ignore */ } return null }
              return l
            },
          })
          if (resumen?.summary) {
            ctx.result.summary = { ...(ctx.result.summary ?? {}), ...resumen.summary }
            meta.lastRun = { dry, ok: res.code === 0, at: new Date().toISOString(), summary: ctx.result.summary }
            await writeFile(metaPath, JSON.stringify(meta, null, 2))
          }
          if (res.code !== 0) throw new Error('El historial de ventas no se pudo cargar (revisa el log)')
        },
      } as Step] : []),
    ]
    try {
      const j = jobs.start({ kind: dry ? 'migration-dry' : 'migration', title: `${dry ? 'Revisar' : 'Importar'} datos de ${r.file.displayName}`, client: r.file.name, steps })
      return reply.status(202).send({ jobId: j.id })
    } catch (e: any) {
      return reply.status(e.statusCode ?? 500).send({ error: e.message })
    }
  })

  // The delivery notes of an Avances batch: what was corrected and what the client must review.
  app.get<{ Params: { name: string; batch: string } }>('/api/clients/:name/migrations/:batch/notas', async (req, reply) => {
    const r = await readClient(config, req.params.name)
    if (!r || !BATCH_RE.test(req.params.batch)) return reply.status(404).send({ error: 'No existe' })
    const p = join(r.dir, 'migracion', req.params.batch, 'notas-migracion.md')
    if (!existsSync(p)) return reply.status(404).send({ error: 'Este lote no tiene notas de migración' })
    reply.header('content-type', 'text/markdown; charset=utf-8')
      .header('content-disposition', `attachment; filename="Notas-migracion-${r.file.name}-${req.params.batch}.md"`)
    return reply.send(await readFile(p, 'utf8'))
  })

  app.get<{ Params: { name: string; batch: string } }>('/api/clients/:name/migrations/:batch', async (req, reply) => {
    const r = await readClient(config, req.params.name)
    if (!r || !BATCH_RE.test(req.params.batch)) return reply.status(404).send({ error: 'No existe' })
    const p = join(r.dir, 'migracion', req.params.batch, 'lote.json')
    if (!existsSync(p)) return reply.status(404).send({ error: 'No existe ese lote' })
    const meta = JSON.parse(await readFile(p, 'utf8')) as BatchMeta
    const size = meta.files.plantilla ? (await stat(join(r.dir, 'migracion', req.params.batch, meta.files.plantilla))).size : 0
    return { meta, size }
  })
}
