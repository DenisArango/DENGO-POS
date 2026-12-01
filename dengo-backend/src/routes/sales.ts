import type { FastifyInstance } from 'fastify'
import { notifyTeacherLater } from '../lib/webPush.js'
import { z } from 'zod'
import { prisma } from '../lib/prisma.js'
import { updateStock, getConversionFactors } from '../services/inventory.service.js'
import { log } from '../services/audit.service.js'
import { canAccessBranch } from '../lib/branch-scope.js'
import { hasPermission, requirePermission } from '../lib/permissions.js'
import { certifySale, voidSaleFel, schoolReceiver } from '../lib/fel.js'
import { looksLikeRealNit } from '../lib/nit.js'
import { generateAccessNumber } from '../lib/fel/sat-rules.js'
import { parseBusinessDateParam, getBusinessDayBounds } from '../lib/timezone.js'
import { resolveOpenRegisterId, refreshClosedRegisterTotals } from './cash-registers.js'
import { saleLineCost, saleBaseUnitCost, currentUnitCosts } from '../lib/saleCost.js'
import { alertNewSale } from '../lib/staffAlerts.js'
import { checkCoupon, computePromotion } from '../lib/promotions.js'

// Whether a sale may still be moved to another till: its own till must still
// be open (once closed, that day's count is final). A sale with no till at all
// can be assigned one only on the day it was made.
async function registerMoveCheck(sale: { cashRegisterId: string | null; createdAt: Date }): Promise<{ ok: true } | { ok: false; error: string }> {
  if (sale.cashRegisterId) {
    const current = await prisma.cashRegister.findUnique({ where: { id: sale.cashRegisterId }, select: { status: true } })
    if (current && current.status !== 'OPEN') {
      return { ok: false, error: 'La caja de esta venta ya se cerró — ya no se puede cambiar de caja.' }
    }
    return { ok: true }
  }
  const today = getBusinessDayBounds()
  if (sale.createdAt < today.start) {
    return { ok: false, error: 'Esta venta no es de hoy — solo se puede asignar caja a ventas del día.' }
  }
  return { ok: true }
}

// A line is a catalog product (productId) OR a product typed in that isn't
// in the catalog (customName): no stock movement, no per-product tracking,
// its cost is whatever the cashier/provider entered (or 0).
const saleItemSchema = z.object({
  productId: z.string().min(1).optional(),
  customName: z.string().trim().min(1).max(200).optional(),
  variationId: z.string().optional(),
  quantity: z.number().min(0.001),
  unitPrice: z.number().min(0),
  discount: z.number().min(0).max(1).default(0),
  total: z.number().min(0),
  unitCost: z.number().min(0).optional(), // only used for custom lines
  // Coupon share of this line (see lib/promotions.ts). Re-checked below.
  promoDiscount: z.number().min(0).optional(),
}).refine(i => !!i.productId !== !!i.customName, { message: 'Cada línea necesita un producto del catálogo o un nombre' })

type SaleItemInput = z.infer<typeof saleItemSchema>
const catalogItems = <T extends { productId?: string | null | undefined }>(items: T[]) =>
  items.filter((i): i is T & { productId: string } => !!i.productId)

/** Name of a line for documents (FEL, receipts): product · presentation, or the typed-in name. */
// What the POS needs back about a factura right after checkout (receipt).
const FEL_SELECT = {
  felStatus: true, felError: true, felUuid: true, felAuthNumber: true, felSatSerie: true, felSatNumber: true,
  felAccessNumber: true, felIssuedAt: true,
  felCertifiedAt: true, felPdfUrl: true, felCertifierName: true, felCertifierNit: true, felEnvironment: true, felDocType: true,
  buyerNit: true, buyerName: true,
} as const

function lineDescription(item: { customName?: string | null; productId?: string | null; product?: { name?: string } | null; variation?: { name?: string; isDefault?: boolean } | null }) {
  if (item.customName) return item.customName
  const base = item.product?.name ?? item.productId ?? 'Producto'
  return item.variation && !item.variation.isDefault ? `${base} (${item.variation.name})` : base
}

/** Current catalog sale price per product:variation (for the "no combina" check). */
async function catalogPrices(items: { productId?: string | null | undefined; variationId?: string | null | undefined }[]) {
  const ids = [...new Set(items.map(i => i.productId).filter((x): x is string => !!x))]
  const out = new Map<string, number>()
  if (ids.length === 0) return out
  const products = await prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, basePrice: true, variations: { select: { id: true, price: true } } } })
  for (const p of products) {
    out.set(`${p.id}:`, Number(p.basePrice))
    for (const v of p.variations) out.set(`${p.id}:${v.id}`, Number(v.price))
  }
  return out
}

/** Frozen unit cost per line: catalog cost today, or the typed cost for a custom line. */
function lineUnitCost(item: SaleItemInput, catalogCosts: Map<string, number>) {
  if (!item.productId) return item.unitCost ?? 0
  return catalogCosts.get(`${item.productId}:${item.variationId ?? ''}`) ?? 0
}

const createSaleSchema = z.object({
  branchId: z.string(),
  customerId: z.string({ required_error: 'Selecciona un cliente antes de cobrar' }),
  cashRegisterId: z.string({ required_error: 'Selecciona una caja antes de cobrar' }),
  items: z.array(saleItemSchema).min(1),
  subtotal: z.number().min(0),
  tax: z.number().min(0).default(0),
  discount: z.number().min(0).default(0),
  total: z.number().min(0),
  paymentMethod: z.enum(['CASH', 'CARD', 'TRANSFER', 'MIXED', 'CREDIT']),
  saleType: z.enum(['CASH', 'CREDIT']).default('CASH'),
  dueDate: z.string().optional(),
  notes: z.string().optional(),
  // Payment breakdown
  cashAmount: z.number().min(0).optional(),
  cardAmount: z.number().min(0).optional(),
  cardReference: z.string().optional(),
  transferAmount: z.number().min(0).optional(),
  transferDocumentNumber: z.string().optional(),
  // Factura (Guatemala FEL) — discretionary, off by default. When true the
  // buyer's NIT/name are required (they default to the selected customer's
  // but can be overridden here, since who's billed isn't always who's buying).
  requiresInvoice: z.boolean().default(false),
  buyerNit: z.string().optional(),
  buyerName: z.string().optional(),
  // Set only by the offline queue (see dengo-frontend/src/lib/offlineDb.ts) —
  // lets a retried sync POST be replayed safely instead of double-creating.
  clientRequestId: z.string().optional(),
  // FEL contingency, offline queue only: the POS printed a "Documento en
  // contingencia" with this Numero de Acceso at felIssuedAt (lib/fel/sat-rules.ts).
  felAccessNumber: z.string().regex(/^[1-9]\d{8}$/).optional(),
  felIssuedAt: z.string().datetime({ offset: true }).optional(),
  // Website coupon (scanned QR/barcode or typed code), single use.
  couponCode: z.string().max(300).optional(),
}).refine(
  data => {
    if (data.paymentMethod !== 'MIXED') return true
    const parts = (data.cashAmount ?? 0) + (data.cardAmount ?? 0) + (data.transferAmount ?? 0)
    return Math.abs(parts - data.total) < 0.01
  },
  { message: 'La suma de cashAmount + cardAmount + transferAmount debe ser igual al total en una venta mixta', path: ['paymentMethod'] },
)

