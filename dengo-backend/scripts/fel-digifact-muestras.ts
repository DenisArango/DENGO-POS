// Muestras para que Digifact apruebe el paso a producción: un documento de cada
// tipo que usamos, una factura en contingencia, una anulación y la prueba de que
// VALIDAR_REFERENCIA_INTERNA rechaza una referencia repetida. Guarda los XML,
// los PDF y un resumen en OUT. ¡Solo en el ambiente de pruebas!
//
//   Régimen general:        npx tsx scripts/fel-digifact-muestras.ts
//   Pequeño contribuyente:  FEL_DOC_TYPE=FPEQ DIGIFACT_NIT=… DIGIFACT_USER=… DIGIFACT_PASSWORD=… npx tsx scripts/fel-digifact-muestras.ts
import '../src/config.js'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { felConfig } from '../src/lib/fel/config.js'
import { digifactProvider } from '../src/lib/fel/providers/digifact.js'
import { gtLocalIso } from '../src/lib/fel/build.js'
import type { CertifyResult, DteDocument, DteType } from '../src/lib/fel/types.js'

const cfg = felConfig(process.env)
if (cfg.environment === 'production') { console.error('DIGIFACT_ENV=production: esto consume DTE reales. Abortado.'); process.exit(1) }
const small = cfg.digifact.afiliacion === 'PEQ'
const mode = small ? 'PEQ' : 'GEN'
const invoiceType: DteType = small ? 'FPEQ' : 'FACT'
const OUT = join(process.env.OUT ?? '../docs/fel/muestras-digifact', mode)
mkdirSync(OUT, { recursive: true })

const p = digifactProvider(cfg)
const ctx = { entityId: cfg.digifact.establishment, establishment: { code: cfg.digifact.establishment, name: 'SUCURSAL CENTRAL', address: 'Ciudad', city: 'Guatemala' } }
const log: string[] = []
const say = (s: string) => { console.log(s); log.push(s) }
let fails = 0
const check = (name: string, ok: boolean, extra = '') => { say(`${ok ? 'OK  ' : 'FALLA'} ${name}${extra ? ` — ${extra}` : ''}`); if (!ok) fails++ }

say(`# Muestras ${mode} (${invoiceType}) — ${new Date().toISOString()}`)
say(`Ambiente ${cfg.digifact.baseUrl} · NIT emisor ${cfg.digifact.nit} · usuario ${cfg.digifact.user} · establecimiento ${ctx.entityId} · frases ${cfg.digifact.frases.map(f => f.join(':')).join(', ')}`)
await p.credits(ctx); check('login', true)

const stamp = Date.now().toString(36).toUpperCase()
const ref = (n: number) => `M${mode}-${stamp}-${n}`
const addr = { street: 'Ciudad', city: 'Guatemala', state: 'Guatemala', zip: '01001', country: 'GT' }
const buyerNit = process.env.BUYER_NIT ?? '77454820' // Digifact
const who = await p.lookupTaxId('NIT', buyerNit, ctx)
check(`consulta NIT ${buyerNit}`, who.found, who.name ?? '')

const lines = [
  { description: 'Cuaderno universitario', qty: 3, unitPrice: 25, discount: 5, type: 'B' as const, withoutIva: false },
  { description: 'Lapicero azul', qty: 2, unitPrice: 3.5, discount: 0, type: 'B' as const, withoutIva: false },
]
const base = (n: number, extra: Partial<DteDocument> = {}): DteDocument => ({
  type: invoiceType, currency: 'GTQ', issuedAt: gtLocalIso(new Date()), externalId: ref(n),
  lines, total: 77, totalTax: small ? 0 : 8.25,
  receiver: { kind: 'NIT', taxId: buyerNit, name: who.name ?? 'Cliente', address: addr, email: null },
  customFields: [{ name: 'Venta', value: `V-${n}` }, { name: 'Sucursal', value: 'Central' }],
  ...extra,
})
const cf = { kind: 'CF' as const, taxId: 'CF', name: 'Consumidor Final', address: addr, email: null }

