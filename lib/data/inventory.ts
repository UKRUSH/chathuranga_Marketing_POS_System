import "server-only";
import { and, asc, count, desc, eq, gt, gte, ilike, inArray, lt, or, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { isIsoDate } from "@/lib/route-labels";
import { col } from "@/lib/db/sql";
import type { StockMovementType } from "@/lib/db/schema";
import { likePattern } from "./search";
import { productIdForUnitCode } from "./unit-barcodes";

export const STOCK_PAGE_SIZE = 25;
export const MOVEMENT_PAGE_SIZE = 30;
export const DOCUMENT_PAGE_SIZE = 20;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const colomboMidnight = (day: string) => new Date(`${day}T00:00:00+05:30`);

const { products: p, categories: c, warehouseStock: ws, stockMovements: m } = schema;

/** Stock columns with missing rows (never moved) treated as zero. */
const onHand = sql<number>`coalesce(${ws.onHand}, 0)`.mapWith(Number);
const reserved = sql<number>`coalesce(${ws.reserved}, 0)`.mapWith(Number);
const damaged = sql<number>`coalesce(${ws.damaged}, 0)`.mapWith(Number);
const available = sql<number>`coalesce(${ws.onHand}, 0) - coalesce(${ws.reserved}, 0)`;
const avgCost = sql<number>`coalesce(${ws.avgCost}, 0)`.mapWith(Number);

/** Low = available at or below the product's alert level (only when a level is set). */
const isLow = sql`${p.reorderLevel} > 0 and ${available} <= ${p.reorderLevel} and ${available} > 0`;
const isOut = sql`${available} <= 0`;

/**
 * Backorders: how much confirmed orders still need of a product beyond what is reserved for them.
 * Filled automatically (oldest order first) as stock arrives — see fillBackorders in lib/inventory.
 */
const { orderItems: oi, orders: o } = schema;
export type InventoryDates = { from?: string; to?: string };

function dateWindow(column: SQL, { from, to }: InventoryDates) {
  const end = isIsoDate(to) ? colomboMidnight(to) : null;
  if (end) end.setUTCDate(end.getUTCDate() + 1);
  return and(
    isIsoDate(from) ? gte(column, colomboMidnight(from)) : undefined,
    end ? lt(column, end) : undefined,
  );
}

const waitingSince = sql`coalesce(${col(o.confirmedAt)}, ${col(o.createdAt)})`;
function waitingForStock(dates: InventoryDates) {
  return and(eq(o.status, "confirmed"), gt(oi.quantity, oi.reservedQuantity), dateWindow(waitingSince, dates));
}

const outstanding = (dates: InventoryDates) => sql<number>`(select coalesce(sum(${col(oi.quantity)} - ${col(oi.reservedQuantity)}), 0) from ${oi} join ${o} on ${col(o.id)} = ${col(oi.orderId)} where ${col(oi.productId)} = ${col(p.id)} and ${waitingForStock(dates)})`.mapWith(Number);

export type StockFilter = "all" | "low" | "out" | "in" | "damaged" | "backorder";

export async function listStock(filters: InventoryDates & { q?: string; categoryId?: string; stock?: string; page: number }) {
  const db = await getDb();
  const where: SQL[] = [eq(p.isActive, true)];
  const toFill = outstanding(filters);
  const movement = dateWindow(col(ws.lastMovementAt), filters);
  if (movement && filters.stock !== "backorder") where.push(movement);
  if (filters.q) {
    const pattern = likePattern(filters.q);
    where.push(or(ilike(p.name, pattern), ilike(p.sku, pattern), ilike(p.barcode, pattern))!);
  }
  if (filters.categoryId && UUID_RE.test(filters.categoryId)) {
    where.push(sql`${p.categoryId} in (select ${c.id} from ${c} where ${c.id} = ${filters.categoryId} or ${c.parentId} = ${filters.categoryId})`);
  }
  if (filters.stock === "low") where.push(isLow);
  else if (filters.stock === "out") where.push(isOut);
  else if (filters.stock === "in") where.push(sql`${available} > 0`);
  else if (filters.stock === "damaged") where.push(sql`coalesce(${ws.damaged}, 0) > 0`);
  else if (filters.stock === "backorder") where.push(sql`${toFill} > 0`);

  const condition = and(...where);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: p.id,
        name: p.name,
        sku: p.sku,
        unit: p.unit,
        reorderLevel: p.reorderLevel,
        categoryName: c.name,
        onHand,
        reserved,
        damaged,
        avgCost,
        toFill,
        lastMovementAt: ws.lastMovementAt,
        coverFileId: sql<string | null>`(
          select ${schema.productImages.fileId} from ${schema.productImages}
          where ${schema.productImages.productId} = ${p.id}
          order by ${schema.productImages.sortOrder}, ${schema.productImages.createdAt}
          limit 1
        )`,
      })
      .from(p)
      .innerJoin(c, eq(c.id, p.categoryId))
      .leftJoin(ws, eq(ws.productId, p.id))
      .where(condition)
      // Most urgent first: orders waiting, out of stock, then low, then by name.
      .orderBy(sql`case when ${toFill} > 0 then 0 when ${isOut} then 1 when ${isLow} then 2 else 3 end`, asc(p.name))
      .limit(STOCK_PAGE_SIZE)
      .offset((filters.page - 1) * STOCK_PAGE_SIZE),
    db.select({ total: count() }).from(p).leftJoin(ws, eq(ws.productId, p.id)).where(condition),
  ]);
  return { rows, total };
}