// Base include — uses only columns guaranteed to exist (pre-migration).
// Fields added in migration_v2 (cashRegister.name/registerNumber, creditPayments)
// are fetched separately to avoid crashing when Prisma client hasn't been regenerated yet.
const saleInclude = {
  branch: true,
  cashier: { select: { id: true, name: true, role: true } },
  customer: true,
  cashRegister: { select: { id: true } },          // only id — safe on old Prisma client
  items: {
    include: {
      product: { select: { id: true, name: true, barcode: true, cost: true } },
      variation: { select: { id: true, name: true, conversionFactor: true, price: true, isDefault: true } },
    },
  },
  coupon: { select: { code: true, name: true, phone: true, promotion: { select: { id: true, name: true } } } },
}

// Try to enrich a sale with the new-column data; silently skips if columns/tables are missing
async function enrichSale(sale: any): Promise<any> {
  // Calculate per-item profit and total saleProfit
  const items = (sale.items ?? []).map((item: any) => {
    const cost = saleBaseUnitCost(item)
    const convFactor = Number(item.variation?.conversionFactor ?? 1)
    const revenue = Number(item.total)
    const totalCost = saleLineCost(item)
    return { ...item, cost, convFactor, totalCost, profit: revenue - totalCost }
  })
  // Item totals sum to the pre-header-discount subtotal, so Sale.discount must be
  // subtracted once here — see reports.ts sales-history for the same fix and why.
  const saleProfit = items.reduce((s: number, i: any) => s + i.profit, 0) - Number(sale.discount ?? 0)

  let cashRegisterInfo = sale.cashRegister ? { id: sale.cashRegister.id } : null
  let creditPayments: any[] = []

  // Try fetching extended cashRegister info (name/registerNumber added in migration_v2)
  try {
    if (sale.cashRegister?.id) {
      const cr = await prisma.cashRegister.findUnique({
        where: { id: sale.cashRegister.id },
        select: { id: true, name: true, registerNumber: true },
      })
      cashRegisterInfo = cr
    }
  } catch { /* migration_v2 columns not yet available */ }

  // Try fetching credit payments (table added in migration_v2)
  try {
    creditPayments = await (prisma as any).creditPayment.findMany({
      where: { saleId: sale.id },
      include: { paidBy: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'asc' },
    })
  } catch { /* CREDIT_PAYMENTS table not yet available */ }

  return { ...sale, items, saleProfit, cashRegister: cashRegisterInfo, creditPayments }
}

// Turns an already-created sale into an invoiced one — distinct from
// createSaleSchema's requiresInvoice path (invoice requested at checkout
// time). Used both by the single-sale action (SaleDetail.tsx "Generar
// factura") and the bulk action (SalesHistoryReport.tsx multi-select).
// Sales converted from a Portal Escolar quotation are never invoiced at
// creation time, so this is their only path to a factura.
async function generateInvoiceForSale(
  saleId: string,
  userId: string,
  overrides?: { buyerNit?: string | undefined; buyerName?: string | undefined },
): Promise<{ ok: true; sale: any } | { ok: false; error: string }> {
  const sale = await prisma.sale.findUnique({
    where: { id: saleId },
    include: { customer: true, quotation: { select: { id: true, portalOrder: { select: { school: { select: { name: true, nit: true, invoiceName: true, address: true } } } } } } },
  })
  if (!sale) return { ok: false, error: 'Venta no encontrada' }
  if (sale.isVoided) return { ok: false, error: 'No se puede facturar una venta anulada' }
  if (sale.requiresInvoice) return { ok: false, error: 'Esta venta ya tiene factura' }

  // Portal orders are billed to the school (its NIT), not the quotation's customer.
  const school = schoolReceiver(sale)
  const buyerNit = overrides?.buyerNit?.trim() || school?.nit || sale.customer?.nit
  const buyerName = overrides?.buyerName?.trim() || school?.name || sale.customer?.name
  if (!looksLikeRealNit(buyerNit)) {
    return { ok: false, error: `Se necesita un NIT válido — ${sale.customer?.name ?? 'el cliente'} no tiene uno registrado` }
  }

  const reserved = await prisma.$transaction(async (tx) => {
    const branch = await tx.branch.update({
      where: { id: sale.branchId },
      data: { invoiceNextNumber: { increment: 1 } },
      select: { invoiceSeries: true, invoiceNextNumber: true },
    })
    const invoiceSeries = branch.invoiceSeries
    const invoiceSeqNumber = branch.invoiceNextNumber - 1 // the number reserved for *this* sale
    await tx.sale.update({
      where: { id: saleId },
      data: Object.fromEntries(Object.entries({
        requiresInvoice: true, invoiceSeries, invoiceSeqNumber, buyerNit, buyerName, felStatus: 'PENDING',
      }).filter(([, v]) => v !== undefined)) as any,
    })
    return { invoiceSeries, invoiceSeqNumber }
  })

  // Certification is external I/O — deliberately outside the DB transaction
  // above (never hold row locks on a network call), same as at sale creation.
  // It never fails the action: the factura stays PENDING/FAILED with a reason.
  await certifySale(saleId)
  const final = await prisma.sale.findUniqueOrThrow({ where: { id: saleId }, include: saleInclude })

  // If this sale came from a Portal Escolar quotation, that order's status
  // was stuck at QUOTED forever with no signal that it ever got billed —
  // updateMany (not update) because a sale not tied to any portal order
  // simply matches zero rows here, which is the normal case.
  if (sale.quotation) {
    await prisma.portalOrder.updateMany({ where: { quotationId: sale.quotation.id }, data: { status: 'INVOICED' } })
    const billed = await prisma.portalOrder.findMany({ where: { quotationId: sale.quotation.id }, select: { id: true, teacherId: true, orderNumber: true } })
    for (const o of billed) {
      notifyTeacherLater(o.teacherId, { title: `Tu pedido ${o.orderNumber} fue facturado`, body: 'El proveedor te enviará la factura por Mensajes.', url: `/orders/${o.id}`, tag: `order-${o.id}` })
    }
  }

  await log({
    userId, action: 'GENERATE_INVOICE', entity: 'Sale', entityId: saleId,
    newValues: { invoiceSeries: reserved.invoiceSeries, invoiceSeqNumber: reserved.invoiceSeqNumber, buyerNit },
  })
  return { ok: true, sale: await enrichSale(final) }
}

