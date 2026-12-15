import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { ArrowLeft, ExternalLink, RotateCw, DatabaseBackup, Globe, Archive, ArchiveRestore, ShieldCheck, KeyRound, CheckCircle2, XCircle, Sparkles, Smartphone, LockKeyhole } from 'lucide-react'
import { startJob } from '../lib/api'
import { usePoll } from '../lib/usePoll'
import { bytes, duration, dateTime } from '../lib/format'
import { SCHOOL_STATUS, type SchoolDetail } from '../lib/nidu'
import { Tile, IconBadge, Skeleton, ConfirmButton, Spinner } from '../components/ui'
import JobView from '../components/JobView'

/** One school: its state, its .env (secrets masked) and the operations, each as a job with its log. */
export default function SchoolPage() {
  const { code } = useParams()
  const { data: s, loading, error } = usePoll<SchoolDetail>(`/api/nidu/schools/${code}`, 20000)
  const [job, setJob] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [email, setEmail] = useState('')

  const run = async (op: string, json?: unknown) => {
    setBusy(op)
    try { const { jobId } = await startJob(`/api/nidu/schools/${code}/${op}`, json); setJob(jobId); window.scrollTo({ top: 0, behavior: 'smooth' }) }
    catch (e) { toast.error((e as Error).message) } finally { setBusy(null) }
  }

  if (loading && !s) return <Skeleton className="mx-auto h-80 max-w-[1100px]" />
  if (error || !s) return <p className="text-rose-600">{error ?? 'No existe ese colegio'}</p>
  const st = SCHOOL_STATUS[s.status]

  return (
    <div className="mx-auto max-w-[1100px]">
      <Link to="/colegios" className="mb-4 inline-flex items-center gap-1.5 text-[14px] font-semibold text-ink-600 hover:text-ink-900"><ArrowLeft className="h-4 w-4" />Colegios</Link>
      <header className="mb-6 flex flex-wrap items-center gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="h-display text-[32px] leading-none">{s.name}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-3 text-[14px] text-ink-600">
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold ring-1 ${st.pill}`}><span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} />{st.label}</span>
            <a href={`https://${s.host}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-[13px] hover:text-coral-600">{s.host}<ExternalLink className="h-3.5 w-3.5" /></a>
          </p>
        </div>
      </header>

      {job && <div className="mb-6"><JobView id={job} compact /></div>}

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <Tile hover={false} className="p-6">
          <h2 className="mb-4 font-display text-[18px] font-bold">Estado</h2>
          <dl className="grid gap-x-6 gap-y-3 text-[14px] sm:grid-cols-2">
            <div><dt className="text-ink-500">Código</dt><dd className="font-mono">{s.code}</dd></div>
            <div><dt className="text-ink-500">Puerto</dt><dd className="font-mono">{s.port}</dd></div>
            <div><dt className="text-ink-500">Versión de Nidu</dt><dd className="font-mono">{s.release?.slice(0, 7) ?? '—'}</dd></div>
            <div><dt className="text-ink-500">Alta</dt><dd>{dateTime(s.createdAt)}</dd></div>
            <div><dt className="text-ink-500">Dirección</dt><dd className="truncate">{s.directorEmail}</dd></div>
            <div><dt className="text-ink-500">Proceso</dt><dd>{s.proc ? `${s.proc.status}, ${bytes(s.proc.memory)}, ${duration(s.proc.uptimeMs)} · ${s.proc.restarts} reinicios` : 'sin proceso'}</dd></div>
            <div className="sm:col-span-2"><dt className="text-ink-500">DNS</dt><dd className="flex items-center gap-1.5">
              {s.dns.ok ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <XCircle className="h-4 w-4 text-rose-600" />}
              <span className="font-mono text-[13px]">{s.dns.host} → {s.dns.addresses.join(', ') || 'sin registro'}</span>
            </dd></div>
          </dl>
          <h3 className="mb-2 mt-6 font-display text-[16px] font-bold">.env</h3>
          <pre className="well overflow-x-auto p-4 font-mono text-[12px] leading-relaxed text-ink-800">{Object.entries(s.env).map(([k, v]) => `${k}=${v}`).join('\n')}</pre>
        </Tile>

        <div className="flex flex-col gap-4">
          <Tile hover={false} className="flex flex-col gap-2 p-5">
            <h2 className="mb-1 font-display text-[16px] font-bold">Operaciones</h2>
            {!s.archived && <button className="btn-soft justify-start" disabled={!!busy} onClick={() => void run('restart')}>{busy === 'restart' ? <Spinner /> : <RotateCw className="h-4 w-4" />}Reiniciar</button>}
            <button className="btn-soft justify-start" disabled={!!busy} onClick={() => void run('backup')}>{busy === 'backup' ? <Spinner /> : <DatabaseBackup className="h-4 w-4" />}Respaldar base y archivos</button>
            {!s.archived && (s.caddyPending || !s.dns.ok) && <button className="btn-soft justify-start" disabled={!!busy} onClick={() => void run('caddy')}><Globe className="h-4 w-4" />Aplicar el dominio en Caddy</button>}
            {s.code.startsWith('demo') && !s.archived ? (
              <ConfirmButton className="btn-soft justify-start" busy={busy === 'demo'} confirm="¿Cargar los datos de demostración? Crea cuentas, estudiantes, notas y listas de un colegio ficticio. Solo funciona mientras el colegio no tenga estudiantes." onConfirm={() => void run('demo')}><Sparkles className="h-4 w-4" />Cargar datos de demostración</ConfirmButton>
            ) : null}
            <ConfirmButton className="btn-soft justify-start" busy={busy === 'purge-audit'} confirm="¿Borrar de la bitácora las lecturas de más de 2 años? Los cambios se conservan." onConfirm={() => void run('purge-audit')}><ShieldCheck className="h-4 w-4" />Limpiar lecturas viejas de la bitácora</ConfirmButton>
            {s.archived
              ? <button className="btn-soft justify-start" disabled={!!busy} onClick={() => void run('unarchive')}><ArchiveRestore className="h-4 w-4" />Reactivar</button>
              : <ConfirmButton className="btn-soft justify-start text-rose-700" busy={busy === 'archive'} confirm="¿Archivar el colegio? Se respalda, se detiene y se quita el dominio. No se borra nada." onConfirm={() => void run('archive')}><Archive className="h-4 w-4" />Archivar</ConfirmButton>}
          </Tile>
          <Tile hover={false} className="p-5">
            <h2 className="mb-1 flex items-center gap-2 font-display text-[16px] font-bold"><IconBadge icon={KeyRound} tone="amber" size="sm" />No puede entrar</h2>
            <p className="mb-3 text-[13px] text-ink-600">Para alguien del personal, también de dirección. Si perdió el teléfono, restablece su autenticador. Si olvidó la contraseña, dale una temporal; con ella también configura de nuevo la app. Sus sesiones se cierran.</p>
            <input className="input mb-3" type="email" placeholder="correo@colegio.edu.gt" aria-label="Correo de la cuenta" value={email} onChange={(e) => setEmail(e.target.value)} />
            <div className="flex flex-col gap-2">
              <button className="btn-soft justify-start" disabled={!email.includes('@') || !!busy} onClick={() => void run('reset-totp', { email })}>{busy === 'reset-totp' ? <Spinner /> : <Smartphone className="h-4 w-4" />}Restablecer el autenticador</button>
              <ConfirmButton className="btn-soft justify-start" disabled={!email.includes('@') || !!busy} busy={busy === 'reset-access'} confirm={`¿Dar una contraseña temporal nueva a ${email}? Su contraseña actual deja de servir y configura de nuevo su app autenticadora.`} onConfirm={() => void run('reset-access', { email })}><LockKeyhole className="h-4 w-4" />Contraseña temporal nueva</ConfirmButton>
            </div>
          </Tile>
        </div>
      </div>
    </div>
  )
}