export async function inventorySummary(dates: InventoryDates = {}) {
  const toFill = outstanding(dates);
  const movement = dateWindow(col(ws.lastMovementAt), dates) ?? sql`true`;
  const db = await getDb();
  const [[stock], [pendingAdjustments], [draftReceipts]] = await Promise.all([
    db
      .select({
        products: sql<number>`count(*) filter (where ${movement})`.mapWith(Number),
        inStock: sql<number>`count(*) filter (where ${movement} and ${available} > 0)`.mapWith(Number),
        low: sql<number>`count(*) filter (where ${movement} and ${isLow})`.mapWith(Number),
        out: sql<number>`count(*) filter (where ${movement} and ${isOut})`.mapWith(Number),
        damagedProducts: sql<number>`count(*) filter (where ${movement} and coalesce(${ws.damaged}, 0) > 0)`.mapWith(Number),
        value: sql<number>`coalesce(sum(coalesce(${ws.onHand}, 0) * coalesce(${ws.avgCost}, 0)) filter (where ${movement}), 0)`.mapWith(Number),
        backorderProducts: sql<number>`count(*) filter (where ${toFill} > 0)`.mapWith(Number),
      })
      .from(p)
      .leftJoin(ws, eq(ws.productId, p.id))
      .where(eq(p.isActive, true)),
    db.select({ n: count() }).from(schema.stockAdjustments).where(and(eq(schema.stockAdjustments.status, "pending"), dateWindow(col(schema.stockAdjustments.createdAt), dates))),
    db.select({ n: count() }).from(schema.stockReceipts).where(and(eq(schema.stockReceipts.status, "draft"), dateWindow(col(schema.stockReceipts.createdAt), dates))),
  ]);
  return { ...stock, pendingAdjustments: pendingAdjustments.n, draftReceipts: draftReceipts.n };
}

/** Count used for the menu badge. */
export async function lowStockCount(): Promise<number> {
  const db = await getDb();
  const [{ n }] = await db
    .select({ n: count() })
    .from(p)
    .leftJoin(ws, eq(ws.productId, p.id))
    .where(and(eq(p.isActive, true), or(isLow, and(isOut, gt(p.reorderLevel, 0)))));
  return n;
}

export async function lowStockProducts(limit = 6) {
  const db = await getDb();
  return db
    .select({ id: p.id, name: p.name, unit: p.unit, reorderLevel: p.reorderLevel, onHand, reserved })
    .from(p)
    .leftJoin(ws, eq(ws.productId, p.id))
    .where(and(eq(p.isActive, true), gt(p.reorderLevel, 0), sql`${available} <= ${p.reorderLevel}`))
    .orderBy(sql`${available} - ${p.reorderLevel}`, asc(p.name))
    .limit(limit);
}

/* ---------------- Stock card & ledger ---------------- */

export type MovementFilters = {
  productId?: string;
  q?: string;
  type?: string;
  from?: string;
  to?: string;
  page: number;
};

function movementWhere(f: MovementFilters, validTypes: readonly string[]): SQL | undefined {
  const where: SQL[] = [];
  if (f.productId && UUID_RE.test(f.productId)) where.push(eq(m.productId, f.productId));
  if (f.type && validTypes.includes(f.type)) where.push(eq(m.type, f.type as StockMovementType));
  if (f.from && DATE_RE.test(f.from)) where.push(gte(m.createdAt, colomboMidnight(f.from)));
  if (f.to && DATE_RE.test(f.to)) {
    const end = colomboMidnight(f.to);
    end.setUTCDate(end.getUTCDate() + 1);
    where.push(lt(m.createdAt, end));
  }
  if (f.q) {
    const pattern = likePattern(f.q);
    where.push(or(ilike(p.name, pattern), ilike(p.sku, pattern), ilike(m.referenceNumber, pattern), ilike(m.note, pattern))!);
  }
  return where.length ? and(...where) : undefined;
}

