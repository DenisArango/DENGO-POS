/**
 * Carga el historial de ventas de un respaldo de PHP Point of Sale (Avances) a la base de
 * UN cliente, después de importar el catálogo con la plantilla que sale del mismo respaldo
 * (convert-phppos.ts o dengo-admin). Lo corre dengo-admin; también a mano:
 *
 *   DATABASE_URL=… npx tsx scripts/import-phppos-sales.ts --sql=respaldo.sql --branch=CEN [--location=1] [--dry-run]
 *
 * - Cada venta conserva su fecha, cliente, vendedor (en la nota) y costo por línea.
 * - Sin caja, sin factura y SIN movimiento de inventario: la existencia importada ya es la de hoy.
 * - Al crédito → se cargan como pagadas (tipo contado, forma de pago crédito): lo que se debe
 *   hoy ya entró como «Saldo migrado» y el estado de cuenta solo suma ventas de tipo crédito.
 * - Nunca duplica: el número es AV-<id del sistema anterior> y las que ya existen se saltan.
 * - Las líneas se enlazan al producto por SKU (<sucursal>-<id>); si no existe, quedan con su nombre.
 * Al final imprime «@@RESUMEN {json}» para dengo-admin.
 */
import { readFileSync, existsSync } from 'node:fs'
import { prisma } from '../src/lib/prisma.js'
import { parseDump, isPhppos, planSales } from './phppos.js'

const args = Object.fromEntries(process.argv.slice(2).map(a => {
  const m = /^--([a-z-]+)(?:=(.*))?$/.exec(a)
  return m ? [m[1], m[2] ?? 'true'] : [a, 'true']
})) as { sql?: string; branch?: string; location?: string; 'dry-run'?: string }
const dry = args['dry-run'] === 'true'
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()

async function main() {
  if (!args.sql || !existsSync(args.sql) || !args.branch) { console.error('❌ Uso: --sql=respaldo.sql --branch=<código de sucursal> [--dry-run]'); process.exit(1) }
  const dump = parseDump(readFileSync(args.sql))
  if (!isPhppos(dump)) { console.error('❌ No parece un respaldo de PHP Point of Sale'); process.exit(1) }
  const code = args.branch.toUpperCase()
  const plan = planSales(dump, { branch: code, location: Number(args.location ?? 1) })
  console.log(`📄 ${plan.sales.length} ventas del ${plan.from} al ${plan.to}, Q${plan.total.toFixed(2)} (${plan.creditSales} al crédito, se cargan como pagadas)`)
  const sk = plan.skipped
  console.log(`   no se cargan: ${sk.deleted} borradas, ${sk.creditPayments} abonos, ${sk.returns} devoluciones, ${sk.returnLines} líneas devueltas${sk.suspended ? `, ${sk.suspended} suspendidas` : ''}${sk.otherLocation ? `, ${sk.otherLocation} de otra ubicación` : ''}`)

  const branch = await prisma.branch.findFirst({ where: { code: { equals: code, mode: 'insensitive' } }, select: { id: true } })
  if (!branch && !dry) { console.error(`❌ No existe la sucursal ${code}: importa primero el catálogo (la plantilla)`); process.exit(2) }
  const cashier = await prisma.user.findFirst({ where: { role: 'ADMIN' }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true } })
  if (!cashier && !dry) { console.error('❌ El sistema no tiene un usuario administrador'); process.exit(2) }

  const skus = [...new Set(plan.sales.flatMap(s => s.lines.map(l => l.sku)).filter((x): x is string => !!x))]
  const products = new Map((await prisma.product.findMany({ where: { sku: { in: skus } }, select: { id: true, sku: true } })).map(p => [p.sku!.toUpperCase(), p.id]))
  const customers = new Map<string, string>()
  for (const c of await prisma.customer.findMany({ select: { id: true, name: true } })) if (!customers.has(norm(c.name))) customers.set(norm(c.name), c.id)
  const existing = new Set((await prisma.sale.findMany({ where: { invoiceNumber: { in: plan.sales.map(s => s.number) } }, select: { invoiceNumber: true } })).map(s => s.invoiceNumber))

  const todo = plan.sales.filter(s => !existing.has(s.number))
  const lines = todo.flatMap(s => s.lines)
  const linked = lines.filter(l => l.sku && products.has(l.sku.toUpperCase())).length
  const missingCustomers = new Set(todo.filter(s => s.customer && !customers.has(norm(s.customer))).map(s => s.customer!))
  console.log(`🔗 ${linked} de ${lines.length} líneas ya tienen su producto en el sistema${dry && products.size === 0 ? ' (normal en la revisión: el catálogo aún no se ha importado; se enlazarán por SKU al importar)' : ''}`)
  if (missingCustomers.size) console.log(`⚠️  ${missingCustomers.size} clientes no están en el sistema (la venta queda sin cliente): ${[...missingCustomers].join(', ')}`)
  if (existing.size) console.log(`↩️  ${existing.size} ventas ya estaban cargadas (se saltan)`)

  let created = 0
  if (!dry) {
    for (let i = 0; i < todo.length; i += 50) {
      const chunk = todo.slice(i, i + 50)
      await prisma.$transaction(chunk.map(s => prisma.sale.create({
        data: {
          invoiceNumber: s.number,
          branchId: branch!.id,
          cashierId: cashier!.id,
          customerId: s.customer ? customers.get(norm(s.customer)) ?? null : null,
          subtotal: s.total, tax: 0, discount: 0, total: s.total,
          paymentMethod: s.method, saleType: 'CASH', isPaid: true, paidAmount: s.total,
          cashAmount: s.method === 'CASH' ? s.total : null,
          notes: `Venta del sistema anterior (Avances #${s.sourceId}). Vendió: ${s.seller}.${s.method === 'CREDIT' ? ' Fue al crédito; lo pendiente está en el saldo migrado.' : ''}`,
          createdAt: s.date,
          items: {
            create: s.lines.map(l => {
              const productId = l.sku ? products.get(l.sku.toUpperCase()) ?? null : null
              return {
                productId,
                customName: productId ? null : l.name.slice(0, 200),
                quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount, total: l.total, unitCost: l.unitCost,
              }
            }),
          },
        },
      })))
      created += chunk.length
    }
  }
  console.log(dry ? `🔍 Revisión: se cargarían ${todo.length} ventas` : `✅ ventas: ${created} cargadas, ${existing.size} ya existían`)
  console.log(`@@RESUMEN ${JSON.stringify({ ok: true, dry, summary: { historial: { nuevos: dry ? todo.length : created, existentes: existing.size, extra: Math.round(todo.reduce((a, s) => a + s.total, 0) * 100) / 100 } } })}`)
}

main().catch(e => { console.error('❌', e?.message ?? e); process.exit(1) }).finally(() => prisma.$disconnect())
