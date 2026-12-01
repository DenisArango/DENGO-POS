import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { prisma } from '../lib/prisma.js'
import { attachImageUrls, resolveIncomingImage } from '../lib/productImages.js'
import { log } from '../services/audit.service.js'
import { hasPermission, requirePermission } from '../lib/permissions.js'
import { resolveBranchScope } from '../lib/branch-scope.js'
import { multiWordSearch } from '../lib/search.js'
import { setStock } from '../services/inventory.service.js'

const variationSchema = z.object({
  id: z.string().optional(),
  // Mismos máximos que PRODUCT_VARIATIONS (NAME 500, BARCODE 50) y que el formulario
  name: z.string().trim().min(1, 'La variación necesita nombre').max(500, 'El nombre de la variación admite hasta 500 caracteres'),
  barcode: z.string().trim().max(50, 'El código SKU de la variación admite hasta 50 caracteres').optional(),
  conversionFactor: z.number().default(1),
  price: z.number().min(0),
  isDefault: z.boolean().default(false),
})

const productSchema = z.object({
  barcode: z.string().optional(),
  sku: z.string().optional(),
  name: z.string().min(1),
  brand: z.string().optional(),
  description: z.string().optional(),
  basePrice: z.number().min(0),
  cost: z.number().min(0),
  imageUrl: z.string().max(3_000_000).nullish(), // cap a base64 product photo well above what a reasonable image needs; nullish so clearing the image (null) round-trips, not just omitting it
  categoryId: z.string(),
  baseUnitId: z.string(),
  minStock: z.number().int().default(0),
  // Null/omitted = no ceiling, so the product is never flagged as sobrestock.
  maxStock: z.number().int().min(1).nullish(),
  variations: z.array(variationSchema).default([]),
})

const include = {
  category: true,
  baseUnit: true,
  variations: { orderBy: { isDefault: 'desc' as const } },
  altBarcodes: true,
}