export async function listMovements(f: MovementFilters) {
  const db = await getDb();
  const where = movementWhere(f, schema.stockMovementType.enumValues);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({ movement: m, productName: p.name, productSku: p.sku, unit: p.unit })
      .from(m)
      .innerJoin(p, eq(p.id, m.productId))
      .where(where)
      .orderBy(desc(m.createdAt), desc(m.id))
      .limit(MOVEMENT_PAGE_SIZE)
      .offset((f.page - 1) * MOVEMENT_PAGE_SIZE),
    db.select({ total: count() }).from(m).innerJoin(p, eq(p.id, m.productId)).where(where),
  ]);
  return { rows, total };
}

export async function getStockPosition(productId: string) {
  if (!UUID_RE.test(productId)) return null;
  const db = await getDb();
  const [row] = await db
    .select({
      id: p.id,
      name: p.name,
      sku: p.sku,
      barcode: p.barcode,
      unit: p.unit,
      isActive: p.isActive,
      reorderLevel: p.reorderLevel,
      costPrice: p.costPrice,
      sellingPrice: p.sellingPrice,
      categoryName: c.name,
      onHand,
      reserved,
      damaged,
      avgCost,
      lastMovementAt: ws.lastMovementAt,
    })
    .from(p)
    .innerJoin(c, eq(c.id, p.categoryId))
    .leftJoin(ws, eq(ws.productId, p.id))
    .where(eq(p.id, productId));
  return row ?? null;
}

/* ---------------- Line pickers ---------------- */

export type PickerProduct = {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  unit: string;
  onHand: number;
  reserved: number;
  damaged: number;
  costPrice: number;
  sellingPrice: number;
  minSellingPrice: number | null;
};

const pickerColumns = {
  id: p.id,
  name: p.name,
  sku: p.sku,
  barcode: p.barcode,
  unit: p.unit,
  onHand,
  reserved,
  damaged,
  costPrice: p.costPrice,
  sellingPrice: p.sellingPrice,
  minSellingPrice: p.minSellingPrice,
};

export async function searchPickerProducts(q: string): Promise<PickerProduct[]> {
  const db = await getDb();
  const pattern = likePattern(q.trim());
  return db
    .select(pickerColumns)
    .from(p)
    .leftJoin(ws, eq(ws.productId, p.id))
    .where(and(eq(p.isActive, true), or(ilike(p.name, pattern), ilike(p.sku, pattern), ilike(p.barcode, pattern))))
    .orderBy(asc(p.name))
    .limit(12);
}

