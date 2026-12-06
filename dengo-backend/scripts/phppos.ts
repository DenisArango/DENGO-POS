/**
 * PHP Point of Sale (el sistema que usa Avances Guatemala): lee su respaldo .sql y lo
 * convierte a la plantilla DENGO, más el historial de ventas. Lo usan convert-phppos.ts
 * (línea de comandos), import-phppos-sales.ts y dengo-admin (formato «Avances»), para
 * que las tres partes lean el respaldo igual. Sin Prisma aquí.
 *
 * Correcciones automáticas (cada una queda anotada en las notas de entrega):
 * - Productos borrados y de sistema (abonos, reparaciones) no se migran.
 * - Sin código de barras → código provisional EAN-13 de uso interno (prefijo 200 + id).
 * - Existencia negativa → 0 (la plantilla no acepta negativos).
 * - Categorías repetidas por mayúsculas o espacios → una sola.
 * - Las «unidades de cantidad» no se migran: en la práctica se usan mal (la existencia
 *   escrita como cantidad de la caja). Las que sí parecen cajas reales se listan para
 *   crearlas como presentación en DENGO con el precio que diga el cliente.
 * Empleados no: sus usuarios no traen correo real y las contraseñas no se pueden migrar.
 *
 * Historial de ventas: cada venta con su fecha, cliente, vendedor y costo, sin caja, sin
 * factura y sin movimiento de inventario (la existencia que se carga ya es la de hoy).
 * Las ventas al crédito entran como pagadas: lo que se debe hoy ya llega como saldo migrado.
 */
import * as XLSX from 'xlsx'
import { validateTemplate, type Validation } from './plantilla-spec.js'

type Row = Record<string, any>
export type Dump = Record<string, Row[]>

/** mysqldump → filas por tabla. Se lee byte por byte (latin1) para que los binarios (el logo) lleguen intactos; el texto es UTF-8. */
export function parseDump(buf: Buffer): Dump {
  const s = buf.toString('latin1')
  const BS = String.fromCharCode(92)
  const ESC: Record<string, string> = { n: '\n', r: '\r', t: '\t', 0: '\0', b: '\b', Z: '\x1a' }
  const cols: Record<string, string[]> = {}
  const data: Dump = {}
  for (const m of s.matchAll(/CREATE TABLE `(\w+)` \(([\s\S]*?)\n\)/g)) cols[m[1]!] = [...m[2]!.matchAll(/^\s+`(\w+)`/gm)].map(x => x[1]!)
  const re = /INSERT INTO `(\w+)` VALUES\s*/g
  let m: RegExpExecArray | null
  while ((m = re.exec(s))) {
    const table = m[1]!
    const c = cols[table] ?? []
    const rows = (data[table] ??= [])
    const binary = table === 'phppos_app_files'
    let i = re.lastIndex
    while (i < s.length && s[i] !== ';') {
      if (s[i] !== '(') { i++; continue }
      i++
      const vals: unknown[] = []
      for (;;) {
        if (s[i] === "'") {
          let v = ''; i++
          for (;;) {
            const ch = s[i]!
            if (ch === "'") { if (s[i + 1] === "'") { v += "'"; i += 2; continue } break }
            if (ch === BS) { const n = s[i + 1]!; v += ESC[n] ?? n; i += 2; continue }
            v += ch; i++
          }
          i++
          vals.push(v)
        } else {
          let j = i
          while (s[j] !== ',' && s[j] !== ')') j++
          const raw = s.slice(i, j).trim()
          vals.push(raw === 'NULL' ? null : Number(raw)); i = j
        }
        if (s[i] === ',') { i++; continue }
        if (s[i] === ')') { i++; break }
      }
      const row: Row = {}
      c.forEach((k, idx) => {
        const v = vals[idx]
        row[k] = typeof v === 'string' && !(binary && k === 'file_data') ? Buffer.from(v, 'latin1').toString('utf8') : v
      })
      rows.push(row)
    }
    re.lastIndex = i
  }
  return data
}

