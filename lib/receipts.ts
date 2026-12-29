import "server-only";
import { eq, inArray } from "drizzle-orm";
import { schema, type Transaction } from "@/lib/db";
import { allocateUnitBarcodes, lockUnitBarcodes, nextDocumentNumber, postMovement } from "@/lib/inventory";
import { tracksUnitBarcodes } from "@/lib/unit-barcodes";

/** A saved receipt line, as stored in stock_receipt_items. */
export type ReceiptLine = { id: string; productId: string; quantity: number; unitCost: number; sellingPrice?: number | null };

/**
 * Posts a draft receipt: adds each line's stock to the warehouse, gives every countable unit its
 * own barcode (one new block of serials per line — earlier blocks are never touched), and marks
 * the receipt posted. Runs inside the caller's transaction, after the caller has checked the
 * receipt is still a draft (under FOR UPDATE), so a receipt can only ever be posted once.
 * The product's cost price becomes the latest purchase cost, and a selling price entered on the
 * line becomes its new selling price; either change is written to the price history.
 */
export async function postReceiptLines(
  tx: Transaction,
  receipt: { id: string; number: string; supplierName: string },
  lines: ReceiptLine[],
  user: { id: string; fullName: string },
) {
  const products = await tx
    .select({
      id: schema.products.id,
      unit: schema.products.unit,
      costPrice: schema.products.costPrice,
      sellingPrice: schema.products.sellingPrice,
      minSellingPrice: schema.products.minSellingPrice,
    })
    .from(schema.products)
    .where(inArray(schema.products.id, [...new Set(lines.map((l) => l.productId))]));
  const unitOf = new Map(products.map((p) => [p.id, p.unit]));
  const labelled = lines.filter((l) => tracksUnitBarcodes(unitOf.get(l.productId) ?? "kg") && Number.isInteger(l.quantity) && l.quantity > 0);

  // Lock order: unit barcodes first, then stock rows (postMovement), the same everywhere.
  if (labelled.length) await lockUnitBarcodes(tx);

  for (const line of lines) {
    await postMovement(tx, {
      productId: line.productId,
      type: "receipt",
      quantity: line.quantity,
      unitCost: line.unitCost,
      reference: { type: "receipt", id: receipt.id, number: receipt.number },
      note: `From ${receipt.supplierName}`,
      actor: user,
    });
  }
  for (const line of labelled) {
    await allocateUnitBarcodes(tx, {
      productId: line.productId,
      quantity: line.quantity,
      source: "receipt",
      receipt: { id: receipt.id, number: receipt.number, itemId: line.id },
      actor: user,
    });
  }

  const byId = new Map(products.map((p) => [p.id, p]));
  for (const line of lines) {
    const product = byId.get(line.productId);
    if (!product) continue;
    const costPrice = line.unitCost > 0 ? line.unitCost : product.costPrice;
    const sellingPrice = line.sellingPrice != null && line.sellingPrice > 0 ? line.sellingPrice : product.sellingPrice;
    if (costPrice === product.costPrice && sellingPrice === product.sellingPrice) continue;
    await tx
      .update(schema.products)
      .set({ costPrice, sellingPrice, updatedAt: new Date() })
      .where(eq(schema.products.id, product.id));
    await tx.insert(schema.productPriceHistory).values({
      productId: product.id,
      costPrice,
      sellingPrice,
      minSellingPrice: product.minSellingPrice,
      reason: `Restock ${receipt.number}`,
      changedById: user.id,
      changedByName: user.fullName,
    });
    product.costPrice = costPrice;
    product.sellingPrice = sellingPrice;
  }

  await tx
    .update(schema.stockReceipts)
    .set({ status: "posted", postedById: user.id, postedByName: user.fullName, postedAt: new Date() })
    .where(eq(schema.stockReceipts.id, receipt.id));
}

/**
 * Creates and posts a one-line receipt in one go — used for the opening stock entered with a new
 * product, so that stock has a GRN, a ledger row and unit barcodes like any restock.
 */
export async function receiveImmediately(
  tx: Transaction,
  input: {
    productId: string;
    quantity: number;
    unitCost: number;
    supplierName: string;
    receivedOn: string;
    notes?: string | null;
    user: { id: string; fullName: string };
  },
) {
  const lineTotal = Math.round(input.quantity * input.unitCost * 100) / 100;
  const [receipt] = await tx
    .insert(schema.stockReceipts)
    .values({
      number: await nextDocumentNumber(tx, "grn"),
      supplierName: input.supplierName,
      receivedOn: input.receivedOn,
      notes: input.notes ?? null,
      totalCost: lineTotal,
      createdById: input.user.id,
      createdByName: input.user.fullName,
    })
    .returning({ id: schema.stockReceipts.id, number: schema.stockReceipts.number });
  const [item] = await tx
    .insert(schema.stockReceiptItems)
    .values({ receiptId: receipt.id, productId: input.productId, quantity: input.quantity, unitCost: input.unitCost, lineTotal })
    .returning({ id: schema.stockReceiptItems.id });
  await postReceiptLines(
    tx,
    { ...receipt, supplierName: input.supplierName },
    [{ id: item.id, productId: input.productId, quantity: input.quantity, unitCost: input.unitCost }],
    input.user,
  );
  return receipt;
}