/** Exact barcode / SKU match for scanners. */
export async function pickerProductByCode(code: string): Promise<PickerProduct | null> {
  const db = await getDb();
  const trimmed = code.trim();
  const unitProductId = await productIdForUnitCode(trimmed);
  const [row] = await db
    .select(pickerColumns)
    .from(p)
    .leftJoin(ws, eq(ws.productId, p.id))
    .where(
      and(
        eq(p.isActive, true),
        or(eq(p.barcode, trimmed), sql`upper(${p.sku}) = upper(${trimmed})`, unitProductId ? eq(p.id, unitProductId) : undefined),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function pickerProductsByIds(ids: string[]): Promise<PickerProduct[]> {
  const valid = ids.filter((id) => UUID_RE.test(id));
  if (!valid.length) return [];
  const db = await getDb();
  return db.select(pickerColumns).from(p).leftJoin(ws, eq(ws.productId, p.id)).where(inArray(p.id, valid));
}

/** Every active product with its on-hand, for the stock take sheet. */
export async function stockTakeSheet(categoryId?: string) {
  const db = await getDb();
  const where: SQL[] = [eq(p.isActive, true)];
  if (categoryId && UUID_RE.test(categoryId)) {
    where.push(sql`${p.categoryId} in (select ${c.id} from ${c} where ${c.id} = ${categoryId} or ${c.parentId} = ${categoryId})`);
  }
  return db
    .select({ id: p.id, name: p.name, sku: p.sku, barcode: p.barcode, unit: p.unit, categoryName: c.name, onHand })
    .from(p)
    .innerJoin(c, eq(c.id, p.categoryId))
    .leftJoin(ws, eq(ws.productId, p.id))
    .where(and(...where))
    .orderBy(asc(c.name), asc(p.name));
}

/* ---------------- Receipts ---------------- */

export async function listReceipts(f: { status?: string; q?: string; page: number }) {
  const db = await getDb();
  const r = schema.stockReceipts;
  const where: SQL[] = [];
  if (f.status && ["draft", "posted", "cancelled"].includes(f.status)) where.push(eq(r.status, f.status as "draft"));
  if (f.q) {
    const pattern = likePattern(f.q);
    where.push(or(ilike(r.number, pattern), ilike(r.supplierName, pattern), ilike(r.supplierReference, pattern))!);
  }
  const condition = where.length ? and(...where) : undefined;
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: r.id,
        number: r.number,
        supplierName: r.supplierName,
        supplierReference: r.supplierReference,
        receivedOn: r.receivedOn,
        status: r.status,
        totalCost: r.totalCost,
        createdByName: r.createdByName,
        lines: sql<number>`(select count(*) from ${schema.stockReceiptItems} where ${col(schema.stockReceiptItems.receiptId)} = ${col(r.id)})`.mapWith(Number),
      })
      .from(r)
      .where(condition)
      .orderBy(desc(r.createdAt))
      .limit(DOCUMENT_PAGE_SIZE)
      .offset((f.page - 1) * DOCUMENT_PAGE_SIZE),
    db.select({ total: count() }).from(r).where(condition),
  ]);
  return { rows, total };
}

export async function getReceipt(id: string) {
  if (!UUID_RE.test(id)) return null;
  const db = await getDb();
  const [receipt] = await db.select().from(schema.stockReceipts).where(eq(schema.stockReceipts.id, id));
  if (!receipt) return null;
  const items = await db
    .select({
      id: schema.stockReceiptItems.id,
      productId: schema.stockReceiptItems.productId,
      quantity: schema.stockReceiptItems.quantity,
      unitCost: schema.stockReceiptItems.unitCost,
      lineTotal: schema.stockReceiptItems.lineTotal,
      newSellingPrice: schema.stockReceiptItems.sellingPrice,
      name: p.name,
      sku: p.sku,
      barcode: p.barcode,
      unit: p.unit,
      onHand,
      reserved,
      damaged,
      costPrice: p.costPrice,
      sellingPrice: p.sellingPrice,
      minSellingPrice: p.minSellingPrice,
    })
    .from(schema.stockReceiptItems)
    .innerJoin(p, eq(p.id, schema.stockReceiptItems.productId))
    .leftJoin(ws, eq(ws.productId, p.id))
    .where(eq(schema.stockReceiptItems.receiptId, id))
    .orderBy(asc(p.name));
  return { receipt, items };
}

/* ---------------- Adjustments ---------------- */

export async function listAdjustments(f: { status?: string; page: number }) {
  const db = await getDb();
  const a = schema.stockAdjustments;
  const condition = f.status && ["pending", "posted", "rejected"].includes(f.status) ? eq(a.status, f.status as "pending") : undefined;
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: a.id,
        number: a.number,
        reason: a.reason,
        status: a.status,
        createdByName: a.createdByName,
        createdAt: a.createdAt,
        decidedByName: a.decidedByName,
        lines: sql<number>`(select count(*) from ${schema.stockAdjustmentItems} where ${col(schema.stockAdjustmentItems.adjustmentId)} = ${col(a.id)})`.mapWith(Number),
      })
      .from(a)
      .where(condition)
      .orderBy(sql`case when ${a.status} = 'pending' then 0 else 1 end`, desc(a.createdAt))
      .limit(DOCUMENT_PAGE_SIZE)
      .offset((f.page - 1) * DOCUMENT_PAGE_SIZE),
    db.select({ total: count() }).from(a).where(condition),
  ]);
  return { rows, total };
}

export async function getAdjustment(id: string) {
  if (!UUID_RE.test(id)) return null;
  const db = await getDb();
  const [adjustment] = await db.select().from(schema.stockAdjustments).where(eq(schema.stockAdjustments.id, id));
  if (!adjustment) return null;
  const items = await db
    .select({
      id: schema.stockAdjustmentItems.id,
      productId: schema.stockAdjustmentItems.productId,
      quantityChange: schema.stockAdjustmentItems.quantityChange,
      systemQuantity: schema.stockAdjustmentItems.systemQuantity,
      countedQuantity: schema.stockAdjustmentItems.countedQuantity,
      name: p.name,
      sku: p.sku,
      unit: p.unit,
      onHand,
      reserved,
      avgCost,
    })
    .from(schema.stockAdjustmentItems)
    .innerJoin(p, eq(p.id, schema.stockAdjustmentItems.productId))
    .leftJoin(ws, eq(ws.productId, p.id))
    .where(eq(schema.stockAdjustmentItems.adjustmentId, id))
    .orderBy(asc(p.name));
  return { adjustment, items };
}