/** ¿Es un respaldo de PHP Point of Sale? */
export const isPhppos = (d: Dump) => Array.isArray(d.phppos_items) && Array.isArray(d.phppos_locations)

const T = (d: Dump, t: string) => d[`phppos_${t}`] ?? []
const clean = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim()
const key = (v: unknown) => clean(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const money = (n: number) => `Q${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const phoneOf = (v: unknown) => (/^0*$/.test(clean(v)) ? '' : clean(v))
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const personName = (p: Row | undefined) => clean(`${p?.first_name ?? ''} ${p?.last_name ?? ''}`)

export const skuFor = (branch: string, itemId: number) => `${branch}-${String(itemId).padStart(4, '0')}`
export const saleNumberFor = (saleId: number) => `AV-${saleId}`

/** EAN-13 de uso interno (GS1 reserva 200–299 para uso en tienda). */
export function provisionalBarcode(id: number) {
  const base = `200${String(id).padStart(9, '0')}`
  const sum = [...base].reduce((a, ch, i) => a + Number(ch) * (i % 2 ? 3 : 1), 0)
  return base + ((10 - (sum % 10)) % 10)
}

const migrates = (i: Row) => !i.deleted && !i.system_item && !i.is_service

// ── Historial de ventas ──────────────────────────────────────────────────────
export interface PlannedLine { sku: string | null; name: string; quantity: number; unitPrice: number; discount: number; total: number; unitCost: number | null }
export interface PlannedSale { sourceId: number; number: string; date: Date; customer: string | null; seller: string; method: 'CASH' | 'CREDIT'; total: number; lines: PlannedLine[] }
export interface SalesPlan {
  sales: PlannedSale[]
  skipped: { deleted: number; suspended: number; creditPayments: number; returns: number; returnLines: number; otherLocation: number }
  linesWithoutProduct: number
  creditSales: number
  from: string | null
  to: string | null
  total: number
}

/** Hora de Guatemala (UTC-6, sin horario de verano) → instante. */
const gtDate = (s: string) => new Date(`${String(s).replace(' ', 'T')}-06:00`)

export function planSales(d: Dump, opts: { branch: string; location?: number }): SalesPlan {
  const location = opts.location ?? 1
  const items = new Map(T(d, 'items').map(i => [i.item_id, i]))
  const people = new Map(T(d, 'people').map(p => [p.person_id, p]))
  const linesBySale = new Map<number, Row[]>()
  for (const l of T(d, 'sales_items')) (linesBySale.get(l.sale_id) ?? linesBySale.set(l.sale_id, []).get(l.sale_id)!).push(l)
  const paymentsBySale = new Map<number, Row[]>()
  for (const p of T(d, 'sales_payments')) (paymentsBySale.get(p.sale_id) ?? paymentsBySale.set(p.sale_id, []).get(p.sale_id)!).push(p)
  const skipped = { deleted: 0, suspended: 0, creditPayments: 0, returns: 0, returnLines: 0, otherLocation: 0 }
  const sales: PlannedSale[] = []
  let linesWithoutProduct = 0
  for (const s of [...T(d, 'sales')].sort((a, b) => String(a.sale_time).localeCompare(String(b.sale_time)))) {
    if (s.deleted) { skipped.deleted++; continue }
    if (s.suspended) { skipped.suspended++; continue }
    if (s.store_account_payment) { skipped.creditPayments++; continue }
    if (s.location_id != null && s.location_id !== location) { skipped.otherLocation++; continue }
    const raw = linesBySale.get(s.sale_id) ?? []
    const positive = raw.filter(l => Number(l.quantity_purchased) > 0)
    skipped.returnLines += raw.length - positive.length
    if (!positive.length) { skipped.returns++; continue }
    const lines: PlannedLine[] = positive.map(l => {
      const it = items.get(l.item_id)
      const sku = it && migrates(it) ? skuFor(opts.branch, it.item_id) : null
      if (!sku) linesWithoutProduct++
      return {
        sku,
        name: clean(l.description) && !it ? clean(l.description) : clean(it?.name ?? l.description ?? 'Producto'),
        quantity: Number(l.quantity_purchased),
        unitPrice: Number(l.item_unit_price ?? 0),
        discount: Math.min(1, Math.max(0, Number(l.discount_percent ?? 0) / 100)),
        total: Math.round(Number(l.total ?? l.subtotal ?? 0) * 100) / 100,
        unitCost: l.item_cost_price == null ? null : Number(l.item_cost_price),
      }
    })
    const payTypes = (paymentsBySale.get(s.sale_id) ?? []).map(p => key(p.payment_type))
    const method = payTypes.some(t => /credito|store account/.test(t)) ? 'CREDIT' : 'CASH'
    const customer = s.customer_id ? personName(people.get(s.customer_id)) || null : null
    sales.push({
      sourceId: s.sale_id, number: saleNumberFor(s.sale_id), date: gtDate(s.sale_time), customer,
      seller: personName(people.get(s.employee_id)) || 'Sistema anterior', method,
      total: Math.round(lines.reduce((a, l) => a + l.total, 0) * 100) / 100, lines,
    })
  }
  const days = sales.map(s => String(T(d, 'sales').find(x => x.sale_id === s.sourceId)?.sale_time ?? '').slice(0, 10)).sort()
  return {
    sales, skipped, linesWithoutProduct,
    creditSales: sales.filter(s => s.method === 'CREDIT').length,
    from: days[0] ?? null, to: days.at(-1) ?? null,
    total: Math.round(sales.reduce((a, s) => a + s.total, 0) * 100) / 100,
  }
}

// ── Plantilla + notas ────────────────────────────────────────────────────────
export interface ConvertResult {
  xlsx: Buffer
  notes: string
  logo: Buffer | null
  files: { name: string; data: Buffer }[]
  validation: Validation
  stats: { company: string; products: number; stock: number; customers: number; debt: number; suppliers: number; provisional: number; negative: number; noPrice: number; mergedCats: number; realUnits: number; sales: number; salesTotal: number }
}

export function convertPhppos(d: Dump, opts: { branch: string; location?: number; sourceName?: string }): ConvertResult {
  const BRANCH = opts.branch.toUpperCase()
  const LOCATION = opts.location ?? 1
  const loc = T(d, 'locations').find(l => l.location_id === LOCATION)
  if (!loc) throw new Error(`El respaldo no tiene la ubicación ${LOCATION}`)
  const cfg = new Map(T(d, 'app_config').map(c => [c.key, c.value]))
  const company = clean(cfg.get('company') ?? loc.company) || 'Cliente'

  const notes = {
    provisional: [] as string[], negative: [] as string[], noPrice: [] as string[], sameName: [] as string[],
    mergedCats: [] as string[], skipped: [] as string[],
    units: { ignored: 0, onDeleted: 0, real: [] as string[] },
  }

  const sucursales = [[BRANCH, clean(loc.name) || 'Tienda', /^guatemala$/i.test(clean(loc.address)) ? '' : clean(loc.address), 'Guatemala', phoneOf(loc.phone)]]

  // Categorías (las repetidas por mayúsculas/espacios se unen)
  const live = T(d, 'items').filter(i => !i.deleted)
  const usedCatIds = new Set(live.filter(migrates).map(i => i.category_id))
  const catName = new Map<number, string>()
  const catByKey = new Map<string, string>()
  for (const c of T(d, 'categories').filter(c => !c.deleted)) {
    const k = key(c.name)
    const first = catByKey.get(k)
    if (first && usedCatIds.has(c.id)) notes.mergedCats.push(first === clean(c.name) ? first : `${clean(c.name)} → ${first}`)
    if (!first) catByKey.set(k, clean(c.name))
    catName.set(c.id, catByKey.get(k)!)
  }
  notes.mergedCats = [...new Set(notes.mergedCats)]

  // Productos + inventario
  const qty = new Map(T(d, 'location_items').filter(l => l.location_id === LOCATION).map(l => [l.item_id, l]))
  const productos: unknown[][] = []
  const inventario: unknown[][] = []
  const usedBarcodes = new Set(live.map(i => clean(i.item_number)).filter(Boolean))
  const nameCount = new Map<string, number>()
  for (const i of live) nameCount.set(key(i.name), (nameCount.get(key(i.name)) ?? 0) + 1)
  for (const i of [...live].sort((a, b) => a.item_id - b.item_id)) {
    const name = clean(i.name)
    if (!migrates(i)) { notes.skipped.push(`${name} (producto interno del sistema anterior)`); continue }
    const sku = skuFor(BRANCH, i.item_id)
    let barcode = clean(i.item_number)
    if (!barcode) {
      barcode = provisionalBarcode(i.item_id)
      if (usedBarcodes.has(barcode)) throw new Error(`El código provisional ${barcode} ya existe en el respaldo`)
      notes.provisional.push(`${barcode} · ${name}`)
    }
    const li = qty.get(i.item_id)
    const price = Number(li?.unit_price ?? i.unit_price ?? 0)
    const cost = Number(li?.cost_price ?? i.cost_price ?? 0)
    if (!price) notes.noPrice.push(`${name} (código ${barcode})`)
    if ((nameCount.get(key(i.name)) ?? 0) > 1) notes.sameName.push(`${name} (código ${barcode})`)
    let q = Number(li?.quantity ?? 0)
    if (q < 0) { notes.negative.push(`${name}: tenía ${q}, se cargó 0`); q = 0 }
    const min = Number(li?.reorder_level ?? i.reorder_level ?? 0)
    productos.push([sku, barcode, name, catName.get(i.category_id) ?? 'General', '', price, cost || '', min || '', '', 'Unidad', i.item_inactive ? 'no' : 'sí'])
    inventario.push([sku, q])
  }

  // Unidades de cantidad (presentaciones)
  const itemById = new Map(T(d, 'items').map(i => [i.item_id, i]))
  for (const u of T(d, 'items_quantity_units')) {
    const it = itemById.get(u.item_id)
    if (!it || it.deleted) { notes.units.onDeleted++; continue }
    const looksReal = /^(caja|resma|docena|paquete|fardo|bolsa|display)$/i.test(clean(u.unit_name)) && Number(u.unit_quantity) > 1
    if (looksReal) notes.units.real.push(`${clean(it.name)}: «${clean(u.unit_name)}» de ${u.unit_quantity} (el precio que traía, ${u.unit_price == null ? 'ninguno' : money(Number(u.unit_price))}, no es válido)`)
    else notes.units.ignored++
  }

  // Clientes (saldo = lo que deben hoy) y proveedores
  const people = new Map(T(d, 'people').map(p => [p.person_id, p]))
  const clientes = T(d, 'customers').filter(c => !c.deleted).map(c => {
    const p = people.get(c.person_id) ?? {}
    const bal = Number(c.balance ?? 0)
    return [personName(p), clean(c.tax_certificate) || '', phoneOf(p.phone_number), clean(p.email), clean([p.address_1, p.city].filter(Boolean).join(', ')), bal > 0 ? 'sí' : 'no', c.credit_limit ?? '', bal || '', clean(p.comments)]
  })
  const proveedores = T(d, 'suppliers').filter(s => !s.deleted).map((s, n) => {
    const p = people.get(s.person_id) ?? {}
    const code = key(s.company_name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').toUpperCase().slice(0, 20) || `PROV-${n + 1}`
    return [code, clean(s.company_name), personName(p), phoneOf(p.phone_number), clean(p.email), '', clean(p.address_1), '', '']
  })

  // Libro
  const wb = XLSX.utils.book_new()
  const sheet = (name: string, headers: string[], rows: unknown[][]) => {
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
    ws['!cols'] = headers.map(h => ({ wch: Math.max(12, h.length + 4) }))
    XLSX.utils.book_append_sheet(wb, ws, name)
  }
  sheet('Sucursales', ['Código *', 'Nombre *', 'Dirección', 'Ciudad', 'Teléfono'], sucursales)
  sheet('Categorias', ['Nombre *', 'Color'], [...new Set(productos.map(p => p[3] as string))].sort().map(c => [c, '']))
  // barcodes as text, so Excel never shows them as 7.4E+12
  sheet('Productos', ['SKU *', 'Código de barras', 'Nombre *', 'Categoría *', 'Marca', 'Precio *', 'Costo', 'Stock mínimo', 'Stock máximo', 'Unidad', 'Activo'], productos.map(r => r.map((v, i) => (i === 1 ? String(v) : v))))
  sheet('Inventario', ['SKU *', BRANCH], inventario)
  sheet('Clientes', ['Nombre *', 'NIT', 'Teléfono', 'Correo', 'Dirección', 'Crédito', 'Límite de crédito', 'Saldo pendiente', 'Comentarios'], clientes)
  sheet('Proveedores', ['Código *', 'Nombre *', 'Contacto', 'Teléfono', 'Correo', 'NIT', 'Dirección', 'Ciudad', 'Condición de pago'], proveedores)
  sheet('Empleados', ['Nombre *', 'Correo *', 'Sucursal *', 'Rol'], [])
  const xlsx = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
  const { data: _d, ...validation } = validateTemplate(xlsx, { branchCodes: [], branchNames: [] })

  // Logo y archivos guardados (el logo configurado suele ser una copia reducida)
  const logoId = Number(cfg.get('company_logo') ?? 0)
  const stored = T(d, 'app_files').filter(f => f.file_data)
  const logoRow = stored.find(f => f.file_id === logoId)
  const logo = logoRow ? Buffer.from(String(logoRow.file_data), 'latin1') : null
  const files = stored.map(f => ({ name: `${f.file_id}-${clean(f.file_name).replace(/[\\/:*?"<>|]/g, '_')}`, data: Buffer.from(String(f.file_data), 'latin1') }))

  const plan = planSales(d, { branch: BRANCH, location: LOCATION })
  const stock = inventario.reduce((a, r) => a + Number(r[1]), 0)
  const debt = clientes.reduce((a, r) => a + Number(r[7] || 0), 0)
  const sellers = [...new Set(plan.sales.map(s => s.seller))]
  const list = (xs: string[]) => (xs.length ? xs.map(x => `- ${x}`).join('\n') : '- Ninguno')
  const sk = plan.skipped

  const md = `# Notas de migración — ${company}

Origen: respaldo de PHP Point of Sale (Avances)${opts.sourceName ? `, \`${opts.sourceName}\`` : ''}. Ubicación «${clean(loc.name)}» → sucursal **${BRANCH}**.

## Qué se cargó

| | Cantidad |
|---|---|
| Productos | ${productos.length} |
| Unidades en existencia | ${stock.toLocaleString('en-US')} |
| Categorías | ${new Set(productos.map(p => p[3])).size} |
| Clientes | ${clientes.length} (${clientes.filter(c => Number(c[7]) > 0).length} con saldo, total ${money(debt)}) |
| Proveedores | ${proveedores.length} |
| Ventas del historial | ${plan.sales.length} (${plan.from ?? '—'} a ${plan.to ?? '—'}, ${money(plan.total)}) |
| Fotos de productos | ${T(d, 'item_images').length} ${T(d, 'item_images').length ? '' : '(el sistema anterior no tenía fotos)'} |

${logo ? 'Se extrajo el logo que usaba el sistema.' : 'El respaldo no trae logo.'}${files.length ? ` Los ${files.length} archivos que guardaba el sistema se conservan junto al respaldo.` : ''}

## Historial de ventas

Se cargaron ${plan.sales.length} ventas del ${plan.from ?? '—'} al ${plan.to ?? '—'} (${money(plan.total)}), cada una con su fecha, cliente, vendedor y costo, para que los reportes, los productos más vendidos y las comparaciones por temporada tengan historia desde el primer día.

- Llevan el número **AV-** seguido del número que tenían en el sistema anterior, y una nota que dice quién la vendió (${sellers.join(', ') || '—'}).
- No pasan por caja ni por facturación, y **no descuentan inventario**: la existencia cargada ya es la de hoy.
- Las ${plan.creditSales} ventas al crédito se cargaron como pagadas: lo que los clientes deben hoy ya está en su saldo migrado, y así no se cobra dos veces.
- No se cargaron: ${[plural(sk.deleted, 'venta borrada', 'ventas borradas') + ' en el sistema anterior', sk.creditPayments && plural(sk.creditPayments, 'abono', 'abonos') + ' (no son ventas)', sk.returns && plural(sk.returns, 'devolución', 'devoluciones'), sk.returnLines - sk.returns > 0 && plural(sk.returnLines - sk.returns, 'línea devuelta', 'líneas devueltas') + ' dentro de otras ventas', sk.suspended && plural(sk.suspended, 'venta suspendida', 'ventas suspendidas')].filter(Boolean).join(', ')}.
${plan.linesWithoutProduct ? `- ${plan.linesWithoutProduct} líneas son de productos que ya no existen: conservan su nombre, sin enlazarse a un producto.\n` : ''}
## Correcciones hechas automáticamente

### Códigos de barras provisionales (${notes.provisional.length})
Estos productos no tenían código de barras. Se les asignó un código provisional de uso interno (empieza con 200) para poder buscarlos, venderlos e imprimirles etiqueta. Si el producto trae código de fábrica, cámbielo en **Productos → editar**.

${list(notes.provisional)}

### Existencias negativas (${notes.negative.length})
El sistema anterior tenía estas existencias por debajo de cero. Se cargaron en 0; conviene contarlas.

${list(notes.negative)}

### Categorías repetidas (${notes.mergedCats.length})
Estaban dos veces con distinta escritura (mayúsculas o espacios). Se dejó una sola:

${list(notes.mergedCats)}

### Presentaciones (unidades de cantidad)
El sistema anterior tenía ${notes.units.ignored + notes.units.real.length + notes.units.onDeleted} «unidades de cantidad». No se migraron:
- ${notes.units.ignored} repetían el mismo producto con su existencia escrita como cantidad (no eran cajas ni paquetes).
- ${notes.units.onDeleted} eran de productos borrados.
- ${notes.units.real.length} sí parecen presentaciones reales, pero sin un precio válido. Se pueden crear en DENGO como presentación en cuanto se defina su precio (ver «Para revisar»).

### No se migraron
${list(notes.skipped)}

## Para revisar con el cliente

### Productos sin precio de venta (${notes.noPrice.length})
Se cargaron con precio Q0.00. Póngales precio antes de venderlos.

${list(notes.noPrice)}

### Presentaciones por definir (${notes.units.real.length})
${list(notes.units.real)}

### Productos con el mismo nombre (${notes.sameName.length})
Pueden ser duplicados. Si lo son, deje uno y pase la existencia.

${list(notes.sameName)}

### Usuarios
Los usuarios del sistema anterior no se migran (no tienen correo propio y las contraseñas no se pueden trasladar). Hay que crear a cada persona con su correo y su rol.
`

  return {
    xlsx, notes: md, logo, files, validation,
    stats: {
      company, products: productos.length, stock, customers: clientes.length, debt, suppliers: proveedores.length,
      provisional: notes.provisional.length, negative: notes.negative.length, noPrice: notes.noPrice.length,
      mergedCats: notes.mergedCats.length, realUnits: notes.units.real.length, sales: plan.sales.length, salesTotal: plan.total,
    },
  }
}