async function keep(file: string, r: CertifyResult) {
  if (!r.ok || !r.uuid) return
  const xml = r.xml ?? await p.xml!(r.uuid, ctx)
  if (xml) writeFileSync(join(OUT, `${file}.xml`), xml)
  const pdf = await p.pdf!(r.uuid, ctx)
  if (pdf) writeFileSync(join(OUT, `${file}.pdf`), pdf)
}
async function certify(file: string, label: string, doc: DteDocument) {
  const r = await p.certify(doc, ctx)
  check(`${label} (ref. ${doc.externalId})`, r.ok, r.ok ? `${r.serie}-${r.number} · autorización ${r.uuid}` : r.errors.join(' | '))
  await keep(file, r)
  return r
}

// 1–2. Factura a NIT y a consumidor final
const f1 = await certify(`01-${invoiceType}-nit`, `${invoiceType} a NIT`, base(1))
await certify(`02-${invoiceType}-cf`, `${invoiceType} a consumidor final`, base(2, { receiver: cf }))

// 3. Nota de crédito sobre la primera (la SAT no la permite al pequeño contribuyente: tabla 2.5.1)
if (small) say('—    NCRE no aplica: la SAT solo permite notas de crédito al régimen general (Reglas y validaciones v2.2, tabla 2.5.1)')
else if (f1.ok) {
  await certify('03-NCRE', 'NCRE sobre la factura 1', base(3, {
    type: 'NCRE', parentUuid: f1.uuid!, memo: 'Devolución de un cuaderno', customFields: [{ name: 'Venta', value: 'V-1' }],
    lines: [{ description: 'Cuaderno universitario', qty: 1, unitPrice: 23.33, discount: 0, type: 'B', withoutIva: false }],
    total: 23.33, totalTax: small ? 0 : 2.5,
  }))
}

// 4. Contingencia: emitida ayer sin conexión, con su número de acceso, certificada hoy
const ayer = new Date(Date.now() - 26 * 3600_000)
const access = String(100_000_000 + Math.floor(Math.random() * 899_999_999))
const c4 = await certify(`04-${invoiceType}-contingencia`, `${invoiceType} en contingencia (emitida ${gtLocalIso(ayer)}, No. de acceso ${access})`, base(4, { issuedAt: gtLocalIso(ayer), accessNumber: access, receiver: cf }))
if (c4.ok) {
  const xml = await p.xml!(c4.uuid!, ctx) ?? ''
  check('el XML certificado lleva el NumeroAcceso y la fecha de emisión original',
    xml.includes(`NumeroAcceso="${access}"`) && xml.includes(`FechaHoraEmision="${gtLocalIso(ayer)}`))
}
// Fuera de plazo (6 días): la SAT debe rechazarla
const r5 = await p.certify(base(5, { issuedAt: gtLocalIso(new Date(Date.now() - 6 * 24 * 3600_000)), accessNumber: String(Number(access) + 1), receiver: cf }), ctx)
check('contingencia con 6 días de atraso es rechazada', !r5.ok, r5.ok ? `se certificó ${r5.uuid}` : r5.errors.join(' | '))
if (r5.ok) await p.void(r5.uuid!, 'Muestra fuera de plazo certificada por error', ctx)

// 6. Referencia interna repetida (VALIDAR): Digifact debe rechazar la segunda
if (f1.ok) {
  // Digifact rejects it naming the first UUID; the provider answers with that document.
  const dup = await p.certify(base(1, { receiver: cf }), ctx)
  const same = dup.ok && dup.uuid === f1.uuid
  check(`reenvío con la misma referencia ${ref(1)} no crea otro DTE (devuelve el original)`, same || !dup.ok, dup.ok ? `autorización ${dup.uuid}` : dup.errors.join(' | '))
  if (dup.ok && !same) { await keep('06-duplicada-NO-rechazada', dup); await p.void(dup.uuid!, 'Duplicado de prueba', ctx) }
}

// 7. Anulación de una factura emitida para eso
const f7 = await certify(`07-${invoiceType}-anulada`, `${invoiceType} para anular`, base(7, { receiver: cf }))
if (f7.ok) {
  const v = await p.void(f7.uuid!, 'Muestra de anulación DENGO', ctx)
  check('anulación', v.ok, v.ok ? '' : v.errors.join(' | '))
}

say(fails ? `\n${fails} prueba(s) fallaron` : '\nTodo en orden')
writeFileSync(join(OUT, 'resumen.txt'), log.join('\n') + '\n')
process.exit(fails ? 1 : 0)
