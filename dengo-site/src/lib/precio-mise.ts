/** Price of Mise, the restaurant system, as shown on /soluciones/restaurantes. Quetzales, final prices.
 *  Source: mise-by-rengo/Docs/21-plan-de-precios.md (approved 2026-12-17). */
export type PlanId = 'basico' | 'pro' | 'pro-fel'

export const PLANES: Record<PlanId, { nombre: string; mensual: number }> = {
  basico: { nombre: 'Mise Básico', mensual: 300 },
  pro: { nombre: 'Mise Pro', mensual: 325 },
  'pro-fel': { nombre: 'Mise Pro con facturación', mensual: 350 },
}

export const PRECIO_MISE = {
  sucursal: { segunda: 150, desdeTercera: 100 }, // Pro only, per month
  implementacion: { mensual: 900, anual: 700 }, // one-time, staff training included
  ia: { porPaquete: 100, preguntas: 100 }, // prepaid packs, Pro only
  anual: { mesesGratis: 2 }, // pay 10 months, use 12
  facturasAlAno: 2000, // Pro con facturación: yearly bundle
} as const

export const LIMITES_MISE = { sucursales: [1, 20], ia: [0, 10] } as const

export interface PlanMise {
  plan: PlanId
  sucursales: number
  ia: number // packs of 100 questions
  anual: boolean
}
export interface Linea { concepto: string; detalle: string; monto: number }
export interface CuentaMise {
  mensuales: Linea[]
  mensual: number // what the restaurant pays each month
  cuota: Linea // what is paid each period: the month, or the year with 2 months free
  unicos: Linea[]
  primerAno: number
  ahorroAnual: number // what the annual contract saves against paying monthly, first year
}

const miles = (n: number) => n.toLocaleString('en-US')
export const quetzales = (n: number) => `${n < 0 ? '−' : ''}Q${miles(Math.abs(n))}`
const entre = (v: number, [min, max]: readonly [number, number]) =>
  Math.min(max, Math.max(min, Math.round(Number.isFinite(v) ? v : min)))

export const esPro = (plan: PlanId) => plan !== 'basico'

/** Básico has one branch and no assistant: whatever the dials say, it is cleaned to that. */
export function limpiarMise(p: PlanMise): PlanMise {
  const plan: PlanId = p.plan in PLANES ? p.plan : 'pro'
  return {
    plan,
    sucursales: esPro(plan) ? entre(p.sucursales, LIMITES_MISE.sucursales) : 1,
    ia: esPro(plan) ? entre(p.ia, LIMITES_MISE.ia) : 0,
    anual: !!p.anual,
  }
}

/** Monthly price of the extra branches: the 2nd costs Q150, each one from the 3rd Q100. */
export function sucursalesExtra(n: number): number {
  const extras = Math.max(0, n - 1)
  if (extras === 0) return 0
  return PRECIO_MISE.sucursal.segunda + (extras - 1) * PRECIO_MISE.sucursal.desdeTercera
}

