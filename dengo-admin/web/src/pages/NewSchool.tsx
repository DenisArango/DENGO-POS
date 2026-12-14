import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { GraduationCap, Globe, Palette, UserRound, Search } from 'lucide-react'
import { api, type ApiError } from '../lib/api'
import { usePoll } from '../lib/usePoll'
import { suggestCode, type NiduOverview } from '../lib/nidu'
import { Tile, IconBadge, Field, Toggle, Spinner } from '../components/ui'

interface Plan { code: string; host: string; port: number; db: string; owner: string; app: string; release: string | null }
type Issue = { path: string; message: string }

/** Alta of a school: one form, a preview of what it will get, then the job with undo. */
export default function NewSchool() {
  const nav = useNavigate()
  const overview = usePoll<NiduOverview>('/api/nidu', 0)
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [codeTouched, setCodeTouched] = useState(false)
  const [customHost, setCustomHost] = useState('')
  const [primaryColor, setPrimary] = useState('#1d3a8a')
  const [secondaryColor, setSecondary] = useState('#f2b705')
  const [director, setDirector] = useState({ name: '', email: '' })
  const [applyCaddy, setApplyCaddy] = useState(true)
  const [plan, setPlan] = useState<Plan | null>(null)
  const [issues, setIssues] = useState<Issue[]>([])
  const [busy, setBusy] = useState<'plan' | 'create' | null>(null)

  useEffect(() => { if (!codeTouched) setCode(suggestCode(name)) }, [name, codeTouched])
  useEffect(() => setPlan(null), [name, code, customHost, primaryColor, secondaryColor, director])

  const payload = () => ({ code, name, customHost, primaryColor, secondaryColor, director, applyCaddy })
  const issue = (path: string) => issues.find((i) => i.path === path)?.message

  const review = async () => {
    setBusy('plan'); setIssues([])
    try { setPlan(await api<Plan>('/api/nidu/plan', { method: 'POST', json: payload() })) }
    catch (e) { const err = e as ApiError & { data?: { issues?: Issue[] } }; setIssues(err.data?.issues ?? [{ path: '', message: err.message }]) }
    finally { setBusy(null) }
  }
  const create = async () => {
    setBusy('create')
    try {
      const { jobId } = await api<{ jobId: string }>('/api/nidu/schools', { method: 'POST', json: payload() })
      toast.success('Alta en marcha'); nav(`/trabajos/${jobId}`)
    } catch (e) { const err = e as ApiError & { data?: { issues?: Issue[] } }; setIssues(err.data?.issues ?? [{ path: '', message: err.message }]); toast.error(err.message) }
    finally { setBusy(null) }
  }

  const domain = overview.data?.domain ?? 'dengogt.com'
  const host = customHost.trim() || `${code || 'codigo'}.${domain}`

  return (
    <div className="mx-auto max-w-[980px]">
      <header className="mb-7 flex items-center gap-4">
        <IconBadge icon={GraduationCap} tone="teal" size="lg" />
        <div>
          <h1 className="h-display text-[32px] leading-none">Nuevo colegio</h1>
          <p className="mt-1.5 text-[14px] text-ink-600">Crea su base con dos roles, su <span className="font-mono text-[13px]">.env</span>, las tablas, la cuenta de dirección, el proceso y el dominio. Si algo falla, se deshace solo.</p>
        </div>
      </header>

      <div className="flex flex-col gap-5">
        <Tile hover={false} className="p-6">
          <h2 className="mb-4 flex items-center gap-2 font-display text-[18px] font-bold"><GraduationCap className="h-5 w-5 text-teal-600" />El colegio</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nombre" error={issue('name')} className="sm:col-span-2"><input className="input text-[16px]" value={name} onChange={(e) => setName(e.target.value)} placeholder="Colegio Mixto Los Pinos" /></Field>
            <Field label="Código" hint="Minúsculas, números y guiones. Es su dirección y su base; no se puede cambiar." error={issue('code')}>
              <input className="input font-mono" value={code} onChange={(e) => { setCodeTouched(true); setCode(e.target.value.toLowerCase()) }} placeholder="lospinos" />
            </Field>
            <Field label="Dominio propio (opcional)" hint={`Vacío: ${code || 'codigo'}.${domain}`} error={issue('customHost')}>
              <input className="input font-mono" value={customHost} onChange={(e) => setCustomHost(e.target.value)} placeholder={`plataforma.colegio.edu.gt`} />
            </Field>
          </div>
          <p className="mt-4 flex items-center gap-2 text-[14px] text-ink-700"><Globe className="h-4 w-4 text-ink-500" />Quedará en <b className="font-mono">https://{host}</b></p>
        </Tile>

        <Tile hover={false} className="p-6">
          <h2 className="mb-4 flex items-center gap-2 font-display text-[18px] font-bold"><Palette className="h-5 w-5 text-coral-500" />Colores del uniforme</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {([['Principal', primaryColor, setPrimary, 'primaryColor'], ['Secundario', secondaryColor, setSecondary, 'secondaryColor']] as const).map(([label, value, set, key]) => (
              <Field key={key} label={label} error={issue(key)}>
                <div className="flex gap-2">
                  <input type="color" aria-label={`${label}, selector`} value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : '#000000'} onChange={(e) => set(e.target.value)} className="h-11 w-14 cursor-pointer rounded-lg border border-ink-200 bg-white p-1" />
                  <input className="input font-mono" value={value} onChange={(e) => set(e.target.value.trim())} maxLength={7} />
                </div>
              </Field>
            ))}
          </div>
          <p className="mt-3 text-[13px] text-ink-500">Nidu ajusta el contraste solo; dirección los puede cambiar después, junto con el logo.</p>
        </Tile>

        <Tile hover={false} className="p-6">
          <h2 className="mb-4 flex items-center gap-2 font-display text-[18px] font-bold"><UserRound className="h-5 w-5 text-sky-600" />Dirección</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nombre" error={issue('director.name')}><input className="input" value={director.name} onChange={(e) => setDirector({ ...director, name: e.target.value })} placeholder="Ana Lucía Morales" /></Field>
            <Field label="Correo" error={issue('director.email')}><input className="input" type="email" value={director.email} onChange={(e) => setDirector({ ...director, email: e.target.value })} placeholder="direccion@colegio.edu.gt" /></Field>
          </div>
          <p className="mt-3 text-[13px] text-ink-500">Recibe una contraseña temporal (se muestra una sola vez al terminar). En su primer ingreso la cambia y configura su app autenticadora; después crea al resto del personal desde Nidu.</p>
          <div className="mt-4 flex items-center gap-3">
            <Toggle checked={applyCaddy} onChange={setApplyCaddy} label="Aplicar el dominio en Caddy al terminar" />
            <span className="text-[14px] text-ink-700">Aplicar el dominio en Caddy al terminar (si el DNS ya apunta aquí)</span>
          </div>
        </Tile>

        {issues.some((i) => i.path === '') && <p className="text-[14px] font-semibold text-rose-600">{issues.find((i) => i.path === '')!.message}</p>}

        {plan && (
          <Tile hover={false} className="p-6 ring-2 ring-teal-400/40">
            <h2 className="mb-3 font-display text-[18px] font-bold">Lo que se va a crear</h2>
            <dl className="grid gap-x-6 gap-y-2 text-[14px] sm:grid-cols-2">
              <div><dt className="text-ink-500">Dirección</dt><dd className="font-mono">https://{plan.host}</dd></div>
              <div><dt className="text-ink-500">Puerto</dt><dd className="font-mono">{plan.port}</dd></div>
              <div><dt className="text-ink-500">Base</dt><dd className="font-mono">{plan.db}</dd></div>
              <div><dt className="text-ink-500">Roles</dt><dd className="font-mono">{plan.owner} · {plan.app}</dd></div>
              <div><dt className="text-ink-500">Versión de Nidu</dt><dd className="font-mono">{plan.release?.slice(0, 7) ?? 'sin desplegar'}</dd></div>
            </dl>
            {!plan.release && <p className="mt-3 text-[14px] font-semibold text-amber-700">Despliega Nidu primero (pantalla Colegios).</p>}
          </Tile>
        )}

        <div className="flex flex-wrap gap-2">
          <button className="btn-soft" onClick={() => void review()} disabled={busy !== null}>{busy === 'plan' ? <Spinner /> : <Search className="h-4 w-4" />}Revisar</button>
          <button className="btn-primary" onClick={() => void create()} disabled={!plan || !plan.release || busy !== null}>{busy === 'create' ? <Spinner /> : null}Crear el colegio</button>
        </div>
      </div>
    </div>
  )
}
