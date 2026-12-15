import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { ArrowUpRight, GraduationCap, PlusCircle, Rocket, AlertTriangle, Mail, GitBranch, DatabaseBackup, ShieldAlert } from 'lucide-react'
import { usePoll } from '../lib/usePoll'
import { startJob } from '../lib/api'
import { since, dateTime } from '../lib/format'
import { SCHOOL_STATUS, type NiduOverview, type School } from '../lib/nidu'
import { Tile, IconBadge, Skeleton, ConfirmButton } from '../components/ui'

function StatusPill({ status }: { status: School['status'] }) {
  const s = SCHOOL_STATUS[status]
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold ring-1 ${s.pill}`}><span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />{s.label}</span>
}

const LAST_BACKUP: Record<string, { label: string; className: string }> = {
  ok: { label: 'correcto', className: 'text-emerald-700' },
  running: { label: 'en curso', className: 'text-sky-700' },
  failed: { label: 'con fallas', className: 'text-rose-700' },
  rolled_back: { label: 'con fallas', className: 'text-rose-700' },
}

/** The daily backup: when, where to, and how the last one went (Nidu's SECURITY.md, "Respaldos"). */
function BackupsTile({ backups, busy, onBackup }: { backups: NiduOverview['backups']; busy: boolean; onBackup: () => void }) {
  const last = backups.last
  const st = last ? LAST_BACKUP[last.status] : null
  return (
    <Tile hover={false} className="mt-5 flex flex-wrap items-center gap-4 p-5">
      <IconBadge icon={DatabaseBackup} tone={backups.offsiteMissing.length ? 'amber' : 'emerald'} />
      <div className="min-w-[14rem] flex-1">
        <h2 className="font-display text-[16px] font-bold">Respaldos</h2>
        <p className="text-[13px] text-ink-600">
          {backups.hour === null ? 'El respaldo diario está apagado (NIDU_BACKUP_HOUR=off).' : <>Cada día a las {backups.hour}:00, hora de Guatemala.</>}{' '}
          {backups.offsiteMissing.length ? 'Se guardan solo en este servidor.' : <>Se cifran y se copian a <span className="font-mono text-[12px]">{backups.remote}</span>.</>}
        </p>
        <p className="mt-0.5 text-[13px] text-ink-600">
          {last ? <>Último: {dateTime(last.startedAt)}{st && <>, <b className={st.className}>{st.label}</b></>} · <Link to={`/trabajos/${last.jobId}`} className="font-semibold text-ink-800 underline decoration-ink-900/20 underline-offset-2 hover:text-coral-600">ver el trabajo</Link></> : 'Todavía no se ha respaldado a todos los colegios.'}
        </p>
      </div>
      <button className="btn-soft" disabled={busy} onClick={onBackup}><DatabaseBackup className="h-4 w-4" />Respaldar ahora</button>
    </Tile>
  )
}

/** Nidu's schools: separate from the DENGO clients, with their own deploy. */
export default function Schools() {
  const { data, loading } = usePoll<NiduOverview>('/api/nidu', 15000)
  const nav = useNavigate()
  const [busy, setBusy] = useState(false)
  const [backingUp, setBackingUp] = useState(false)

  const backupNow = async () => {
    setBackingUp(true)
    try { const { jobId } = await startJob('/api/nidu/backup'); toast.success('Respaldo en marcha'); nav(`/trabajos/${jobId}`) }
    catch (e) { toast.error((e as Error).message) } finally { setBackingUp(false) }
  }

  const deploy = async () => {
    setBusy(true)
    try { const { jobId } = await startJob('/api/nidu/deploy'); toast.success('Despliegue en marcha'); nav(`/trabajos/${jobId}`) }
    catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <div className="mx-auto max-w-[1180px]">
      <header className="mb-7 flex flex-wrap items-center gap-4">
        <IconBadge icon={GraduationCap} tone="teal" size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="h-display text-[32px] leading-none">Colegios</h1>
          <p className="mt-1.5 text-[14px] text-ink-600">
            Nidu, la plataforma escolar. Cada colegio tiene su base, su proceso y su dominio{data ? <> en <b className="font-mono text-[13px]">&lt;código&gt;.{data.domain}</b> o el suyo propio</> : null}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ConfirmButton className="btn-soft" busy={busy} confirm="¿Desplegar la última versión de Nidu? Respalda y migra cada colegio por separado." onConfirm={() => void deploy()}>
            <Rocket className="h-4 w-4" />Desplegar Nidu
          </ConfirmButton>
          <Link to="/colegios/nuevo" className="btn-primary"><PlusCircle className="h-4 w-4" />Nuevo colegio</Link>
        </div>
      </header>

      {data && (!data.hasRepo || !data.hasSmtp || !data.release || data.backups.offsiteMissing.length > 0) && (
        <Tile hover={false} className="mb-5 flex flex-col gap-2 p-5 ring-1 ring-amber-300/50">
          {!data.hasRepo && <p className="flex items-start gap-2 text-[14px] text-amber-800"><GitBranch className="mt-0.5 h-4 w-4 shrink-0" /><span>Falta <b className="font-mono">NIDU_REPO</b> en el .env del panel: sin él no se puede desplegar.</span></p>}
          {!data.release && <p className="flex items-start gap-2 text-[14px] text-amber-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />Nidu todavía no está desplegado en este servidor. Despliégalo antes de dar de alta un colegio.</p>}
          {!data.hasSmtp && <p className="flex items-start gap-2 text-[14px] text-amber-800"><Mail className="mt-0.5 h-4 w-4 shrink-0" /><span>Sin <b className="font-mono">NIDU_SMTP_URL</b> y <b className="font-mono">NIDU_MAIL_FROM</b>: los colegios no envían correos (códigos de ingreso, avisos).</span></p>}
          {data.backups.offsiteMissing.length > 0 && <p className="flex items-start gap-2 text-[14px] text-amber-800"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" /><span>Los respaldos quedan solo en este servidor: si el disco falla, se pierden. Falta {data.backups.offsiteMissing.map((m, i) => <span key={m}>{i ? ' y ' : ''}<b className="font-mono">{m}</b></span>)} en el .env del panel.</span></p>}
        </Tile>
      )}

      {loading && !data ? <Skeleton className="h-64" /> : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data?.schools.map((s, i) => (
            <Tile key={s.code} as="button" delay={0.04 * i} onClick={() => nav(`/colegios/${s.code}`)} className="group flex flex-col gap-3 p-5 text-left">
              <div className="flex items-start justify-between gap-3">
                <h3 className="h-display flex min-w-0 items-center gap-1.5 text-[20px] leading-tight"><span className="truncate">{s.name}</span><ArrowUpRight className="h-4 w-4 shrink-0 text-coral-500 opacity-0 transition group-hover:opacity-100" aria-hidden /></h3>
                <StatusPill status={s.status} />
              </div>
              <p className="truncate font-mono text-[13px] text-ink-600">{s.host}</p>
              <div className="grid grid-cols-3 gap-2 border-t border-ink-900/[0.06] pt-3 text-[12px] text-ink-600">
                <span>Puerto <b className="tabular text-ink-900">{s.port}</b></span>
                <span>Versión <b className="font-mono text-ink-900">{s.release?.slice(0, 7) ?? '—'}</b></span>
                <span className="truncate">Alta {since(s.createdAt)}</span>
              </div>
              {s.caddyPending && <p className="text-[12px] font-semibold text-amber-700">Dominio pendiente: el DNS aún no apuntaba aquí</p>}
            </Tile>
          ))}
          {data && data.schools.length === 0 && (
            <Tile hover={false} className="p-8 text-center sm:col-span-2 lg:col-span-3">
              <p className="text-[15px] text-ink-700">Todavía no hay colegios.</p>
              <p className="mt-1 text-[13px] text-ink-500">Despliega Nidu y luego da de alta el primero: base, dirección, proceso y dominio en un solo paso.</p>
            </Tile>
          )}
        </div>
      )}
      {data && data.schools.some((s) => !s.archived) && <BackupsTile backups={data.backups} busy={backingUp} onBackup={() => void backupNow()} />}
      {data && (
        <p className="mt-5 flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-ink-500">
          {data.release && <span>Versión para colegios nuevos: <span className="font-mono">{data.release.slice(0, 7)}</span></span>}
          {data.capacity && <span>PostgreSQL: {data.capacity.connections.used} de {data.capacity.connections.max} conexiones en uso · {data.capacity.freeMb} MB de RAM libres</span>}
        </p>
      )}
      {data?.capacity && !data.capacity.ok && <p className="mt-2 text-[13px] font-semibold text-rose-600">{data.capacity.reason}</p>}
    </div>
  )
}
