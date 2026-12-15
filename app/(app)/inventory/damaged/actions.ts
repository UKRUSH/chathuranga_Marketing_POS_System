"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { audit } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { getDb, schema } from "@/lib/db";
import { MAX_IMAGE_BYTES, saveFile, sniffImageType } from "@/lib/files";
import { nextDocumentNumber, postMovement, StockError } from "@/lib/inventory";
import { loadLineProducts } from "@/lib/inventory-lines";
import { formatQty, parseQuantity } from "@/lib/products";
import { formValues, type FormState } from "@/lib/validation";

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });

function refresh() {
  invalidate("stock", "notifications");
  revalidatePath("/inventory", "layout");
  revalidatePath("/products", "layout");
  revalidatePath("/dashboard");
}

/** Moves sellable stock into the damaged bucket, with a reason and an optional photo. */
export async function recordDamage(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("inventory.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const values = formValues(formData);

  const productId = String(formData.get("productId") ?? "");
  const product = (await loadLineProducts([productId])).get(productId);
  if (!product) return { status: "error", fieldErrors: { productId: ["Choose a product"] }, values };

  const quantity = parseQuantity(String(formData.get("quantity") ?? ""), product.unit);
  if (Number.isNaN(quantity) || quantity <= 0) {
    return { status: "error", fieldErrors: { quantity: ["Enter how many are damaged"] }, values };
  }
  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length < 3) return { status: "error", fieldErrors: { reason: ["Describe the damage"] }, values };

  let photo: { data: Buffer; contentType: string } | null = null;
  const file = formData.get("photo");
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_IMAGE_BYTES) return { status: "error", fieldErrors: { photo: ["Photo is too large (max 3 MB)"] }, values };
    const data = Buffer.from(await file.arrayBuffer());
    const contentType = sniffImageType(data);
    if (!contentType) return { status: "error", fieldErrors: { photo: ["Only JPEG, PNG or WebP photos"] }, values };
    photo = { data, contentType };
  }

  const user = auth.user;
  const db = await getDb();
  // Pre-check so an obviously impossible request doesn't use up a DMG number
  // (postMovement re-checks under a row lock inside the transaction).
  const [stock] = await db
    .select({ onHand: schema.warehouseStock.onHand, reserved: schema.warehouseStock.reserved })
    .from(schema.warehouseStock)
    .where(eq(schema.warehouseStock.productId, productId));
  const available = (stock?.onHand ?? 0) - (stock?.reserved ?? 0);
  if (quantity > available) {
    return {
      status: "error",
      fieldErrors: { quantity: [`Only ${formatQty(Math.max(available, 0), product.unit)} of "${product.name}" can be marked damaged (the rest is reserved or not in stock)`] },
      values,
    };
  }
  let number = "";
  try {
    await db.transaction(async (tx) => {
      number = await nextDocumentNumber(tx, "damage");
      const photoFileId = photo ? await saveFile(tx, { ...photo, createdById: user.id }) : null;
      const [record] = await tx
        .insert(schema.damagedStock)
        .values({ number, productId, quantity, reason: reason.slice(0, 500), photoFileId, createdById: user.id, createdByName: user.fullName })
        .returning({ id: schema.damagedStock.id });
      await postMovement(tx, {
        productId,
        type: "damage",
        quantity: -quantity,
        damagedQuantity: quantity,
        reference: { type: "damage", id: record.id, number },
        note: reason.slice(0, 500),
        actor: user,
      });
      await audit(
        {
          actor: actorOf(user),
          action: "inventory.damage_record",
          entityType: "product",
          entityId: productId,
          summary: `Recorded ${formatQty(quantity, product.unit)} of "${product.name}" as damaged (${number})`,
          metadata: { reason, photo: !!photo },
        },
        tx,
      );
    });
  } catch (error) {
    if (error instanceof StockError) return { status: "error", message: error.message, values };
    throw error;
  }

  refresh();
  return { status: "success", message: `${number}: ${formatQty(quantity, product.unit)} of "${product.name}" moved to damaged stock.` };
}

async function damagedAction(
  kind: "dispose" | "restore",
  productId: string,
  quantityText: string,
  note: string,
): Promise<FormState> {
  // Both change stock value, so they need approval rights.
  const auth = await authorizeAction("inventory.approve");
  if (!auth.ok) return { status: "error", message: auth.error };

  const product = (await loadLineProducts([productId])).get(productId);
  if (!product) return { status: "error", message: "Product not found." };
  const quantity = parseQuantity(quantityText, product.unit);
  if (Number.isNaN(quantity) || quantity <= 0) return { status: "error", message: "Enter a valid quantity." };
  const reason = note.trim();
  if (reason.length < 3) return { status: "error", message: "Add a short note (e.g. destroyed, returned to supplier)." };

  const user = auth.user;
  const db = await getDb();
  try {
    await db.transaction(async (tx) => {
      await postMovement(tx, {
        productId,
        type: kind === "dispose" ? "damage_disposal" : "damage_restore",
        quantity: kind === "dispose" ? 0 : quantity,
        damagedQuantity: -quantity,
        note: reason.slice(0, 500),
        actor: user,
      });
      await audit(
        {
          actor: actorOf(user),
          action: kind === "dispose" ? "inventory.damage_dispose" : "inventory.damage_restore",
          entityType: "product",
          entityId: productId,
          summary:
            kind === "dispose"
              ? `Wrote off ${formatQty(quantity, product.unit)} of damaged "${product.name}"`
              : `Restored ${formatQty(quantity, product.unit)} of "${product.name}" from damaged to sellable`,
          metadata: { reason },
        },
        tx,
      );
    });
  } catch (error) {
    if (error instanceof StockError) return { status: "error", message: error.message };
    throw error;
  }
  refresh();
  return {
    status: "success",
    message: kind === "dispose" ? `Wrote off ${formatQty(quantity, product.unit)} of "${product.name}".` : `${formatQty(quantity, product.unit)} back in sellable stock.`,
  };
}

export async function disposeDamaged(productId: string, quantity: string, note: string): Promise<FormState> {
  return damagedAction("dispose", productId, quantity, note);
}

export async function restoreDamaged(productId: string, quantity: string, note: string): Promise<FormState> {
  return damagedAction("restore", productId, quantity, note);
}
