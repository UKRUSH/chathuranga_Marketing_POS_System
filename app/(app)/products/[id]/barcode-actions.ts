"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { authorizeAction } from "@/lib/auth/dal";
import { invalidate } from "@/lib/cache";
import { getDb, schema } from "@/lib/db";
import { allocateUnitBarcodes, labellableUnits, lockUnitBarcodes, StockError } from "@/lib/inventory";
import { formatQty } from "@/lib/products";
import { formatSerialRange, tracksUnitBarcodes } from "@/lib/unit-barcodes";
import { formValues, type FormState } from "@/lib/validation";

/**
 * Gives unit barcodes to stock that was already on the shelf before it had any (stock received
 * before unit barcodes existed, or added by an adjustment). New deliveries get theirs when their
 * goods receipt is posted, so this is only for catching up — at most what is on hand right now.
 */
export async function labelExistingStock(productId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("inventory.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const values = formValues(formData);
  const raw = String(formData.get("quantity") ?? "").replace(/[,\s]/g, "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 200) || null;
  if (!/^\d+$/.test(raw) || Number(raw) < 1) {
    return { status: "error", fieldErrors: { quantity: ["Enter a whole number of units"] }, values };
  }
  const quantity = Number(raw);

  const db = await getDb();
  let range: string;
  try {
    range = await db.transaction(async (tx) => {
      await lockUnitBarcodes(tx);
      const [product] = await tx
        .select({ name: schema.products.name, unit: schema.products.unit })
        .from(schema.products)
        .where(eq(schema.products.id, productId));
      if (!product) throw new StockError("This product no longer exists.");
      if (!tracksUnitBarcodes(product.unit)) throw new StockError(`Products sold by ${product.unit} don't get unit barcodes.`);
      const max = await labellableUnits(tx, productId);
      if (max === 0) throw new StockError("All stock on hand already has unit barcodes. Reprint lost labels from the restock history instead.");
      if (quantity > max) {
        throw new StockError(`Only ${formatQty(max, product.unit)} on hand came in without unit barcodes, so at most that many can be labelled.`);
      }
      const batch = await allocateUnitBarcodes(tx, { productId, quantity, source: "existing_stock", note, actor: auth.user });
      const label = formatSerialRange(batch.firstSerial, batch.lastSerial);
      await audit(
        {
          actor: { id: auth.user.id, fullName: auth.user.fullName, role: auth.user.role },
          action: "inventory.unit_barcodes",
          entityType: "product",
          entityId: productId,
          summary: `Made ${quantity} unit barcode${quantity === 1 ? "" : "s"} (${label}) for stock of "${product.name}" already on hand`,
          metadata: { batchId: batch.id, firstSerial: batch.firstSerial, lastSerial: batch.lastSerial, quantity, ...(note ? { note } : {}) },
        },
        tx,
      );
      return label;
    });
  } catch (error) {
    if (error instanceof StockError) return { status: "error", message: error.message, values };
    throw error;
  }

  invalidate("stock", "catalog");
  revalidatePath(`/products/${productId}`);
  return { status: "success", message: `${quantity} unit barcode${quantity === 1 ? "" : "s"} made: ${range}.` };
}
