"use server";

import { eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import type { AdjustmentReason } from "@/lib/db/schema";
import { getDb, schema } from "@/lib/db";
import { nextDocumentNumber, postMovement, StockError } from "@/lib/inventory";
import { ADJUSTMENT_REASON_KEYS, ADJUSTMENT_REASONS } from "@/lib/inventory-labels";
import { loadLineProducts, parseLines, readLines } from "@/lib/inventory-lines";
import { notify } from "@/lib/notifications";
import { parseQuantity, roundQty } from "@/lib/products";
import { formValues, type FormState } from "@/lib/validation";

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });

function refresh(id?: string) {
  invalidate("stock", "notifications");
  revalidatePath("/inventory", "layout");
  revalidatePath("/products", "layout");
  revalidatePath("/dashboard");
  if (id) revalidatePath(`/inventory/adjustments/${id}`);
}

function readReason(formData: FormData): AdjustmentReason | null {
  const reason = String(formData.get("reason") ?? "");
  return (ADJUSTMENT_REASON_KEYS as string[]).includes(reason) ? (reason as AdjustmentReason) : null;
}

async function currentOnHand(productIds: string[]): Promise<Map<string, number>> {
  if (!productIds.length) return new Map();
  const db = await getDb();
  const rows = await db
    .select({ productId: schema.warehouseStock.productId, onHand: schema.warehouseStock.onHand })
    .from(schema.warehouseStock)
    .where(inArray(schema.warehouseStock.productId, productIds));
  return new Map(rows.map((r) => [r.productId, r.onHand]));
}

async function createAdjustment(
  user: CurrentUser,
  reason: AdjustmentReason,
  notes: string | null,
  lines: { productId: string; quantityChange: number; systemQuantity: number; countedQuantity: number | null }[],
): Promise<string> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const number = await nextDocumentNumber(tx, "adjustment");
    const [created] = await tx
      .insert(schema.stockAdjustments)
      .values({ number, reason, notes, createdById: user.id, createdByName: user.fullName })
      .returning({ id: schema.stockAdjustments.id });
    await tx.insert(schema.stockAdjustmentItems).values(lines.map((l) => ({ ...l, adjustmentId: created.id })));
    await audit(
      {
        actor: actorOf(user),
        action: "inventory.adjustment_request",
        entityType: "adjustment",
        entityId: created.id,
        summary: `Requested ${number} (${ADJUSTMENT_REASONS[reason].label}) for ${lines.length} product${lines.length === 1 ? "" : "s"}`,
        metadata: { reason, lines: lines.length },
      },
      tx,
    );
    await notify(tx, {
      type: "adjustment.pending",
      title: `Stock adjustment ${number} waiting for approval`,
      body: `${ADJUSTMENT_REASONS[reason].label} · ${lines.length} product${lines.length === 1 ? "" : "s"} · requested by ${user.fullName}`,
      href: `/inventory/adjustments/${created.id}`,
      to: { permission: "inventory.approve" },
      actor: user,
    });
    return created.id;
  });
}

