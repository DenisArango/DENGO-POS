/** Price of the point of sale, as the owner builds it on /soluciones/punto-de-venta. Quetzales. */
export const PRECIO = {
  base: 300, // the point of sale with one branch, unlimited users
  sucursal: 50, // each extra branch
  fel: { porPaquete: 50, facturasAlAno: 2500 },
  ia: { porPaquete: 50, preguntasAlMes: 50 },
  implementacion: 700, // one-time: set-up and loading the products
  portal: { porMes: 250, implementacion: 600 }, // orders and school-list portal, paid only in season months
  anual: { mesesGratis: 2 }, // 12-month contract: the first months are free
} as const

export const LIMITES = { sucursales: [1, 30], fel: [0, 20], ia: [0, 20], portal: [0, 12] } as const
type Contable = keyof typeof LIMITES

export interface Plan {
  sucursales: number
  fel: number // packs of 2,500 invoices a year
  ia: number // packs of 50 questions a month
  portal: number // season months with the portal, 0 = no portal
  web: boolean // wants a web page (quoted apart)
  anual: boolean // 12-month contract
}
export interface Linea { concepto: string; detalle: string; monto: number }
export interface Cuenta {
  mensuales: Linea[]; mensual: number
  temporada: Linea[]; unicos: Linea[]
  descuento: number; primerAno: number; desdeSegundoAno: number
}

const miles = (n: number) => n.toLocaleString('en-US')
export const quetzales = (n: number) => `${n < 0 ? '−' : ''}Q${miles(Math.abs(n))}`
const meses = (n: number) => (n === 1 ? '1 mes' : `${n} meses`)

export function limpiar(p: Plan): Plan {
  const entre = (v: number, [min, max]: readonly [number, number]) => Math.min(max, Math.max(min, Math.round(Number.isFinite(v) ? v : min)))
  const n = (k: Contable) => entre(p[k], LIMITES[k])
  return { sucursales: n('sucursales'), fel: n('fel'), ia: n('ia'), portal: n('portal'), web: !!p.web, anual: !!p.anual }
}

export function calcular(entrada: Plan): Cuenta {
  const p = limpiar(entrada)
  const extras = p.sucursales - 1
  const mensuales: Linea[] = [{ concepto: 'Punto de venta', detalle: 'incluye 1 sucursal', monto: PRECIO.base }]
  if (extras > 0) mensuales.push({ concepto: 'Sucursales extra', detalle: `${extras} × ${quetzales(PRECIO.sucursal)}`, monto: extras * PRECIO.sucursal })
  if (p.fel > 0) mensuales.push({ concepto: 'Facturación FEL', detalle: `${miles(p.fel * PRECIO.fel.facturasAlAno)} facturas al año`, monto: p.fel * PRECIO.fel.porPaquete })
  if (p.ia > 0) mensuales.push({ concepto: 'Analista con IA', detalle: `${miles(p.ia * PRECIO.ia.preguntasAlMes)} preguntas al mes`, monto: p.ia * PRECIO.ia.porPaquete })
  const mensual = mensuales.reduce((s, l) => s + l.monto, 0)

  const temporada: Linea[] = p.portal > 0
    ? [{ concepto: 'Portal de pedidos y listas', detalle: `${meses(p.portal)} × ${quetzales(PRECIO.portal.porMes)}`, monto: p.portal * PRECIO.portal.porMes }]
    : []
  const unicos: Linea[] = [{ concepto: 'Implementación', detalle: 'puesta en marcha y carga de tus productos', monto: PRECIO.implementacion }]
  if (p.portal > 0) unicos.push({ concepto: 'Implementación del portal', detalle: 'tu portal con tu marca', monto: PRECIO.portal.implementacion })

  const suma = (ls: Linea[]) => ls.reduce((s, l) => s + l.monto, 0)
  const descuento = p.anual ? PRECIO.anual.mesesGratis * mensual : 0
  const desdeSegundoAno = mensual * 12 + suma(temporada)
  return { mensuales, mensual, temporada, unicos, descuento, primerAno: desdeSegundoAno - descuento + suma(unicos), desdeSegundoAno }
}

/** The WhatsApp message that carries the plan the owner built. */
export function mensajePlan(entrada: Plan): string {
  const p = limpiar(entrada)
  const c = calcular(p)
  const partes = [p.sucursales === 1 ? '1 sucursal' : `${p.sucursales} sucursales`]
  if (p.fel > 0) partes.push(`facturación FEL (${miles(p.fel * PRECIO.fel.facturasAlAno)} facturas al año)`)
  if (p.ia > 0) partes.push(`analista con IA (${miles(p.ia * PRECIO.ia.preguntasAlMes)} preguntas al mes)`)
  if (p.portal > 0) partes.push(`portal de pedidos y listas (${meses(p.portal)} al año)`)
  const lista = partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}` : partes[0]
  let t = `Hola DENGO, quiero el punto de venta con ${lista}`
  if (p.anual) t += `, con contrato de 12 meses`
  t += `. En la calculadora me sale ${quetzales(c.mensual)} al mes y ${quetzales(c.primerAno)} el primer año.`
  if (p.web) t += ' También me interesa una página web.'
  return t
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const lineaHtml = (l: Linea, k: string, clase = '') =>
  `<li data-k="${esc(k)}"${clase ? ` class="${clase}"` : ''}><span>${esc(l.concepto)}<small>${esc(l.detalle)}</small></span><span>${quetzales(l.monto)}</span></li>`

/** The body of the till ticket. Same HTML on the server and in the browser, so the first paint matches. */
export function ticketHtml(entrada: Plan): string {
  const p = limpiar(entrada)
  const c = calcular(p)
  const bloque = (titulo: string, ls: Linea[], k: string) =>
    ls.length ? `<p class="t-seccion">${titulo}</p><ul class="t-lineas">${ls.map((l) => lineaHtml(l, k + l.concepto)).join('')}</ul>` : ''
  return [
    bloque('Al mes', c.mensuales, 'm'),
    `<p class="t-total"><span>Total al mes</span><span data-total>${quetzales(c.mensual)}</span></p>`,
    bloque('Por temporada', c.temporada, 't'),
    bloque('Pago único', c.unicos, 'u'),
    '<hr />',
    p.anual
      ? `<ul class="t-lineas">${lineaHtml({ concepto: 'Contrato de 12 meses', detalle: `${PRECIO.anual.mesesGratis} meses gratis`, monto: -c.descuento }, 'descuento', 't-descuento')}</ul>`
      : '',
    `<p class="t-ano"><span>Primer año</span><span>${quetzales(c.primerAno)}</span></p>`,
    `<p class="t-anual"><span>Desde el 2.º año</span><span>${quetzales(c.desdeSegundoAno)}</span></p>`,
    p.web ? '<p class="t-nota" data-k="web">+ Página web: la cotizamos aparte</p>' : '',
  ].join('')
}