export function calcularMise(entrada: PlanMise): CuentaMise {
  const p = limpiarMise(entrada)
  const plan = PLANES[p.plan]
  const mensuales: Linea[] = [{
    concepto: plan.nombre,
    detalle: p.plan === 'pro-fel' ? `1 sucursal + ${miles(PRECIO_MISE.facturasAlAno)} facturas al año` : '1 sucursal',
    monto: plan.mensual,
  }]
  if (p.sucursales >= 2) mensuales.push({ concepto: '2.ª sucursal', detalle: 'al mes', monto: PRECIO_MISE.sucursal.segunda })
  if (p.sucursales >= 3) {
    const n = p.sucursales - 2
    mensuales.push({ concepto: n === 1 ? '3.ª sucursal' : `Sucursales 3.ª a ${p.sucursales}.ª`, detalle: `${n} × ${quetzales(PRECIO_MISE.sucursal.desdeTercera)}`, monto: n * PRECIO_MISE.sucursal.desdeTercera })
  }
  const mensual = plan.mensual + sucursalesExtra(p.sucursales)
  const meses = p.anual ? 12 - PRECIO_MISE.anual.mesesGratis : 12
  const cuota: Linea = p.anual
    ? { concepto: 'Pago del año', detalle: `pagas ${meses} meses, usas 12`, monto: mensual * meses }
    : { concepto: 'Pago cada mes', detalle: 'sin contrato', monto: mensual }

  const implementacion = p.anual ? PRECIO_MISE.implementacion.anual : PRECIO_MISE.implementacion.mensual
  const unicos: Linea[] = [{ concepto: 'Implementación', detalle: 'con la capacitación de tu personal', monto: implementacion }]
  if (p.ia > 0) {
    unicos.push({ concepto: 'Asistente con IA', detalle: `${miles(p.ia * PRECIO_MISE.ia.preguntas)} preguntas`, monto: p.ia * PRECIO_MISE.ia.porPaquete })
  }
  const suma = (ls: Linea[]) => ls.reduce((s, l) => s + l.monto, 0)
  const primerAno = mensual * meses + suma(unicos)
  const ahorroAnual = mensual * PRECIO_MISE.anual.mesesGratis + (PRECIO_MISE.implementacion.mensual - PRECIO_MISE.implementacion.anual)
  return { mensuales, mensual, cuota, unicos, primerAno, ahorroAnual }
}

const lista = (partes: string[]) => (partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}` : partes[0])

/** The WhatsApp message that carries the plan the visitor built. */
export function mensajeMise(entrada: PlanMise): string {
  const p = limpiarMise(entrada)
  const c = calcularMise(p)
  const partes = [p.sucursales === 1 ? '1 sucursal' : `${p.sucursales} sucursales`]
  if (p.ia > 0) partes.push(`${miles(p.ia * PRECIO_MISE.ia.preguntas)} preguntas al asistente con IA`)
  let t = `Hola DENGO, tengo un restaurante y quiero ${PLANES[p.plan].nombre} con ${lista(partes)}`
  t += p.anual ? ', pagando el año (2 meses gratis).' : ', pagando cada mes.'
  t += ` En la calculadora me sale ${quetzales(c.mensual)} al mes y ${quetzales(c.primerAno)} el primer año con la implementación.`
  return t
}

const esc = (t: string) => t.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!)
const lineaHtml = (l: Linea, k: string, clase = '') =>
  `<li data-k="${esc(k)}"${clase ? ` class="${clase}"` : ''}><span>${esc(l.concepto)}<small>${esc(l.detalle)}</small></span><span>${quetzales(l.monto)}</span></li>`

/** The body of the printed ticket. Same HTML on the server and in the browser, so the first paint matches. */
export function ticketMiseHtml(entrada: PlanMise): string {
  const p = limpiarMise(entrada)
  const c = calcularMise(p)
  const bloque = (titulo: string, ls: Linea[], k: string) =>
    `<p class="t-seccion">${titulo}</p><ul class="t-lineas">${ls.map((l) => lineaHtml(l, k + l.concepto + l.detalle)).join('')}</ul>`
  return [
    bloque('Al mes', c.mensuales, 'm'),
    `<p class="t-total"><span>Total al mes</span><span data-total>${quetzales(c.mensual)}</span></p>`,
    bloque(p.anual ? 'Pago anual' : 'Pago mensual', [c.cuota], 'c' + (p.anual ? 'a' : 'm')),
    bloque('Pago único', c.unicos, 'u'),
    '<hr />',
    `<p class="t-ano"><span>Primer año</span><span data-ano>${quetzales(c.primerAno)}</span></p>`,
    p.anual
      ? `<p class="t-ahorro" data-k="ahorro-si">Te ahorras ${quetzales(c.ahorroAnual)} frente a pagar cada mes</p>`
      : `<p class="t-ahorro t-ahorro--no" data-k="ahorro-no">Pagando el año te ahorrarías ${quetzales(c.ahorroAnual)}</p>`,
  ].join('')
}