/** A manual adjustment: each line is a signed change (+ found, − lost/expired…). */
export async function requestAdjustment(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("inventory.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const values = formValues(formData);

  const reason = readReason(formData);
  if (!reason) return { status: "error", fieldErrors: { reason: ["Choose a reason"] }, values };
  const notes = String(formData.get("notes") ?? "").trim().slice(0, 1000) || null;
  if ((reason === "other" || reason === "lost") && !notes) {
    return { status: "error", fieldErrors: { notes: ["Explain what happened"] }, values };
  }

  const raw = readLines(formData);
  if (!raw) return { status: "error", message: "The product lines could not be read. Reload and try again.", values };
  const parsed = await parseLines(raw, { mode: "signed" });
  if (!parsed.ok) return { status: "error", message: parsed.errors.join(" "), values };

  const stock = await currentOnHand(parsed.lines.map((l) => l.productId));
  const tooMuch = parsed.lines.filter((l) => (stock.get(l.productId) ?? 0) + l.quantity < 0);
  if (tooMuch.length) {
    return {
      status: "error",
      message: `Can't remove more than is on hand: ${tooMuch.map((l) => `"${l.name}" has ${stock.get(l.productId) ?? 0}`).join(", ")}.`,
      values,
    };
  }

  const id = await createAdjustment(
    auth.user,
    reason,
    notes,
    parsed.lines.map((l) => ({
      productId: l.productId,
      quantityChange: l.quantity,
      systemQuantity: stock.get(l.productId) ?? 0,
      countedQuantity: null,
    })),
  );
  refresh(id);
  redirect(`/inventory/adjustments/${id}?requested=1`);
}

/** Stock take: counted quantities become an adjustment for every product that differs. */
export async function submitStockTake(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("inventory.manage");
  if (!auth.ok) return { status: "error", message: auth.error };

  const reason = readReason(formData);
  if (reason !== "count_correction" && reason !== "opening_stock") {
    return { status: "error", message: "Choose whether this is a regular stock count or the opening stock." };
  }
  const notes = String(formData.get("notes") ?? "").trim().slice(0, 1000) || null;

  let counts: { productId: string; counted: string }[];
  try {
    counts = JSON.parse(String(formData.get("counts") ?? "[]"));
    if (!Array.isArray(counts)) throw new Error();
  } catch {
    return { status: "error", message: "The counts could not be read. Reload and try again." };
  }
  counts = counts.filter((c) => String(c.counted ?? "").trim() !== "");
  if (counts.length === 0) return { status: "error", message: "Enter at least one counted quantity." };
  if (counts.length > 2000) return { status: "error", message: "Count at most 2,000 products at a time." };

  const products = await loadLineProducts(counts.map((c) => String(c.productId)));
  const stock = await currentOnHand([...products.keys()]);
  const errors: string[] = [];
  const lines: { productId: string; quantityChange: number; systemQuantity: number; countedQuantity: number }[] = [];
  for (const c of counts) {
    const product = products.get(String(c.productId));
    if (!product || !product.isActive) continue;
    const counted = parseQuantity(String(c.counted), product.unit);
    if (Number.isNaN(counted)) {
      errors.push(`"${product.name}": counted quantity must be a ${product.unit === "kg" || product.unit === "l" ? "number" : "whole number"}.`);
      continue;
    }
    const system = stock.get(product.id) ?? 0;
    const change = roundQty(counted - system);
    if (change !== 0) lines.push({ productId: product.id, quantityChange: change, systemQuantity: system, countedQuantity: counted });
  }
  if (errors.length) return { status: "error", message: errors.slice(0, 5).join(" ") + (errors.length > 5 ? ` …and ${errors.length - 5} more.` : "") };
  if (lines.length === 0) {
    return { status: "success", message: `All ${counts.length} counted products match the system. Nothing to adjust.` };
  }

  const id = await createAdjustment(auth.user, reason, notes, lines);
  refresh(id);
  redirect(`/inventory/adjustments/${id}?requested=1`);
}

/**
 * Approves and posts an adjustment. Segregation of duties: the requester can't approve their
 * own request (Admins excepted, for very small teams).
 */
export async function approveAdjustment(id: string, note: string): Promise<FormState> {
  const auth = await authorizeAction("inventory.approve");
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  const db = await getDb();

  try {
    await db.transaction(async (tx) => {
      const [adjustment] = await tx.select().from(schema.stockAdjustments).where(eq(schema.stockAdjustments.id, id)).for("update");
      if (!adjustment) throw new StockError("This adjustment no longer exists.");
      if (adjustment.status !== "pending") throw new StockError("This adjustment was already decided.");
      if (adjustment.createdById === user.id && user.role !== "admin") {
        throw new StockError("You can't approve your own request. Ask another approver or an Admin.");
      }
      const items = await tx.select().from(schema.stockAdjustmentItems).where(eq(schema.stockAdjustmentItems.adjustmentId, id));
      for (const item of items) {
        await postMovement(tx, {
          productId: item.productId,
          type: "adjustment",
          quantity: item.quantityChange,
          reference: { type: "adjustment", id, number: adjustment.number },
          note: ADJUSTMENT_REASONS[adjustment.reason].label + (adjustment.notes ? ` — ${adjustment.notes}` : ""),
          actor: user,
        });
      }
      await tx
        .update(schema.stockAdjustments)
        .set({ status: "posted", decidedById: user.id, decidedByName: user.fullName, decidedAt: new Date(), decisionNote: note.trim().slice(0, 500) || null })
        .where(eq(schema.stockAdjustments.id, id));
      await audit(
        {
          actor: actorOf(user),
          action: "inventory.adjustment_approve",
          entityType: "adjustment",
          entityId: id,
          summary: `Approved ${adjustment.number} (${ADJUSTMENT_REASONS[adjustment.reason].label}) requested by ${adjustment.createdByName}`,
          metadata: { lines: items.length, note: note.trim() || undefined },
        },
        tx,
      );
    });
  } catch (error) {
    if (error instanceof StockError) return { status: "error", message: error.message };
    throw error;
  }
  refresh(id);
  return { status: "success", message: "Approved — stock updated." };
}

export async function rejectAdjustment(id: string, note: string): Promise<FormState> {
  const auth = await authorizeAction("inventory.approve");
  if (!auth.ok) return { status: "error", message: auth.error };
  const reason = note.trim();
  if (!reason) return { status: "error", message: "Give a reason for rejecting." };

  const db = await getDb();
  const [adjustment] = await db.select().from(schema.stockAdjustments).where(eq(schema.stockAdjustments.id, id));
  if (!adjustment) return { status: "error", message: "This adjustment no longer exists." };
  if (adjustment.status !== "pending") return { status: "error", message: "This adjustment was already decided." };

  await db.transaction(async (tx) => {
    await tx
      .update(schema.stockAdjustments)
      .set({ status: "rejected", decidedById: auth.user.id, decidedByName: auth.user.fullName, decidedAt: new Date(), decisionNote: reason.slice(0, 500) })
      .where(eq(schema.stockAdjustments.id, id));
    await audit(
      {
        actor: actorOf(auth.user),
        action: "inventory.adjustment_reject",
        entityType: "adjustment",
        entityId: id,
        summary: `Rejected ${adjustment.number} requested by ${adjustment.createdByName}`,
        metadata: { reason },
      },
      tx,
    );
  });
  refresh(id);
  return { status: "success", message: `${adjustment.number} rejected. Stock was not changed.` };
}
