import "server-only";
import { and, asc, desc, eq, inArray, lte, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { parseUnitBarcode, type SerialRanges } from "@/lib/unit-barcodes";

const b = schema.unitBarcodeBatches;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The block a serial belongs to (blocks never overlap, so at most one). */
export async function batchForSerial(serial: number) {
  const db = await getDb();
  const [row] = await db.select().from(b).where(lte(b.firstSerial, serial)).orderBy(desc(b.firstSerial)).limit(1);
  return row && row.lastSerial >= serial ? row : null;
}

/** A scanned unit barcode → its product id, or null when the code isn't a known unit barcode. */
export async function productIdForUnitCode(code: string): Promise<string | null> {
  const serial = parseUnitBarcode(code);
  if (serial === null) return null;
  return (await batchForSerial(serial))?.productId ?? null;
}

/** Every block for one product, newest first, with what it came from. */
export async function productUnitBatches(productId: string) {
  if (!UUID_RE.test(productId)) return [];
  const db = await getDb();
  return db
    .select({
      id: b.id,
      firstSerial: b.firstSerial,
      lastSerial: b.lastSerial,
      quantity: b.quantity,
      source: b.source,
      receiptId: b.receiptId,
      referenceNumber: b.referenceNumber,
      note: b.note,
      createdByName: b.createdByName,
      createdAt: b.createdAt,
      supplierName: schema.stockReceipts.supplierName,
      receivedOn: schema.stockReceipts.receivedOn,
    })
    .from(b)
    .leftJoin(schema.stockReceipts, eq(schema.stockReceipts.id, b.receiptId))
    .where(eq(b.productId, productId))
    .orderBy(desc(b.createdAt), desc(b.firstSerial));
}

export type ProductUnitBatch = Awaited<ReturnType<typeof productUnitBatches>>[number];

/**
 * Restock history for one product: every posted goods receipt line (including opening stock),
 * newest first, with the block of unit barcodes it was given (none for kg / l products).
 */
export async function productRestocks(productId: string, limit = 50) {
  if (!UUID_RE.test(productId)) return [];
  const db = await getDb();
  const r = schema.stockReceipts;
  const i = schema.stockReceiptItems;
  return db
    .select({
      itemId: i.id,
      receiptId: r.id,
      number: r.number,
      supplierName: r.supplierName,
      receivedOn: r.receivedOn,
      postedAt: r.postedAt,
      postedByName: r.postedByName,
      quantity: i.quantity,
      unitCost: i.unitCost,
      batchId: b.id,
      firstSerial: b.firstSerial,
      lastSerial: b.lastSerial,
    })
    .from(i)
    .innerJoin(r, eq(r.id, i.receiptId))
    .leftJoin(b, eq(b.receiptItemId, i.id))
    .where(and(eq(i.productId, productId), eq(r.status, "posted")))
    .orderBy(desc(r.postedAt), desc(r.number))
    .limit(limit);
}

export type ProductRestock = Awaited<ReturnType<typeof productRestocks>>[number];

/** receipt item id → its block, for the receipt detail page. */
export async function receiptUnitBatches(receiptId: string) {
  if (!UUID_RE.test(receiptId)) return new Map<string, { id: string; firstSerial: number; lastSerial: number }>();
  const db = await getDb();
  const rows = await db
    .select({ id: b.id, itemId: b.receiptItemId, firstSerial: b.firstSerial, lastSerial: b.lastSerial })
    .from(b)
    .where(eq(b.receiptId, receiptId));
  return new Map(rows.filter((row) => row.itemId).map((row) => [row.itemId!, row]));
}

/** One block with what the label sheet needs to print it. */
export async function unitBatchForLabels(batchId: string) {
  if (!UUID_RE.test(batchId)) return null;
  const db = await getDb();
  const p = schema.products;
  const [row] = await db
    .select({
      id: b.id,
      firstSerial: b.firstSerial,
      lastSerial: b.lastSerial,
      quantity: b.quantity,
      referenceNumber: b.referenceNumber,
      source: b.source,
      productId: p.id,
      name: p.name,
      sku: p.sku,
      sellingPrice: p.sellingPrice,
      unit: p.unit,
    })
    .from(b)
    .innerJoin(p, eq(p.id, b.productId))
    .where(eq(b.id, batchId));
  return row ?? null;
}

export type LabelBatch = NonNullable<Awaited<ReturnType<typeof unitBatchForLabels>>>;

/** Labelled units per product (all blocks ever made), for the product and stock pages. */
export async function unitBarcodeTotals(productIds: string[]) {
  const ids = productIds.filter((id) => UUID_RE.test(id));
  if (!ids.length) return new Map<string, { units: number; batches: number }>();
  const db = await getDb();
  const rows = await db
    .select({
      productId: b.productId,
      units: sql<number>`coalesce(sum(${b.quantity}), 0)`.mapWith(Number),
      batches: sql<number>`count(*)`.mapWith(Number),
    })
    .from(b)
    .where(inArray(b.productId, ids))
    .groupBy(b.productId);
  return new Map(rows.map((r) => [r.productId, { units: r.units, batches: r.batches }]));
}

/** [first, last] blocks per product, so the POS can recognise unit barcodes offline. */
export async function unitRangesFor(productIds: string[]): Promise<Map<string, SerialRanges>> {
  const ids = productIds.filter((id) => UUID_RE.test(id));
  const map = new Map<string, SerialRanges>();
  if (!ids.length) return map;
  const db = await getDb();
  const rows = await db
    .select({ productId: b.productId, first: b.firstSerial, last: b.lastSerial })
    .from(b)
    .where(inArray(b.productId, ids))
    .orderBy(asc(b.firstSerial));
  for (const r of rows) {
    const list = map.get(r.productId) ?? [];
    list.push([r.first, r.last]);
    map.set(r.productId, list);
  }
  return map;
}