/* ---------------- Damaged ---------------- */

export async function damagedProducts() {
  const db = await getDb();
  return db
    .select({ id: p.id, name: p.name, sku: p.sku, unit: p.unit, damaged, onHand, avgCost })
    .from(p)
    .innerJoin(ws, eq(ws.productId, p.id))
    .where(gt(ws.damaged, 0))
    .orderBy(asc(p.name));
}

export async function listDamageRecords(page: number) {
  const db = await getDb();
  const d = schema.damagedStock;
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({ record: d, productName: p.name, unit: p.unit })
      .from(d)
      .innerJoin(p, eq(p.id, d.productId))
      .orderBy(desc(d.createdAt))
      .limit(DOCUMENT_PAGE_SIZE)
      .offset((page - 1) * DOCUMENT_PAGE_SIZE),
    db.select({ total: count() }).from(d),
  ]);
  return { rows, total };
}

/**
 * Products that confirmed orders are waiting for: how much is still to fill, for how many orders,
 * since when — most urgent (oldest waiting order) first.
 */
export async function backorderProducts(limit = 50, dates: InventoryDates = {}) {
  const db = await getDb();
  const waiting = waitingForStock(dates);
  return db
    .select({
      productId: p.id,
      name: p.name,
      sku: p.sku,
      unit: p.unit,
      onHand,
      reserved,
      toFill: sql<number>`sum(${oi.quantity} - ${oi.reservedQuantity})`.mapWith(Number),
      orders: sql<number>`count(distinct ${oi.orderId})`.mapWith(Number),
      oldest: sql<Date>`min(coalesce(${o.confirmedAt}, ${o.createdAt}))`.mapWith((v) => new Date(v)),
      earliestDelivery: sql<string>`to_char(min(${o.deliveryDate}), 'YYYY-MM-DD')`,
    })
    .from(oi)
    .innerJoin(o, eq(o.id, oi.orderId))
    .innerJoin(p, eq(p.id, oi.productId))
    .leftJoin(ws, eq(ws.productId, p.id))
    .where(waiting)
    .groupBy(p.id, p.name, p.sku, p.unit, ws.onHand, ws.reserved)
    .orderBy(sql`min(coalesce(${o.confirmedAt}, ${o.createdAt}))`, asc(p.name))
    .limit(limit);
}

export async function backorderTotals(dates: InventoryDates = {}) {
  const db = await getDb();
  const [row] = await db
    .select({
      products: sql<number>`count(distinct ${oi.productId})`.mapWith(Number),
      orders: sql<number>`count(distinct ${oi.orderId})`.mapWith(Number),
    })
    .from(oi)
    .innerJoin(o, eq(o.id, oi.orderId))
    .where(waitingForStock(dates));
  return row;
}

/** Every order line still waiting for stock, oldest order first (for the printed sheet). */
export async function backorderLines(limit = 1000, dates: InventoryDates = {}) {
  const db = await getDb();
  const cu = schema.customers;
  return db
    .select({
      orderId: o.id,
      number: o.number,
      customer: sql<string>`coalesce(${cu.businessName}, ${cu.name})`,
      phone: o.contactPhone,
      since: sql<Date>`coalesce(${o.confirmedAt}, ${o.createdAt})`.mapWith((v) => new Date(v)),
      deliveryDate: sql<string>`to_char(${o.deliveryDate}, 'YYYY-MM-DD')`,
      productId: p.id,
      sku: p.sku,
      name: p.name,
      unit: p.unit,
      ordered: oi.quantity,
      reserved: oi.reservedQuantity,
    })
    .from(oi)
    .innerJoin(o, eq(o.id, oi.orderId))
    .innerJoin(cu, eq(cu.id, o.customerId))
    .innerJoin(p, eq(p.id, oi.productId))
    .where(waitingForStock(dates))
    .orderBy(sql`coalesce(${o.confirmedAt}, ${o.createdAt})`, asc(o.number), asc(p.name))
    .limit(limit);
}
