// SAT frases (tipo:escenario) explained, instead of a bare "1:1" box.
// Régimen general: one ISR frase (how the emisor pays ISR) + optional retention agents.
// Pequeño contribuyente: always 3:1, nothing to choose.

export type DocType = 'FACT' | 'FPEQ'

const ISR = [
  { code: '1:1', label: 'Pagos trimestrales', note: 'Régimen sobre las utilidades' },
  { code: '1:2', label: 'Retención definitiva', note: 'Régimen opcional simplificado: el comprador le retiene el ISR' },
  { code: '1:3', label: 'Pago directo', note: 'Régimen opcional simplificado: paga el ISR cada mes a la SAT' },
] as const

const AGENTS = [
  { code: '2:1', label: 'Agente de retención del IVA', note: 'Solo si la SAT lo nombró agente' },
  { code: '1:4', label: 'Agente de retención del ISR', note: 'Solo si la SAT lo nombró agente' },
] as const

export const defaultFrases = (t: DocType) => (t === 'FPEQ' ? '3:1' : '1:1')

const parse = (v: string) => v.split(',').map(s => s.trim().replace(/\s+/g, '')).filter(Boolean)

/** The frases that make sense when the type changes: PEQ is always 3:1; back to general keeps the ISR choice if any. */
export function frasesForType(t: DocType, current: string) {
  if (t === 'FPEQ') return '3:1'
  const kept = parse(current).filter(c => c !== '3:1')
  return kept.some(c => /^1:[123]$/.test(c)) ? kept.join(',') : ['1:1', ...kept].join(',')
}

export function FrasesPicker({ docType, value, onChange }: { docType: DocType; value: string; onChange: (v: string) => void }) {
  if (docType === 'FPEQ') {
    return (
      <div className="rounded-xl bg-white px-3 py-2.5 text-[13px] ring-1 ring-ink-900/[0.06]">
        <span className="font-mono text-ink-500">3:1</span> <span className="font-semibold text-ink-900">No genera derecho a crédito fiscal</span>
        <span className="mt-0.5 block text-[12px] text-ink-500">La única frase del pequeño contribuyente; se pone sola.</span>
      </div>
    )
  }
  const codes = parse(value)
  const isr = codes.find(c => /^1:[123]$/.test(c)) ?? ''
  const others = codes.filter(c => !/^1:[123]$/.test(c) && c !== '3:1')
  const emit = (nextIsr: string, nextOthers: string[]) => onChange([nextIsr, ...nextOthers].filter(Boolean).join(','))
  return (
    <div className="space-y-1.5 rounded-xl bg-white p-2.5 ring-1 ring-ink-900/[0.06]">
      <p className="px-1 text-[12px] font-semibold text-ink-600">ISR (elige una, como sale en el RTU)</p>
      {ISR.map(o => (
        <label key={o.code} className={`flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-[13px] ${isr === o.code ? 'bg-emerald-50 ring-1 ring-emerald-600/20' : 'hover:bg-ice'}`}>
          <input type="radio" className="mt-0.5" checked={isr === o.code} onChange={() => emit(o.code, others)} />
          <span><span className="font-semibold text-ink-900">{o.label}</span> <span className="font-mono text-[11px] text-ink-400">{o.code}</span><span className="block text-[12px] text-ink-500">{o.note}</span></span>
        </label>
      ))}
      <p className="px-1 pt-1 text-[12px] font-semibold text-ink-600">Además, si aplica</p>
      {AGENTS.map(o => (
        <label key={o.code} className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-[13px] hover:bg-ice">
          <input type="checkbox" className="mt-0.5" checked={others.includes(o.code)} onChange={ev => emit(isr, ev.target.checked ? [...others, o.code] : others.filter(c => c !== o.code))} />
          <span><span className="font-semibold text-ink-900">{o.label}</span> <span className="font-mono text-[11px] text-ink-400">{o.code}</span><span className="block text-[12px] text-ink-500">{o.note}</span></span>
        </label>
      ))}
      {!isr && <p className="px-1 text-[12px] font-medium text-rose-600">Falta la frase del ISR</p>}
    </div>
  )
}
