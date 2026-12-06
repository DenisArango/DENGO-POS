/**
 * Convierte el respaldo .sql de PHP Point of Sale (Avances Guatemala) a la plantilla DENGO.
 * Lo mismo que hace dengo-admin con el formato «Avances»; las reglas están en phppos.ts.
 *
 *   npx tsx scripts/convert-phppos.ts --sql=respaldo.sql --out=<carpeta> [--branch=CEN] [--location=1]
 *
 * Deja en --out: plantilla-dengo.xlsx, notas-migracion.md (para el documento de entrega),
 * logo.png y archivos/ (lo que guardaba el sistema).
 * El historial de ventas se carga después del catálogo con import-phppos-sales.ts.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, basename } from 'node:path'
import { parseDump, isPhppos, convertPhppos } from './phppos.js'

const args = Object.fromEntries(process.argv.slice(2).map(a => {
  const m = /^--([a-z-]+)(?:=(.*))?$/.exec(a)
  return m ? [m[1], m[2] ?? 'true'] : [a, 'true']
})) as { sql?: string; out?: string; branch?: string; location?: string }
if (!args.sql || !args.out) { console.error('Uso: npx tsx scripts/convert-phppos.ts --sql=respaldo.sql --out=<carpeta> [--branch=CEN] [--location=1]'); process.exit(1) }

const dump = parseDump(readFileSync(args.sql))
if (!isPhppos(dump)) { console.error('❌ No parece un respaldo de PHP Point of Sale (no hay tablas phppos_)'); process.exit(1) }
const r = convertPhppos(dump, { branch: args.branch ?? 'CEN', location: Number(args.location ?? 1), sourceName: basename(args.sql) })

mkdirSync(join(args.out, 'archivos'), { recursive: true })
writeFileSync(join(args.out, 'plantilla-dengo.xlsx'), r.xlsx)
writeFileSync(join(args.out, 'notas-migracion.md'), r.notes)
if (r.logo) writeFileSync(join(args.out, 'logo.png'), r.logo)
for (const f of r.files) writeFileSync(join(args.out, 'archivos', f.name), f.data)

const s = r.stats
console.log(`✓ ${join(args.out, 'plantilla-dengo.xlsx')}: ${s.products} productos, ${s.stock} unidades, ${s.customers} clientes (Q${s.debt.toFixed(2)} en saldos), ${s.suppliers} proveedores, ${s.sales} ventas de historial (Q${s.salesTotal.toFixed(2)})`)
console.log(`  provisionales ${s.provisional} · negativos ${s.negative} · sin precio ${s.noPrice} · categorías unidas ${s.mergedCats} · presentaciones reales ${s.realUnits}`)
console.log(`  validación: ${r.validation.errors.length} errores, ${r.validation.warnings.length} avisos`)
for (const e of r.validation.errors.slice(0, 20)) console.log(`  ❌ ${e.sheet} fila ${e.row} [${e.column}]: ${e.message}`)
for (const w of r.validation.warnings.slice(0, 20)) console.log(`  ⚠️  ${w.sheet}${w.row ? ` fila ${w.row}` : ''}: ${w.message}`)