export default async function salesRoutes(fastify: FastifyInstance) {
  // GET /api/sales
  fastify.get('/', { preHandler: [fastify.authenticate, requirePermission('sales.view')] }, async (request, reply) => {
    const q = request.query as {
      branchId?: string; from?: string; to?: string; cashRegisterId?: string
      paymentMethod?: string; saleType?: string; search?: string; customerId?: string
      includeVoided?: string
    }

    // Non-admins are restricted to their own branch
    const branchId = request.user.role !== 'ADMIN' ? request.user.branchId : (q.branchId ?? undefined)

    const sales = await prisma.sale.findMany({
      where: {
        isVoided: q.includeVoided === 'true' ? undefined : false,
        ...(branchId ? { branchId } : {}),
        ...(q.cashRegisterId ? { cashRegisterId: q.cashRegisterId } : {}),
        ...(q.customerId ? { customerId: q.customerId } : {}),
        ...(q.paymentMethod ? { paymentMethod: q.paymentMethod as any } : {}),
        ...(q.saleType ? { saleType: q.saleType as any } : {}),
        ...(q.from || q.to ? {
          createdAt: {
            ...(q.from ? { gte: parseBusinessDateParam(q.from) } : {}),
            ...(q.to ? { lte: parseBusinessDateParam(q.to) } : {}),
          },
        } : {}),
        ...(q.search ? {
          OR: [
            { invoiceNumber: { contains: q.search, mode: 'insensitive' } },
            { customer: { name: { contains: q.search, mode: 'insensitive' } } },
            // Lets staff paste the "Ref." printed on an offline-generated
            // receipt (see ThermalReceipt.tsx) straight into search to find
            // the real sale/correlativo it became once synced.
            { clientRequestId: { contains: q.search, mode: 'insensitive' } },
          ],
        } : {}),
      },
      include: saleInclude,
      orderBy: { createdAt: 'desc' },
      take: 500,
    })
    // Enrich first sale to get cashRegister name — skip bulk enrich for perf (name/registerNumber
    // come from cashRegisterId join below per-record only when migration is done)
    const enriched = sales.map((sale: any) => {
      const items = (sale.items ?? []).map((item: any) => {
        const totalCost = saleLineCost(item)
        return { ...item, totalCost, profit: Number(item.total) - totalCost }
      })
      const saleProfit = items.reduce((s: number, i: any) => s + i.profit, 0) - Number(sale.discount ?? 0)
      return { ...sale, items, saleProfit }
    })
    return reply.send(enriched)
  })

  // GET /api/sales/:id
  fastify.get('/:id', { preHandler: [fastify.authenticate, requirePermission('sales.view')] }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const sale = await prisma.sale.findUnique({ where: { id }, include: saleInclude })
    if (!sale) return reply.status(404).send({ error: 'Venta no encontrada' })
    if (!canAccessBranch(request, sale.branchId)) return reply.status(403).send({ error: 'Acceso denegado' })
    return reply.send(await enrichSale(sale))
  })

  // POST /api/sales  (complete a sale)
  fastify.post('/', { preHandler: [fastify.authenticate, requirePermission('sales.create')] }, async (request, reply) => {
    const body = createSaleSchema.safeParse(request.body)
    if (!body.success) return reply.status(400).send({ error: body.error.flatten() })
    if (!canAccessBranch(request, body.data.branchId)) return reply.status(403).send({ error: 'Acceso denegado' })

    const data = body.data

    // The POS only sells catalog products. Lines outside the catalog exist
    // only through quotations and teacher-portal orders, which become sales
    // via POST /quotations/:id/convert (not this endpoint).
    if (data.items.some(i => !i.productId)) {
      return reply.status(400).send({ error: 'En el punto de venta solo se pueden vender productos del catálogo. Los productos fuera del catálogo van por cotización.' })
    }

    // Idempotent replay: a synced offline sale may legitimately be POSTed
    // twice (the first response was lost to the same outage that queued it).
    // Returning the existing sale — not an error, not a second sale — is
    // what makes retrying safe.
    if (data.clientRequestId) {
      const existing = await prisma.sale.findUnique({ where: { clientRequestId: data.clientRequestId }, include: saleInclude })
      if (existing) return reply.status(200).send(existing)
    }

    // Every check below follows the same rule: a sale replayed from the
    // offline queue (clientRequestId set) already physically happened — the
    // cashier handed over the product and took the cash/card/credit looking
    // at the customer in front of them, not at this endpoint. Rejecting it
    // here doesn't undo that; it just orphans a real transaction in the
    // local queue forever with no way to ever record it. So none of these
    // ever hard-reject an offline replay — each one is saved as-is and the
    // anomaly is logged to Auditoría (DESCUADRE_OFFLINE) for a human to
    // review, informational rather than corrective. A *direct* API call
    // (no clientRequestId) still gets the hard rejection — that path has no
    // "already happened" excuse.
    const isOfflineReplay = !!data.clientRequestId
    const offlineDiscrepancies: string[] = []

    // Register — one physical till can be open on several devices at once
    // (see resolveOpenRegisterId). A device still holding a session another
    // device already closed gets its sale moved onto the open session of
    // that same register, so it's counted at close instead of being lost.
    let effectiveRegisterId = data.cashRegisterId
    const resolvedRegister = await resolveOpenRegisterId(data.cashRegisterId, data.branchId)
    if (resolvedRegister) {
      effectiveRegisterId = resolvedRegister.id
    } else if (!isOfflineReplay) {
      return reply.status(409).send({ error: 'La caja seleccionada ya fue cerrada — abre la caja de nuevo o selecciona otra antes de cobrar', code: 'REGISTER_CLOSED' })
    } else {
      offlineDiscrepancies.push('La caja de esta venta ya estaba cerrada al sincronizar y no había otra sesión abierta de esa caja — la venta no entra en ningún cierre, revísala manualmente')
    }

    // Stock — the POS UI already blocks adding an out-of-stock item to the
    // cart, but stock can change between "add to cart" and "checkout"
    // (another register selling the last unit).
    const inventoryRows = await prisma.inventory.findMany({
      where: { branchId: data.branchId, productId: { in: catalogItems(data.items).map(i => i.productId) } },
      include: { product: { select: { name: true } } },
    })
    const stockByProduct = new Map(inventoryRows.map(inv => [inv.productId, { qty: Number(inv.quantity), name: inv.product.name }]))
    const checkConvFactors = await getConversionFactors(data.items.map(i => i.variationId))
    for (const item of catalogItems(data.items)) {
      const convFactor = item.variationId ? (checkConvFactors.get(item.variationId) ?? 1) : 1
      const effectiveQty = item.quantity * convFactor
      const qtyLabel = convFactor !== 1 ? `${item.quantity} (${effectiveQty} unidades base)` : String(item.quantity)
      const stock = stockByProduct.get(item.productId)
      const available = stock?.qty ?? 0
      if (available < effectiveQty) {
        if (!isOfflineReplay) {
          return reply.status(400).send({
            error: `Stock insuficiente de "${stock?.name ?? item.productId}": disponible ${available}, solicitado ${qtyLabel}`,
          })
        }
        offlineDiscrepancies.push(`Stock de "${stock?.name ?? item.productId}" quedó en descubierto (disponible ${available}, vendido ${qtyLabel})`)
      }
    }

    // Customer — normally required, but a sale can be deleted... a *customer*
    // can be deleted between the offline sale and this sync. effectiveCustomerId
    // (not data.customerId) is what actually gets saved from here on.
    const customer = data.customerId ? await prisma.customer.findUnique({ where: { id: data.customerId } }) : null
    let effectiveCustomerId: string | undefined = data.customerId
    if (data.customerId && !customer) {
      if (!isOfflineReplay) return reply.status(404).send({ error: 'Cliente no encontrado' })
      offlineDiscrepancies.push(`Cliente original (ID ${data.customerId}) ya no existe — venta guardada sin cliente asociado`)
      effectiveCustomerId = undefined
    }

    // Credit sales require the customer to actually be allowed credit — the
    // POS UI already hides the "Crédito" option otherwise, but re-check here
    // since nothing previously stopped a direct API call from bypassing it.
    // creditUsed still gets incremented below even when over the limit or
    // disabled — the limit/toggle governs whether a *new* credit sale should
    // be allowed to start, not whether one that already happened counts.
    if (data.saleType === 'CREDIT') {
      if (!customer) {
        if (!isOfflineReplay) return reply.status(400).send({ error: 'Se necesita un cliente para venta a crédito' })
        offlineDiscrepancies.push('Venta a crédito sin cliente válido — no se pudo aplicar a ningún saldo, requiere revisión manual')
      } else {
        if (!customer.creditEnabled) {
          if (!isOfflineReplay) return reply.status(400).send({ error: `${customer.name} no tiene crédito habilitado` })
          offlineDiscrepancies.push(`${customer.name} no tiene crédito habilitado (se desactivó después de esta venta, o no debió haberse permitido) — venta a crédito guardada de todas formas`)
        }
        if (customer.creditLimitEnabled) {
          const available = Number(customer.creditLimit) - Number(customer.creditUsed)
          if (data.total > available) {
            if (!isOfflineReplay) return reply.status(400).send({ error: `Crédito insuficiente: disponible Q${available.toFixed(2)}, venta Q${data.total.toFixed(2)}` })
            offlineDiscrepancies.push(`Crédito de ${customer.name} quedó sobregirado: disponible Q${available.toFixed(2)}, venta Q${data.total.toFixed(2)}`)
          }
        }
      }
    }

    // Factura is discretionary and off by default — see lib/fel.ts. When
    // requested, a real buyer NIT is required (the customer's own, or an
    // override for whoever the invoice is actually billed to). Missing one
    // doesn't invalidate the SALE, only whether a factura can be generated
    // for it right now — an offline replay just saves it as a plain recibo
    // instead; the factura can still be generated manually later (see
    // generateInvoiceForSale) once the NIT is fixed.
    let buyerNit: string | undefined
    let buyerName: string | undefined
    let requiresInvoice = data.requiresInvoice
    let contingency: { felAccessNumber: string; felIssuedAt: Date; felContingencyReason: string } | undefined
    if (isOfflineReplay && data.requiresInvoice && data.felAccessNumber) {
      const printedAt = data.felIssuedAt ? new Date(data.felIssuedAt) : new Date()
      const taken = await prisma.sale.findUnique({ where: { felAccessNumber: data.felAccessNumber }, select: { id: true } })
      contingency = {
        felAccessNumber: taken ? generateAccessNumber() : data.felAccessNumber,
        felIssuedAt: printedAt.getTime() > Date.now() ? new Date() : printedAt,
        felContingencyReason: 'Venta hecha sin conexión con el servidor',
      }
      if (taken) offlineDiscrepancies.push(`El No. de acceso ${data.felAccessNumber} impreso en contingencia ya lo tenía otra venta; se certificará con ${contingency.felAccessNumber} — avisa al cliente`)
    }
    if (requiresInvoice) {
      buyerNit = data.buyerNit?.trim() || customer?.nit || undefined
      buyerName = data.buyerName?.trim() || customer?.name
      if (!looksLikeRealNit(buyerNit)) {
        if (!isOfflineReplay) return reply.status(400).send({ error: 'Se necesita un NIT válido para generar factura — el cliente no tiene uno registrado' })
        offlineDiscrepancies.push(`Se pidió factura pero no había NIT válido — se guardó como recibo; genera la factura manualmente después de corregir el NIT${data.felAccessNumber ? ` (el cliente se llevó un documento en contingencia con No. de acceso ${data.felAccessNumber}, que no se certificará)` : ''}`)
        requiresInvoice = false
        buyerNit = undefined
        buyerName = undefined
      }
    }

    // Coupon: the discount the POS shows came from /api/website/coupons/validate;
    // here it's recomputed from the lines and must match, so nobody can send
    // a bigger discount than the offer gives.
    let couponPlan: { id: string; total: number; lines: number[]; customerId: string | null } | null = null
    if (data.couponCode) {
      const check = await checkCoupon(data.couponCode, data.branchId)
      if (!check.ok) {
        if (!isOfflineReplay) return reply.status(422).send({ error: check.error, code: 'COUPON_' + check.code })
        offlineDiscrepancies.push(`Cupón ${data.couponCode} no se pudo canjear al sincronizar: ${check.error} — la venta quedó con el descuento que se cobró`)
      } else {
        const promo = check.coupon.promotion
        const lines = data.items.map(i => ({ productId: i.productId ?? '', variationId: i.variationId ?? null, quantity: i.quantity, unitPrice: i.unitPrice, discount: i.discount }))
        const r = await computePromotion(promo, lines)
        const sent = data.items.map(i => i.promoDiscount ?? 0)
        const fail = (msg: string) => {
          if (!isOfflineReplay) return reply.status(409).send({ error: msg, code: 'COUPON_MISMATCH' })
          offlineDiscrepancies.push(`Cupón ${check.coupon.code}: ${msg}`)
          return null
        }
        if (!r.ok) {
          const res = fail(r.error); if (res) return res
        } else if (r.lines.some((v, k) => Math.abs(v - (sent[k] ?? 0)) > 0.02)) {
          const res = fail('El descuento del cupón ya no coincide con la venta. Vuelve a aplicar el cupón.'); if (res) return res
        } else {
          if (!promo.allowManualDiscount) {
            // The offer doesn't combine: lines it covers must be at full
            // catalog price, with no manual discount.
            const elig = data.items.filter((_, k) => r.eligible[k])
            const prices = await catalogPrices(elig)
            const bad = elig.find(i => i.discount > 0 || i.unitPrice + 0.005 < (prices.get(`${i.productId}:${i.variationId ?? ''}`) ?? 0))
            if (bad) {
              const res = fail('Esta oferta no se combina con descuentos manuales: quita el descuento o el cambio de precio de los productos de la oferta.'); if (res) return res
            }
          }
          if (!couponPlan && (r.ok)) couponPlan = { id: check.coupon.id, total: r.total, lines: r.lines, customerId: check.coupon.customerId }
        }
      }
    }

    const unitCosts = await currentUnitCosts(catalogItems(data.items))

    const sale = await prisma.$transaction(async (tx) => {
      // Claim the coupon first: two registers scanning the same coupon at
      // the same instant — only one gets it.
      if (couponPlan) {
        const claimed = await tx.promotionCoupon.updateMany({
          where: { id: couponPlan.id, status: 'ISSUED' },
          data: {
            status: 'REDEEMED', redeemedAt: new Date(), branchId: data.branchId, redeemedById: request.user.id,
            discountAmount: couponPlan.total, customerId: couponPlan.customerId ?? effectiveCustomerId ?? null,
          },
        })
        if (claimed.count === 0) {
          if (!isOfflineReplay) throw Object.assign(new Error('Este cupón se acaba de usar en otra venta'), { statusCode: 409 })
          offlineDiscrepancies.push('El cupón ya se había usado en otra venta al sincronizar — esta venta quedó sin cupón asociado')
          couponPlan = null
        }
      }

      let invoiceSeries: string | undefined
      let invoiceSeqNumber: number | undefined
      if (requiresInvoice) {
        const branch = await tx.branch.update({
          where: { id: data.branchId },
          data: { invoiceNextNumber: { increment: 1 } },
          select: { invoiceSeries: true, invoiceNextNumber: true },
        })
        invoiceSeries = branch.invoiceSeries
        invoiceSeqNumber = branch.invoiceNextNumber - 1 // the number reserved for *this* sale
      }

      // Plain receipt correlativo — atomic per-branch increment, same
      // pattern as the FEL counter above but independent of it, so it keeps
      // numbering every sale (recibo or factura) regardless of FEL status.
      const receiptBranch = await tx.branch.update({
        where: { id: data.branchId },
        data: { receiptNextNumber: { increment: 1 } },
        select: { receiptSeries: true, receiptNextNumber: true },
      })
      const receiptSeqNumber = receiptBranch.receiptNextNumber - 1
      const invoiceNumber = `${receiptBranch.receiptSeries || 'REC'}-${receiptSeqNumber}`

      const created = await tx.sale.create({
        data: {
          invoiceNumber,
          clientRequestId: data.clientRequestId,
          branchId: data.branchId,
          cashierId: request.user.id,
          customerId: effectiveCustomerId,
          cashRegisterId: effectiveRegisterId,
          subtotal: data.subtotal,
          tax: data.tax,
          discount: data.discount,
          total: data.total,
          paymentMethod: data.paymentMethod,
          saleType: data.saleType,
          dueDate: data.dueDate ? new Date(data.dueDate) : undefined,
          isPaid: data.saleType === 'CASH',
          notes: data.notes,
          cashAmount: data.cashAmount,
          cardAmount: data.cardAmount,
          cardReference: data.cardReference,
          transferAmount: data.transferAmount,
          transferDocumentNumber: data.transferDocumentNumber,
          requiresInvoice,
          invoiceSeries,
          invoiceSeqNumber,
          buyerNit,
          buyerName,
          felStatus: requiresInvoice ? 'PENDING' : 'NONE',
          ...(requiresInvoice && contingency ? contingency : {}),
          ...(couponPlan ? { couponId: couponPlan.id, promoDiscount: couponPlan.total } : {}),
          items: {
            create: data.items.map((item, k) => ({
              productId: item.productId ?? null,
              customName: item.productId ? null : item.customName!,
              variationId: item.productId ? item.variationId : undefined,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              discount: item.discount,
              total: item.total,
              unitCost: lineUnitCost(item, unitCosts),
              promoDiscount: couponPlan && (couponPlan.lines[k] ?? 0) > 0 ? couponPlan.lines[k] : null,
            })),
          },
        },
        include: saleInclude,
      })

      if (data.saleType === 'CREDIT' && effectiveCustomerId) {
        await tx.customer.update({
          where: { id: effectiveCustomerId },
          data: { creditUsed: { increment: data.total } },
        })
      }

      return created
    })

    // tx.sale.create's return type doesn't carry the `include: saleInclude`
    // shape through strict-mode inference (a pre-existing Prisma/TS friction
    // point in this file, same as the Exact<...> baseline errors around it)
    // — cast here rather than fight that, consistent with enrichSale's own
    // `any` usage elsewhere in this file for the same underlying issue.
    for (const item of catalogItems((sale as any).items as { productId: string | null; quantity: unknown; variation?: { conversionFactor?: unknown } }[])) {
      const convFactor = Number(item.variation?.conversionFactor ?? 1)
      await updateStock(item.productId, data.branchId, -(Number(item.quantity) * convFactor), {
        type: 'SALE',
        performedById: request.user.id,
        referenceId: sale.id,
      })
    }

    await log({ userId: request.user.id, action: 'CREATE', entity: 'Sale', entityId: sale.id, newValues: { total: data.total, invoiceNumber: sale.invoiceNumber } })
    if (offlineDiscrepancies.length > 0) {
      await log({
        userId: request.user.id, action: 'DESCUADRE_OFFLINE', entity: 'Sale', entityId: sale.id,
        newValues: { message: 'Venta sincronizada desde cola offline con anomalías — revisar', items: offlineDiscrepancies },
      })
    }

    // Certification is external I/O — deliberately outside the DB transaction
    // above (never hold row locks on a network call), and never blocks the
    // sale: a FEL failure here doesn't undo a sale that already happened.
    let felStatus: string = sale.felStatus
    if (requiresInvoice) {
      await certifySale(sale.id)
      const fresh = await prisma.sale.findUnique({ where: { id: sale.id }, select: { felStatus: true } })
      felStatus = fresh?.felStatus ?? felStatus
    }

    alertNewSale(sale, request.user.id)
    const felFresh = requiresInvoice ? await prisma.sale.findUnique({ where: { id: sale.id }, select: FEL_SELECT }) : null
    return reply.status(201).send({ ...sale, ...(felFresh ?? {}), felStatus })
  })

  // PUT /api/sales/:id  (full edit — admin only: items, discounts, payment, notes)
  fastify.put('/:id', { preHandler: [fastify.authenticate] }, async (request, reply) => {
    if (!hasPermission(request, 'sales.edit')) return reply.status(403).send({ error: 'Acceso denegado' })
    const { id } = request.params as { id: string }

    const body = z.object({
      // Simple field updates
      isPaid: z.boolean().optional(),
      paidAmount: z.number().min(0).optional(),
      notes: z.string().optional(),
      // Full item edit
      items: z.array(saleItemSchema).optional(),
      subtotal: z.number().min(0).optional(),
      tax: z.number().min(0).optional(),
      discount: z.number().min(0).optional(),
      total: z.number().min(0).optional(),
      paymentMethod: z.enum(['CASH', 'CARD', 'TRANSFER', 'MIXED', 'CREDIT']).optional(),
      cashAmount: z.number().min(0).optional(),
      cardAmount: z.number().min(0).optional(),
      cardReference: z.string().optional(),
      transferAmount: z.number().min(0).optional(),
      transferDocumentNumber: z.string().optional(),
      // Move the sale to another register session (cashier rang it up on the
      // wrong till). Must be one of GET /:id/register-options.
      cashRegisterId: z.string().optional(),
      // Change who the sale was made to (see customerChange below).
      customerId: z.string().min(1).optional(),
    }).safeParse(request.body)
    if (!body.success) return reply.status(400).send({ error: body.error.flatten() })

    const existing = await prisma.sale.findUnique({
      where: { id },
      include: {
        items: { include: { variation: { select: { conversionFactor: true } } } },
        creditPayments: true,
        customer: { select: { id: true, name: true, nit: true } },
      },
    })
    if (!existing) return reply.status(404).send({ error: 'Venta no encontrada' })
    if (existing.isVoided) return reply.status(400).send({ error: 'No se puede editar una venta anulada' })
    if (!canAccessBranch(request, existing.branchId)) return reply.status(403).send({ error: 'Acceso denegado' })

    const { items: newItems, cashRegisterId: requestedRegisterId, customerId: requestedCustomerId, ...simpleFields } = body.data

    // Fixing a sale rung up on the wrong till: allowed only while both tills
    // are still open (before the day's close), and only to a till of the same
    // branch that is open right now. Once a close is done its count is final.
    const registerChange = requestedRegisterId && requestedRegisterId !== existing.cashRegisterId
      ? requestedRegisterId : null
    if (registerChange) {
      const check = await registerMoveCheck(existing)
      if (!check.ok) return reply.status(400).send({ error: check.error })
      const target = await prisma.cashRegister.findUnique({
        where: { id: registerChange },
        select: { branchId: true, status: true },
      })
      if (!target || target.branchId !== existing.branchId || target.status !== 'OPEN') {
        return reply.status(400).send({ error: 'Esa caja ya no está abierta — elige una de las cajas abiertas de esta sucursal.' })
      }
    }

    // The coupon's discount was computed for these exact lines; changing
    // them would leave it wrong. Void and redo the sale instead.
    // A certified factura is a SAT document: its lines and total can't change
    // here. Partial returns go through a nota de crédito; otherwise void and redo.
    if (existing.felStatus === 'CERTIFIED' && (newItems || simpleFields.total !== undefined || simpleFields.discount !== undefined || simpleFields.subtotal !== undefined)) {
      return reply.status(400).send({ error: 'Esta venta tiene factura certificada: para corregir productos o montos emite una nota de crédito, o anula la venta y hazla de nuevo.' })
    }

    if (newItems && existing.couponId) {
      return reply.status(400).send({ error: 'Esta venta usó un cupón: para cambiar sus productos, anúlala (el cupón vuelve a quedar disponible) y hazla de nuevo.' })
    }

    // Editing may keep the out-of-catalog lines a converted quotation
    // brought, but never add new ones (the POS sells catalog products only).
    if (newItems) {
      const allowed = new Set(existing.items.filter(i => !i.productId).map(i => (i.customName ?? '').toLowerCase()))
      if (newItems.some(i => !i.productId && !allowed.has((i.customName ?? '').toLowerCase()))) {
        return reply.status(400).send({ error: 'Solo se pueden vender productos del catálogo. Los productos fuera del catálogo van por cotización.' })
      }
    }

    // Cambiar el método de pago desde/hacia CREDITO es más que una
    // etiqueta — también mueve saleType y el saldo de crédito del cliente
    // (ver creditUsed), que es lo que la pantalla de abonos y los reportes
    // de crédito usan como fuente de verdad. El caso real que esto resuelve:
    // un cajero marcó "efectivo" cuando en realidad fue al crédito (o
    // viceversa), y antes esto no se podía corregir desde aquí en absoluto.
    const newPaymentMethod = body.data.paymentMethod ?? existing.paymentMethod
    const newSaleType = newPaymentMethod === 'CREDIT' ? 'CREDIT' : 'CASH'
    const creditConversion = newSaleType !== existing.saleType
    const amountForCreditAdjustment = body.data.total ?? Number(existing.total)

    // Cambiar el cliente de la venta (se cobró a nombre de otro). Lo que
    // conlleva: una venta a crédito pasa su saldo del cliente anterior al
    // nuevo (con el mismo control de crédito que al vender); una factura ya
    // certificada no se toca (es un documento SAT a nombre del comprador:
    // nota de crédito o anular y rehacer); y el comprador de una factura aún
    // no certificada pasa al nuevo cliente, salvo que se haya escrito otro NIT
    // a mano al vender.
    const customerChange = requestedCustomerId && requestedCustomerId !== existing.customerId
      ? requestedCustomerId : null
    const newCustomer = customerChange
      ? await prisma.customer.findUnique({
          where: { id: customerChange },
          select: { id: true, name: true, nit: true, isActive: true, creditEnabled: true, creditLimitEnabled: true, creditLimit: true, creditUsed: true },
        })
      : null
    if (customerChange) {
      if (!newCustomer || !newCustomer.isActive) {
        return reply.status(400).send({ error: 'Ese cliente no existe o está inactivo — elige otro.' })
      }
      if (existing.felStatus === 'CERTIFIED' && existing.felVoidStatus !== 'VOIDED') {
        return reply.status(400).send({ error: `Esta venta tiene factura certificada a nombre de ${existing.buyerName ?? existing.customer?.name ?? 'otro cliente'}: no se puede cambiar el cliente. Anula la venta (se anula la factura) y hazla de nuevo a nombre del cliente correcto.` })
      }
      if (existing.felStatus === 'PENDING') {
        return reply.status(400).send({ error: 'La factura de esta venta se está certificando ahora mismo — espera a que termine y vuelve a intentar.' })
      }
      if ((existing.saleType === 'CREDIT' || newSaleType === 'CREDIT') && existing.creditPayments.length > 0) {
        return reply.status(400).send({
          error: `Esta venta a crédito ya tiene abonos de ${existing.customer?.name ?? 'su cliente'} — no se puede pasar a otro cliente desde aquí. Contacta a un administrador.`,
        })
      }
      if (newSaleType === 'CREDIT') {
        if (!newCustomer.creditEnabled) {
          return reply.status(400).send({ error: `${newCustomer.name} no tiene crédito habilitado — habilítalo en Clientes o cambia el método de pago.` })
        }
        if (newCustomer.creditLimitEnabled) {
          const available = Number(newCustomer.creditLimit) - Number(newCustomer.creditUsed)
          if (amountForCreditAdjustment > available) {
            return reply.status(400).send({ error: `Crédito insuficiente para ${newCustomer.name}: disponible Q${available.toFixed(2)}, venta Q${amountForCreditAdjustment.toFixed(2)}` })
          }
        }
      }
    }
    const finalCustomerId = customerChange ?? existing.customerId

    if (creditConversion) {
      if (existing.creditPayments.length > 0) {
        return reply.status(400).send({
          error: 'Esta venta ya tiene abonos registrados — no se puede cambiar entre crédito y pagado desde aquí. Contacta a un administrador.',
        })
      }
      if (newSaleType === 'CREDIT' && !finalCustomerId) {
        return reply.status(400).send({ error: 'Esta venta no tiene cliente asociado — no se puede marcar como crédito sin uno.' })
      }
    }

    // Comprador de la factura: sigue al cliente, salvo que al vender se haya
    // escrito otro NIT/nombre a mano (ese se respeta).
    const buyerFollowsCustomer = !existing.buyerNit || existing.buyerNit === existing.customer?.nit
    const buyerChange = customerChange && newCustomer && existing.requiresInvoice && buyerFollowsCustomer
      ? { buyerNit: looksLikeRealNit(newCustomer.nit ?? undefined) ? newCustomer.nit : null, buyerName: newCustomer.name }
      : null

    // updateStock opens its own prisma.$transaction internally — calling it inside another
    // transaction causes nested transactions on SQL Server → deadlock. Run inventory updates
    // before and after the DB transaction instead.
    if (newItems) {
      for (const oldItem of catalogItems(existing.items)) {
        const convFactor = Number(oldItem.variation?.conversionFactor ?? 1)
        await updateStock(oldItem.productId, existing.branchId, Number(oldItem.quantity) * convFactor, {
          type: 'RETURN',
          performedById: request.user.id,
          referenceId: id,
          reason: 'Ajuste por edición de venta',
        })
      }
    }

    // Editing a sale re-creates its lines: a line that was already there
    // keeps the cost it was sold at; only a newly added line takes today's.
    const keptCosts = new Map((existing.items ?? []).filter((i: any) => i.unitCost != null)
      .map((i: any) => [`${i.productId}:${i.variationId ?? ''}`, Number(i.unitCost)]))
    const todayCosts = newItems ? await currentUnitCosts(catalogItems(newItems)) : new Map<string, number>()

    await prisma.$transaction(async (tx) => {
      if (newItems) {
        await tx.saleItem.deleteMany({ where: { saleId: id } })
        await tx.saleItem.createMany({
          data: newItems.map(item => {
            const key = `${item.productId}:${item.variationId ?? ''}`
            return {
              saleId: id,
              productId: item.productId ?? null,
              customName: item.productId ? null : item.customName!,
              variationId: item.productId ? (item.variationId ?? null) : null,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              discount: item.discount,
              total: item.total,
              unitCost: item.productId ? (keptCosts.get(key) ?? todayCosts.get(key) ?? 0) : (item.unitCost ?? 0),
            }
          }),
        })
      }
      await tx.sale.update({
        where: { id },
        data: {
          ...simpleFields,
          ...(registerChange ? { cashRegisterId: registerChange } : {}),
          ...(customerChange ? { customerId: customerChange } : {}),
          ...(buyerChange ?? {}),
          ...(creditConversion ? {
            saleType: newSaleType,
            isPaid: newSaleType === 'CASH',
            paidAmount: newSaleType === 'CASH' ? amountForCreditAdjustment : 0,
          } : {}),
        },
      })
      if (customerChange) {
        // El saldo de una venta a crédito es su total: sale del cliente
        // anterior y entra al nuevo (con el total nuevo si también se editó).
        if (existing.saleType === 'CREDIT' && existing.customerId) {
          await tx.customer.update({
            where: { id: existing.customerId },
            data: { creditUsed: { decrement: Number(existing.total) } },
          })
        }
        if (newSaleType === 'CREDIT') {
          await tx.customer.update({
            where: { id: customerChange },
            data: { creditUsed: { increment: amountForCreditAdjustment } },
          })
        }
      } else if (creditConversion && existing.customerId) {
        await tx.customer.update({
          where: { id: existing.customerId },
          data: { creditUsed: { [newSaleType === 'CREDIT' ? 'increment' : 'decrement']: amountForCreditAdjustment } },
        })
      }
    })

    if (newItems) {
      const editConvFactors = await getConversionFactors(newItems.map(i => i.variationId))
      for (const item of catalogItems(newItems)) {
        const convFactor = item.variationId ? (editConvFactors.get(item.variationId) ?? 1) : 1
        await updateStock(item.productId, existing.branchId, -(item.quantity * convFactor), {
          type: 'SALE',
          performedById: request.user.id,
          referenceId: id,
          reason: 'Ajuste por edición de venta',
        })
      }
    }

    // Closed sessions store their totals/expected cash at close time — refresh
    // the one(s) this sale sits in so an edit (amount, payment method or the
    // register itself) shows up in Caja and Flujo de caja.
    const touchedRegisters = new Set([existing.cashRegisterId, registerChange].filter((r): r is string => !!r))
    for (const regId of touchedRegisters) await refreshClosedRegisterTotals(regId)

    const updated = await prisma.sale.findUnique({ where: { id }, include: saleInclude })
    await log({
      userId: request.user.id, action: 'UPDATE', entity: 'Sale', entityId: id,
      ...(registerChange || customerChange ? {
        oldValues: {
          ...(registerChange ? { cashRegisterId: existing.cashRegisterId } : {}),
          ...(customerChange ? { customerId: existing.customerId, customer: existing.customer?.name ?? null } : {}),
        },
      } : {}),
      newValues: {
        total: body.data.total,
        ...(registerChange ? { cashRegisterId: registerChange } : {}),
        ...(customerChange ? { customerId: customerChange, customer: newCustomer?.name ?? null } : {}),
      },
    })
    return reply.send(await enrichSale(updated))
  })

  // GET /api/sales/:id/register-options — tills this sale can be moved to:
  // every till of its branch open right now, as long as its own till hasn't
  // been closed yet. canMove=false + reason when the move is no longer allowed.
  fastify.get('/:id/register-options', { preHandler: [fastify.authenticate] }, async (request, reply) => {
    if (!hasPermission(request, 'sales.edit')) return reply.status(403).send({ error: 'Acceso denegado' })
    const { id } = request.params as { id: string }
    const sale = await prisma.sale.findUnique({ where: { id }, select: { branchId: true, createdAt: true, cashRegisterId: true } })
    if (!sale) return reply.status(404).send({ error: 'Venta no encontrada' })
    if (!canAccessBranch(request, sale.branchId)) return reply.status(403).send({ error: 'Acceso denegado' })
    const check = await registerMoveCheck(sale)
    const options = check.ok ? await prisma.cashRegister.findMany({
      where: { branchId: sale.branchId, status: 'OPEN' },
      select: {
        id: true, name: true, registerNumber: true, status: true, openedAt: true,
        openedBy: { select: { name: true } },
      },
      orderBy: { registerNumber: 'asc' },
    }) : []
    return reply.send({ canMove: check.ok, reason: check.ok ? null : check.error, options })
  })

  // POST /api/sales/:id/generate-invoice — add a factura to an already-created
  // sale (checkout defaulted to recibo-only, or the sale came from a Portal
  // Escolar quotation, which is never invoiced at creation time).
  fastify.post('/:id/generate-invoice', { preHandler: [fastify.authenticate] }, async (request, reply) => {
    if (!hasPermission(request, 'sales.edit')) return reply.status(403).send({ error: 'Acceso denegado' })
    const { id } = request.params as { id: string }
    const body = z.object({ buyerNit: z.string().optional(), buyerName: z.string().optional() }).safeParse(request.body ?? {})
    if (!body.success) return reply.status(400).send({ error: body.error.flatten() })

    const existing = await prisma.sale.findUnique({ where: { id }, select: { branchId: true } })
    if (!existing) return reply.status(404).send({ error: 'Venta no encontrada' })
    if (!canAccessBranch(request, existing.branchId)) return reply.status(403).send({ error: 'Acceso denegado' })

    const result = await generateInvoiceForSale(id, request.user.id, body.data)
    if (!result.ok) return reply.status(400).send({ error: result.error })
    return reply.send(result.sale)
  })

  // POST /api/sales/bulk-generate-invoices — same action across many sales at
  // once (SalesHistoryReport.tsx multi-select). Always uses each sale's own
  // customer NIT — no override, since a batch spans different customers.
  // Never fails the whole batch for one bad sale: each is attempted
  // independently and the response lists which succeeded and which didn't.
  fastify.post('/bulk-generate-invoices', { preHandler: [fastify.authenticate] }, async (request, reply) => {
    if (!hasPermission(request, 'sales.edit')) return reply.status(403).send({ error: 'Acceso denegado' })
    const body = z.object({ saleIds: z.array(z.string()).min(1).max(200) }).safeParse(request.body)
    if (!body.success) return reply.status(400).send({ error: body.error.flatten() })

    const succeeded: string[] = []
    const failed: { saleId: string; error: string }[] = []
    for (const saleId of body.data.saleIds) {
      const sale = await prisma.sale.findUnique({ where: { id: saleId }, select: { branchId: true } })
      if (!sale) { failed.push({ saleId, error: 'Venta no encontrada' }); continue }
      if (!canAccessBranch(request, sale.branchId)) { failed.push({ saleId, error: 'Acceso denegado' }); continue }
      const result = await generateInvoiceForSale(saleId, request.user.id)
      if (result.ok) succeeded.push(saleId)
      else failed.push({ saleId, error: result.error })
    }
    return reply.send({ succeeded, failed })
  })

  // DELETE /api/sales/:id  (void sale — admin only)
  fastify.delete('/:id', { preHandler: [fastify.authenticate] }, async (request, reply) => {
    if (!hasPermission(request, 'sales.cancel')) return reply.status(403).send({ error: 'Acceso denegado' })
    const { id } = request.params as { id: string }
    const body = z.object({ reason: z.string().optional() }).safeParse(request.body ?? {})
    const reason = body.success ? body.data.reason : undefined

    const sale = await prisma.sale.findUnique({
      where: { id },
      include: { items: { include: { variation: { select: { conversionFactor: true } } } } },
    })
    if (!sale) return reply.status(404).send({ error: 'Venta no encontrada' })
    if (!canAccessBranch(request, sale.branchId)) return reply.status(403).send({ error: 'Acceso denegado' })
    if (sale.isVoided) return reply.status(400).send({ error: 'La venta ya fue anulada' })

    // Conditional claim (WHERE isVoided = false): two near-simultaneous
    // voids of the same sale used to both pass the check above and both
    // return the stock and reverse the credit.
    const claimed = await prisma.sale.updateMany({
      where: { id, isVoided: false },
      data: {
        isVoided: true,
        voidedById: request.user.id,
        voidedAt: new Date(),
        voidReason: reason ?? null,
      },
    })
    if (claimed.count === 0) return reply.status(400).send({ error: 'La venta ya fue anulada' })

    // A voided sale gives its coupon back: the customer didn't get the offer.
    if (sale.couponId) {
      await prisma.promotionCoupon.updateMany({
        where: { id: sale.couponId, status: 'REDEEMED' },
        data: { status: 'ISSUED', redeemedAt: null, redeemedById: null, discountAmount: null, branchId: null },
      })
      await prisma.sale.update({ where: { id }, data: { couponId: null } })
    }

    for (const item of catalogItems(sale.items)) {
      const convFactor = Number(item.variation?.conversionFactor ?? 1)
      await updateStock(item.productId, sale.branchId, Number(item.quantity) * convFactor, {
        type: 'RETURN',
        performedById: request.user.id,
        referenceId: id,
        reason: reason ?? 'Anulación de venta',
      })
    }

    // Reverse credit if applicable
    if (sale.saleType === 'CREDIT' && sale.customerId) {
      await prisma.customer.update({
        where: { id: sale.customerId },
        data: { creditUsed: { decrement: Number(sale.total) } },
      })
    }

    // A certified factura must also be annulled at the SAT (through the
    // certifier). The sale is voided either way; if the annulment fails it is
    // recorded (felVoidStatus=FAILED) so it can be retried or done in FELplex.
    const fel = await voidSaleFel(id, reason ?? 'Anulación de venta')

    await log({ userId: request.user.id, action: 'VOID', entity: 'Sale', entityId: id, newValues: { reason, felVoid: fel.ok ? 'ok' : fel.error } })
    return reply.send({ message: fel.ok ? 'Venta anulada' : `Venta anulada, pero la factura no se pudo anular en la SAT: ${fel.error}`, felVoidError: fel.ok ? null : fel.error })
  })

  // ── Credit payments (abonos) ──────────────────────────────────────────────

  // GET /api/sales/:id/payments
  fastify.get('/:id/payments', { preHandler: [fastify.authenticate, requirePermission('sales.view')] }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const sale = await prisma.sale.findUnique({ where: { id }, select: { branchId: true } })
    if (!sale) return reply.status(404).send({ error: 'Venta no encontrada' })
    if (!canAccessBranch(request, sale.branchId)) return reply.status(403).send({ error: 'Acceso denegado' })
    const payments = await prisma.creditPayment.findMany({
      where: { saleId: id },
      include: { paidBy: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'asc' },
    })
    return reply.send(payments)
  })

  // POST /api/sales/:id/payments  (register an abono)
  fastify.post('/:id/payments', { preHandler: [fastify.authenticate, requirePermission('customers.registerPayment')] }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const body = z.object({
      amount: z.number().min(0.01),
      paymentMethod: z.enum(['CASH', 'CARD', 'TRANSFER']),
      transferDocumentNumber: z.string().optional(),
      transferBank: z.string().optional(),
      notes: z.string().optional(),
      // The register open when this abono was collected in cash — lets the cash
      // close include it in "expected cash" (see cash-registers.ts computeSales).
      cashRegisterId: z.string().optional(),
    }).safeParse(request.body)
    if (!body.success) return reply.status(400).send({ error: body.error.flatten() })

    // Same stale-session guard as sale creation — a cash abono saved
    // against an already-closed session is counted by no close.
    if (body.data.cashRegisterId) {
      const resolved = await resolveOpenRegisterId(body.data.cashRegisterId)
      if (!resolved) return reply.status(409).send({ error: 'La caja seleccionada ya fue cerrada — selecciona una caja abierta', code: 'REGISTER_CLOSED' })
      body.data.cashRegisterId = resolved.id
    }

    const sale = await prisma.sale.findUnique({
      where: { id },
      include: { creditPayments: true },
    })
    if (!sale) return reply.status(404).send({ error: 'Venta no encontrada' })
    if (!canAccessBranch(request, sale.branchId)) return reply.status(403).send({ error: 'Acceso denegado' })
    if (sale.isVoided) return reply.status(400).send({ error: 'Venta anulada' })
    if (sale.saleType !== 'CREDIT') return reply.status(400).send({ error: 'Solo ventas a crédito' })

    // Calculate remaining balance
    const totalPaid = sale.creditPayments.reduce((s, p) => s + Number(p.amount), 0)
    const remaining = Number(sale.total) - totalPaid
    if (body.data.amount > remaining + 0.001) {
      return reply.status(400).send({ error: `El abono excede el saldo pendiente (Q${remaining.toFixed(2)})` })
    }

    const payment = await prisma.$transaction(async (tx) => {
      const p = await tx.creditPayment.create({
        data: { saleId: id, customerId: sale.customerId ?? undefined, paidById: request.user.id, ...body.data },
        include: { paidBy: { select: { id: true, name: true } } },
      })

      const newTotalPaid = totalPaid + body.data.amount
      const isPaid = newTotalPaid >= Number(sale.total) - 0.001

      await tx.sale.update({
        where: { id },
        data: { isPaid, paidAmount: newTotalPaid },
      })

      // Update customer credit
      if (sale.customerId) {
        await tx.customer.update({
          where: { id: sale.customerId },
          data: { creditUsed: { decrement: body.data.amount } },
        })
      }

      return p
    })

    await log({ userId: request.user.id, action: 'CREATE', entity: 'CreditPayment', entityId: payment.id, newValues: { amount: body.data.amount, saleId: id } })
    return reply.status(201).send(payment)
  })
}