// On a barcode P2002, tells the caller WHY it collided — if the existing
// holder is inactive (deleted), the real fix is usually reactivating it
// instead of creating a lookalike duplicate that starts over with no history.
async function findBarcodeHolder(barcode: string | undefined | null, excludeId?: string) {
  if (!barcode) return null
  return prisma.product.findFirst({
    where: { barcode, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { id: true, name: true, isActive: true },
  })
}
function barcodeConflictResponse(holder: { id: string; name: string; isActive: boolean } | null) {
  if (holder && !holder.isActive) {
    return {
      error: `El código de barras ya le pertenece a "${holder.name}", que está eliminado. Puedes reactivarlo en vez de crear uno nuevo.`,
      conflictingProduct: { id: holder.id, name: holder.name, isActive: false },
    }
  }
  return { error: 'El código de barras ya está registrado' }
}

export default async function productRoutes(fastify: FastifyInstance) {
  // GET /api/products
  fastify.get('/', { preHandler: [fastify.authenticate, requirePermission('inventory.view')] }, async (request, reply) => {
    const q = request.query as { search?: string; categoryId?: string; isActive?: string; page?: string; limit?: string; branchId?: string; catalog?: string; ids?: string }

    // ?catalog=1 — the POS's offline snapshot: EVERY active product with its
    // variations, lean (no images/stock). It used to call the plain list
    // below, which is capped at 50, so offline the cashier could only find the
    // first 50 products alphabetically — and the ones found carried whatever
    // variations existed when the POS was opened.
    if (q.catalog === '1') {
      const products = await prisma.product.findMany({
        where: { isActive: true },
        select: {
          id: true, name: true, barcode: true, sku: true, basePrice: true, cost: true, isActive: true,
          variations: { orderBy: { isDefault: 'desc' }, select: { id: true, productId: true, name: true, barcode: true, conversionFactor: true, price: true, isDefault: true } },
          altBarcodes: { select: { barcode: true } },
        },
        orderBy: { name: 'asc' },
      })
      return reply.send(products)
    }

    // ?ids=a,b,c — fresh copies of specific products (the POS refreshes the
    // cart's snapshots with this, so a variation created after a line was
    // added still shows up and sells with its own conversion factor).
    if (q.ids) {
      const ids = q.ids.split(',').map(s => s.trim()).filter(Boolean).slice(0, 200)
      const products = await prisma.product.findMany({ where: { id: { in: ids } }, include })
      return reply.send(products)
    }
    const where = {
      isActive: q.isActive === 'false' ? false : true,
      ...(q.categoryId ? { categoryId: q.categoryId } : {}),
      ...(q.search ? multiWordSearch(q.search, word => [
        { name: { contains: word, mode: 'insensitive' as const } },
        { barcode: { contains: word, mode: 'insensitive' as const } },
        { sku: { contains: word, mode: 'insensitive' as const } },
        { altBarcodes: { some: { barcode: { contains: word, mode: 'insensitive' as const } } } },
      ]) : {}),
    }

    // Product is a global catalog entity with no branchId of its own — real
    // stock lives on Inventory, scoped per branch. Without this join every
    // product listed here showed "stock: 0" (the Products page's own tallies
    // — Valor Inventario, Stock Bajo, Sin Stock — were silently wrong too).
    // ?branchId= lets the POS search show the stock of the branch it's
    // selling from (an admin otherwise gets the sum of every branch).
    const branchId = resolveBranchScope(request, q.branchId)
    const stockRows = await prisma.inventory.groupBy({
      by: ['productId'],
      where: branchId ? { branchId } : {},
      _sum: { quantity: true },
    })
    const stockByProduct = new Map(stockRows.map(r => [r.productId, Number(r._sum.quantity ?? 0)]))
    // Branch-scoped list + permission to see every branch → also send the
    // chain-wide total (the Products page shows "Sucursal 75 · Total 100").
    let totalByProduct: Map<string, number> | null = null
    if (branchId && hasPermission(request, 'inventory.viewAllBranches')) {
      const totalRows = await prisma.inventory.groupBy({ by: ['productId'], _sum: { quantity: true } })
      totalByProduct = new Map(totalRows.map(r => [r.productId, Number(r._sum.quantity ?? 0)]))
    }
    const withStock = <T extends { id: string }>(p: T) => ({
      ...p,
      stock: stockByProduct.get(p.id) ?? 0,
      ...(totalByProduct ? { totalStock: totalByProduct.get(p.id) ?? 0 } : {}),
    })

    // Paginated path — used by the Products management page. `page` is the
    // opt-in signal; every other caller (POS/Purchases/Transfers/Quotations/
    // SaleDetail product-search dropdowns) never sends it and keeps getting
    // the plain unbounded array below, unchanged.
    if (q.page) {
      const page = Math.max(1, parseInt(q.page, 10) || 1)
      const limit = Math.min(200, Math.max(1, parseInt(q.limit ?? '50', 10) || 50))
      const [products, total, statsRows] = await Promise.all([
        prisma.product.findMany({ where, include, orderBy: { name: 'asc' }, skip: (page - 1) * limit, take: limit }),
        prisma.product.count({ where }),
        // Stats reflect the whole active catalog regardless of search/category
        // filters (matches the page's prior behavior) — kept lean (no include)
        // since this can scan the full 10k+ row catalog.
        prisma.product.findMany({ where: { isActive: true }, select: { id: true, basePrice: true, minStock: true } }),
      ])

      let lowStock = 0, outOfStock = 0, totalValue = 0
      for (const p of statsRows) {
        const stock = stockByProduct.get(p.id) ?? 0
        if (stock === 0) outOfStock++
        else if (stock <= Number(p.minStock ?? 0)) lowStock++
        totalValue += stock * Number(p.basePrice ?? 0)
      }

      await attachImageUrls(products, request)
      return reply.send({
        data: products.map(withStock),
        total,
        page,
        limit,
        stats: { total: statsRows.length, lowStock, outOfStock, totalValue },
      })
    }

    // This path is only ever hit by the product-search typeaheads (POS/
    // Purchases/Transfers/Quotations/SaleDetail), always with `search` set —
    // capped so a broad query (e.g. a single common word) can't pull the
    // whole catalog over the wire. The dropdowns show a scrollable subset of
    // this, not a hard top-N cutoff.
    const products = await prisma.product.findMany({ where, include, orderBy: { name: 'asc' }, take: 50 })
    await attachImageUrls(products, request)
    return reply.send(products.map(withStock))
  })

  // GET /api/products/barcode/:code
  fastify.get('/barcode/:code', { preHandler: [fastify.authenticate, requirePermission('inventory.view')] }, async (request, reply) => {
    const { code } = request.params as { code: string }

    // Case-insensitive throughout — a scanner/keyboard-wedge or manual entry
    // can send different casing than what's stored, and "no encontrado" on a
    // real scan is confusing when the barcode is right there on the label.
    // Try product main barcode — this code is the BASE unit's own, so the
    // response always means "the base", never a guessed variation. This used
    // to fall back to `?? product.variations[0]` whenever nothing was marked
    // isDefault (which in practice is every product — nothing in the UI ever
    // sets isDefault true), so scanning a product's own barcode silently sold
    // whichever variation happened to be created first instead of the base,
    // with no way to scan back to the base at all once that started.
    const product = await prisma.product.findFirst({
      where: { barcode: { equals: code, mode: 'insensitive' }, isActive: true },
      include,
    })
    if (product) { await attachImageUrls([product], request); return reply.send({ product, variation: undefined }) }

    // Try variation barcode — here the scanned code unambiguously IS that
    // one variation's own, so (unlike above) resolving to it is correct.
    const variation = await prisma.productVariation.findFirst({
      where: { barcode: { equals: code, mode: 'insensitive' } },
      include: { product: { include } },
    })
    if (variation) { await attachImageUrls([variation.product], request); return reply.send({ product: variation.product, variation }) }

    // Try alternate barcodes — same as the main barcode: these belong to the
    // product itself (ProductBarcode has no variationId), not to any one
    // variation, so this also always means "the base".
    const altBarcode = await prisma.productBarcode.findFirst({
      where: { barcode: { equals: code, mode: 'insensitive' } },
      include: { product: { include } },
    })
    if (altBarcode) { await attachImageUrls([altBarcode.product], request); return reply.send({ product: altBarcode.product, variation: undefined }) }

    return reply.status(404).send({ error: 'Producto no encontrado' })
  })

  // GET /api/products/:id
  fastify.get('/:id', { preHandler: [fastify.authenticate, requirePermission('inventory.view')] }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const product = await prisma.product.findUnique({ where: { id }, include })
    if (!product) return reply.status(404).send({ error: 'Producto no encontrado' })
    await attachImageUrls([product], request)
    return reply.send(product)
  })

  // GET /api/products/:id/image — the photo itself (see lib/productImages.ts).
  // Public: an <img> can't send the bearer token, and a catalog photo isn't
  // sensitive. Not rate-limited: a page of thumbnails is many requests at
  // once from one store IP; each is a one-row lookup, and the browser caches
  // the answer for good (the URL's ?v= changes when the photo does).
  fastify.get('/:id/image', { config: { rateLimit: false } }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const row = await prisma.product.findUnique({ where: { id }, select: { imageUrl: true } })
    const src = row?.imageUrl
    if (!src) return reply.status(404).send({ error: 'Sin imagen' })
    const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(src)
    if (!m) return reply.redirect(src) // an external URL saved before photos were embedded
    const bytes = m[2] ? Buffer.from(m[3]!, 'base64') : Buffer.from(decodeURIComponent(m[3]!))
    return reply
      .header('Content-Type', m[1] || 'application/octet-stream')
      .header('Cache-Control', 'public, max-age=31536000, immutable')
      .header('Cross-Origin-Resource-Policy', 'cross-origin')
      .send(bytes)
  })

  // POST /api/products
  fastify.post('/', { preHandler: [fastify.authenticate, requirePermission('inventory.create')] }, async (request, reply) => {
    const body = productSchema.safeParse(request.body)
    if (!body.success) return reply.status(400).send({ error: body.error.issues[0]?.message ?? "Datos del producto inválidos", details: body.error.flatten() })
    if (!hasPermission(request, 'inventory.editPrice')) {
      // A creator without price rights still creates the product — just at Q0, an admin fills in pricing after.
      body.data.basePrice = 0
      body.data.cost = 0
    }

    const { variations, ...productData } = body.data
    // A duplicated product arrives with the original's photo URL: copy the photo.
    const img = await resolveIncomingImage(productData.imageUrl)
    if (img.set) productData.imageUrl = img.value
    else delete productData.imageUrl
    try {
      const product = await prisma.product.create({
        data: {
          ...productData,
          variations: { create: variations },
        },
        include,
      })

      // A product with literally no Inventory row anywhere (as opposed to
      // one sitting at quantity 0) used to be invisible on the Inventario
      // page — that page's list query is driven FROM the Inventory table
      // (a JOIN, for pagination/stats reasons), so with zero rows there was
      // nothing to join against. Seeding a 0-quantity row per active branch
      // up front means every product "exists" everywhere from the moment
      // it's created, same as it already behaves everywhere else in the app
      // (POS, reports, etc. all already fall back missing rows to 0).
      const branches = await prisma.branch.findMany({ where: { status: 'active' }, select: { id: true } })
      if (branches.length > 0) {
        await prisma.inventory.createMany({
          data: branches.map(b => ({ productId: product.id, branchId: b.id, quantity: 0 })),
          skipDuplicates: true,
        })
      }

      // The photo itself never goes in the audit log (it's up to MBs of base64).
      await log({ userId: request.user.id, action: 'CREATE', entity: 'Product', entityId: product.id, newValues: { ...productData, imageUrl: productData.imageUrl ? '[imagen]' : productData.imageUrl } })
      await attachImageUrls([product], request)
      return reply.status(201).send(product)
    } catch (err: any) {
      if (err.code === 'P2002') {
        const holder = await findBarcodeHolder(body.data.barcode)
        return reply.status(409).send(barcodeConflictResponse(holder))
      }
      throw err
    }
  })

  // PUT /api/products/bulk-category — reassigns many products to one
  // category in a single request, for the "select several, pick a new
  // category" flow in Products.tsx (ahead of /:id so this exact path wins
  // over the param route). A straight reassign, not an unassign-then-assign
  // — a product always keeps a categoryId (it's required on the model), so
  // there's no intermediate "uncategorized" state to pass through.
  fastify.put('/bulk-category', { preHandler: [fastify.authenticate, requirePermission('inventory.edit')] }, async (request, reply) => {
    const body = z.object({
      productIds: z.array(z.string()).min(1),
      categoryId: z.string(),
    }).safeParse(request.body)
    if (!body.success) return reply.status(400).send({ error: body.error.flatten() })

    const category = await prisma.category.findUnique({ where: { id: body.data.categoryId } })
    if (!category) return reply.status(404).send({ error: 'Categoría no encontrada' })

    const result = await prisma.product.updateMany({
      where: { id: { in: body.data.productIds } },
      data: { categoryId: body.data.categoryId },
    })
    await log({ userId: request.user.id, action: 'BULK_UPDATE', entity: 'Product', entityId: body.data.categoryId, newValues: { categoryId: body.data.categoryId, productIds: body.data.productIds } })
    return reply.send({ message: `${result.count} producto(s) reasignado(s)`, count: result.count })
  })

  // POST /api/products/bulk-delete — same soft delete as DELETE /:id, for a
  // whole selection at once. dryRun only reports which of them still hold
  // stock, so the UI can ask the clearInventory question once for the batch.
  fastify.post('/bulk-delete', { preHandler: [fastify.authenticate, requirePermission('inventory.delete')] }, async (request, reply) => {
    const body = z.object({
      productIds: z.array(z.string()).min(1).max(500),
      clearInventory: z.boolean().optional(),
      dryRun: z.boolean().optional(),
    }).safeParse(request.body)
    if (!body.success) return reply.status(400).send({ error: body.error.flatten() })
    const { productIds, clearInventory, dryRun } = body.data

    const stockRows = await prisma.inventory.findMany({
      where: { productId: { in: productIds }, quantity: { gt: 0 } },
      select: { productId: true, branchId: true, quantity: true },
    })
    if (dryRun) {
      const withStock = new Set(stockRows.map(r => r.productId))
      const totalUnits = stockRows.reduce((s, r) => s + Number(r.quantity), 0)
      return reply.send({ productsWithStock: withStock.size, totalUnits })
    }

    const result = await prisma.product.updateMany({ where: { id: { in: productIds }, isActive: true }, data: { isActive: false } })
    if (clearInventory) {
      for (const row of stockRows) {
        await setStock(row.productId, row.branchId, 0, {
          type: 'ADJUSTMENT',
          reason: 'Inventario puesto en 0 al eliminar el producto',
          performedById: request.user.id,
        })
      }
    }
    await log({ userId: request.user.id, action: 'BULK_DELETE', entity: 'Product', entityId: productIds[0]!, newValues: { productIds, clearInventory: !!clearInventory } })
    return reply.send({ message: `${result.count} producto(s) eliminado(s)`, count: result.count })
  })

  // PUT /api/products/:id
  fastify.put('/:id', { preHandler: [fastify.authenticate, requirePermission('inventory.edit')] }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const body = productSchema.partial().safeParse(request.body)
    if (!body.success) return reply.status(400).send({ error: body.error.issues[0]?.message ?? "Datos del producto inválidos", details: body.error.flatten() })
    if (!hasPermission(request, 'inventory.editPrice')) {
      delete body.data.basePrice
      delete body.data.cost
    }

    const { variations, ...productData } = body.data
    // The edit form sends back the photo URL it received: that means «unchanged».
    const img = await resolveIncomingImage(productData.imageUrl, id)
    if (img.set) productData.imageUrl = img.value
    else delete productData.imageUrl
    try {
      const old = await prisma.product.findUnique({ where: { id }, select: { basePrice: true, cost: true } })

      // Diffed by id instead of delete-everything-and-recreate: the old
      // deleteMany({}) + create(variations) nuked every variation row on
      // every save and rebuilt them with fresh ids, which Postgres rejected
      // outright (FK violation) the moment any one of them had a real
      // SaleItem/QuotationItem against it — blocking ANY edit to the product
      // (even unrelated fields) forever after its first sale. Now only
      // variations actually removed by the user are deleted; edited ones
      // update in place (keeping their id, so sale history stays valid) and
      // new ones are created — editing/adding keeps working after sales
      // exist, and only deleting a variation that's truly been sold against
      // still correctly fails.
      if (variations) {
        const existing = await prisma.productVariation.findMany({ where: { productId: id }, select: { id: true } })
        const incomingIds = new Set(variations.filter(v => v.id).map(v => v.id as string))
        const idsToDelete = existing.map(v => v.id).filter(eid => !incomingIds.has(eid))
        const toUpdate = variations.filter(v => v.id)
        const toCreate = variations.filter(v => !v.id)

        await prisma.$transaction(async (tx) => {
          if (idsToDelete.length > 0) {
            await tx.productVariation.deleteMany({ where: { id: { in: idsToDelete } } })
          }
          for (const v of toUpdate) {
            const { id: variationId, ...vData } = v
            await tx.productVariation.update({
              where: { id: variationId! },
              data: Object.fromEntries(Object.entries(vData).filter(([, val]) => val !== undefined)) as any,
            })
          }
          if (toCreate.length > 0) {
            await tx.productVariation.createMany({
              data: toCreate.map(v => Object.fromEntries(
                Object.entries({ ...v, productId: id }).filter(([, val]) => val !== undefined)
              )) as any,
            })
          }
        })
      }

      const product = await prisma.product.update({
        where: { id },
        data: Object.fromEntries(Object.entries(productData).filter(([, val]) => val !== undefined)) as any,
        include,
      })

      if (old && productData.basePrice !== undefined && Number(old.basePrice) !== productData.basePrice) {
        await prisma.priceHistory.create({
          data: { productId: id, field: 'BasePrice', oldValue: old.basePrice, newValue: productData.basePrice, changedById: request.user.id },
        })
      }
      if (old && productData.cost !== undefined && Number(old.cost) !== productData.cost) {
        await prisma.priceHistory.create({
          data: { productId: id, field: 'Cost', oldValue: old.cost, newValue: productData.cost, changedById: request.user.id },
        })
      }

      await log({ userId: request.user.id, action: 'UPDATE', entity: 'Product', entityId: id })
      await attachImageUrls([product], request)
      return reply.send(product)
    } catch (err: any) {
      if (err.code === 'P2025') return reply.status(404).send({ error: 'Producto no encontrado' })
      if (err.code === 'P2003') {
        return reply.status(409).send({ error: 'No se puede eliminar esta variante porque ya tiene ventas o cotizaciones asociadas' })
      }
      if (err.code === 'P2002') {
        const holder = await findBarcodeHolder(productData.barcode, id)
        return reply.status(409).send(barcodeConflictResponse(holder))
      }
      throw err
    }
  })

  // DELETE /api/products/:id — always a soft delete (isActive: false), never
  // touches Inventory on its own: a deactivated product just stops being
  // orderable/sellable, but its stock history and quantities elsewhere stay
  // intact for audit purposes. ?clearInventory=true additionally zeroes the
  // product's stock in every branch that has any (asked explicitly — the
  // frontend confirms this with the user first, since it's a real,
  // branch-wide inventory change, not just hiding the product).
  fastify.delete('/:id', { preHandler: [fastify.authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const { clearInventory } = request.query as { clearInventory?: string }
    if (!hasPermission(request, 'inventory.delete')) return reply.status(403).send({ error: 'Acceso denegado' })
    try {
      // Deliberately keeps the barcode — a deleted product can be reactivated
      // (see POST /:id/reactivate below) and should come back exactly as it
      // was, including its original code, not needing it re-typed. A barcode
      // collision against an inactive product is handled at create/edit time
      // instead (see the P2002 handler below), by pointing the user at
      // reactivating the existing one rather than silently freeing it here.
      await prisma.product.update({ where: { id }, data: { isActive: false } })

      if (clearInventory === 'true') {
        const rows = await prisma.inventory.findMany({ where: { productId: id, quantity: { gt: 0 } } })
        for (const row of rows) {
          await setStock(id, row.branchId, 0, {
            type: 'ADJUSTMENT',
            reason: 'Inventario puesto en 0 al eliminar el producto',
            performedById: request.user.id,
          })
        }
      }

      await log({ userId: request.user.id, action: 'DELETE', entity: 'Product', entityId: id })
      return reply.send({ message: 'Producto desactivado' })
    } catch {
      return reply.status(404).send({ error: 'Producto no encontrado' })
    }
  })

  // POST /api/products/:id/reactivate — undo a delete. Same permission as
  // delete itself (undoing it is the same tier of action). Inventory is
  // never touched here, even if the delete zeroed it with ?clearInventory —
  // that was an explicit, separate choice, not something reactivating should
  // silently reverse.
  fastify.post('/:id/reactivate', { preHandler: [fastify.authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string }
    if (!hasPermission(request, 'inventory.delete')) return reply.status(403).send({ error: 'Acceso denegado' })

    const existing = await prisma.product.findUnique({ where: { id }, select: { isActive: true, barcode: true } })
    if (!existing) return reply.status(404).send({ error: 'Producto no encontrado' })
    if (existing.isActive) return reply.status(400).send({ error: 'Este producto ya está activo' })

    // The barcode could have been handed to a different, genuinely new
    // active product in the meantime — reactivating would just re-collide,
    // so this needs to be a clear, actionable error instead of a raw P2002.
    if (existing.barcode) {
      const activeHolder = await prisma.product.findFirst({
        where: { barcode: existing.barcode, id: { not: id }, isActive: true },
        select: { name: true },
      })
      if (activeHolder) {
        return reply.status(409).send({
          error: `No se puede reactivar: el código de barras "${existing.barcode}" ahora lo usa "${activeHolder.name}". Cambia el código de uno de los dos productos primero.`,
        })
      }
    }

    const product = await prisma.product.update({ where: { id }, data: { isActive: true }, include })
    await log({ userId: request.user.id, action: 'UPDATE', entity: 'Product', entityId: id, newValues: { isActive: true, note: 'Producto reactivado' } })
    await attachImageUrls([product], request)
    return reply.send(product)
  })

  // ── Alternate barcodes ────────────────────────────────────────────────────

  // GET /api/products/:id/barcodes
  fastify.get('/:id/barcodes', { preHandler: [fastify.authenticate, requirePermission('inventory.view')] }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const barcodes = await prisma.productBarcode.findMany({ where: { productId: id }, orderBy: { barcode: 'asc' } })
    return reply.send(barcodes)
  })

  // POST /api/products/:id/barcodes
  fastify.post('/:id/barcodes', { preHandler: [fastify.authenticate, requirePermission('inventory.edit')] }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const body = z.object({ barcode: z.string().min(1), description: z.string().optional() }).safeParse(request.body)
    if (!body.success) return reply.status(400).send({ error: body.error.flatten() })
    try {
      const rec = await prisma.productBarcode.create({ data: { productId: id, ...body.data } })
      return reply.status(201).send(rec)
    } catch (err: any) {
      if (err.code === 'P2002') return reply.status(409).send({ error: 'Ese código de barras ya está registrado' })
      throw err
    }
  })

  // DELETE /api/products/:id/barcodes/:barcodeId
  fastify.delete('/:id/barcodes/:barcodeId', { preHandler: [fastify.authenticate] }, async (request, reply) => {
    const { barcodeId } = request.params as { id: string; barcodeId: string }
    if (!hasPermission(request, 'inventory.delete')) return reply.status(403).send({ error: 'Acceso denegado' })
    try {
      await prisma.productBarcode.delete({ where: { id: barcodeId } })
      return reply.send({ message: 'Código eliminado' })
    } catch {
      return reply.status(404).send({ error: 'Código no encontrado' })
    }
  })
}
