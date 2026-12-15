"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { getDb, schema, type Transaction } from "@/lib/db";
import { formatMoney, todayIso } from "@/lib/format";
import { nextDocumentNumber, postMovement, StockError } from "@/lib/inventory";
import { parseLines, readLines, type ParsedLine } from "@/lib/inventory-lines";
import { formValues, receiptHeaderSchema, validationError, type FormState } from "@/lib/validation";

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });
const round2 = (n: number) => Math.round(n * 100) / 100;

function refresh(id?: string) {
  invalidate("stock", "catalog", "notifications");
  revalidatePath("/inventory", "layout");
  revalidatePath("/products", "layout");
  revalidatePath("/dashboard");
  if (id) revalidatePath(`/inventory/receipts/${id}`);
}

/** Adds the stock for every line of a draft receipt and marks it posted. */
async function postReceiptLines(
  tx: Transaction,
  receipt: { id: string; number: string; supplierName: string },
  lines: { productId: string; quantity: number; unitCost: number }[],
  user: CurrentUser,
) {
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
  await tx
    .update(schema.stockReceipts)
    .set({ status: "posted", postedById: user.id, postedByName: user.fullName, postedAt: new Date() })
    .where(eq(schema.stockReceipts.id, receipt.id));
}

/**
 * Create or update a draft receipt; with intent=post it is posted in the same transaction.
 * Posted receipts are final — mistakes are corrected with an adjustment.
 */
export async function saveReceipt(receiptId: string | null, _prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("inventory.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const values = formValues(formData);
  const intent = formData.get("intent") === "post" ? "post" : "draft";

  const header = receiptHeaderSchema.safeParse({
    supplierName: formData.get("supplierName") ?? "",
    supplierReference: formData.get("supplierReference") ?? "",
    receivedOn: formData.get("receivedOn") ?? "",
    notes: formData.get("notes") ?? "",
  });
  if (!header.success) return validationError(header.error, values);
  if (header.data.receivedOn > todayIso()) {
    return { status: "error", fieldErrors: { receivedOn: ["The date can't be in the future"] }, values };
  }

  const raw = readLines(formData);
  if (!raw) return { status: "error", message: "The product lines could not be read. Reload the page and try again.", values };
  const parsed = await parseLines(raw, { mode: "in", withCost: true });
  if (!parsed.ok) return { status: "error", message: parsed.errors.join(" "), values };
  const lines = parsed.lines as (ParsedLine & { unitCost: number })[];
  const totalCost = round2(lines.reduce((sum, l) => sum + l.quantity * l.unitCost, 0));

  const user = auth.user;
  const db = await getDb();
  let id: string;
  try {
    id = await db.transaction(async (tx) => {
      let receipt: { id: string; number: string };
      if (receiptId) {
        const [existing] = await tx
          .select({ id: schema.stockReceipts.id, number: schema.stockReceipts.number, status: schema.stockReceipts.status })
          .from(schema.stockReceipts)
          .where(eq(schema.stockReceipts.id, receiptId))
          .for("update");
        if (!existing) throw new StockError("This receipt no longer exists.");
        if (existing.status !== "draft") throw new StockError("Only draft receipts can be changed.");
        await tx
          .update(schema.stockReceipts)
          .set({ ...header.data, totalCost })
          .where(eq(schema.stockReceipts.id, receiptId));
        await tx.delete(schema.stockReceiptItems).where(eq(schema.stockReceiptItems.receiptId, receiptId));
        receipt = existing;
      } else {
        const [created] = await tx
          .insert(schema.stockReceipts)
          .values({
            ...header.data,
            number: await nextDocumentNumber(tx, "grn"),
            totalCost,
            createdById: user.id,
            createdByName: user.fullName,
          })
          .returning({ id: schema.stockReceipts.id, number: schema.stockReceipts.number });
        receipt = created;
      }

      await tx.insert(schema.stockReceiptItems).values(
        lines.map((l) => ({
          receiptId: receipt.id,
          productId: l.productId,
          quantity: l.quantity,
          unitCost: l.unitCost,
          lineTotal: round2(l.quantity * l.unitCost),
        })),
      );

      if (intent === "post") {
        await postReceiptLines(tx, { ...receipt, supplierName: header.data.supplierName }, lines, user);
      }

      await audit(
        {
          actor: actorOf(user),
          action: intent === "post" ? "inventory.receipt_post" : "inventory.receipt_save",
          entityType: "receipt",
          entityId: receipt.id,
          summary:
            intent === "post"
              ? `Received ${lines.length} product${lines.length === 1 ? "" : "s"} from ${header.data.supplierName} (${receipt.number}, ${formatMoney(totalCost)})`
              : `Saved draft ${receipt.number} from ${header.data.supplierName}`,
          metadata: { lines: lines.length, totalCost, supplierReference: header.data.supplierReference },
        },
        tx,
      );
      return receipt.id;
    });
  } catch (error) {
    if (error instanceof StockError) return { status: "error", message: error.message, values };
    throw error;
  }

  refresh(id);
  redirect(`/inventory/receipts/${id}?${intent === "post" ? "posted" : "saved"}=1`);
}

/** Posts a saved draft from its detail page. */
export async function postReceipt(id: string): Promise<FormState> {
  const auth = await authorizeAction("inventory.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  const db = await getDb();

  try {
    await db.transaction(async (tx) => {
      const [receipt] = await tx.select().from(schema.stockReceipts).where(eq(schema.stockReceipts.id, id)).for("update");
      if (!receipt) throw new StockError("This receipt no longer exists.");
      if (receipt.status !== "draft") throw new StockError("This receipt was already posted or cancelled.");
      const items = await tx.select().from(schema.stockReceiptItems).where(eq(schema.stockReceiptItems.receiptId, id));
      if (items.length === 0) throw new StockError("The receipt has no products.");
      // Products may have been deactivated since the draft was saved.
      const inactive = await tx
        .select({ name: schema.products.name, isActive: schema.products.isActive })
        .from(schema.products)
        .innerJoin(schema.stockReceiptItems, eq(schema.stockReceiptItems.productId, schema.products.id))
        .where(eq(schema.stockReceiptItems.receiptId, id));
      const blocked = inactive.filter((r) => !r.isActive).map((r) => r.name);
      if (blocked.length) throw new StockError(`Inactive products can't receive stock: ${blocked.join(", ")}. Edit the draft first.`);

      await postReceiptLines(tx, receipt, items, user);
      await audit(
        {
          actor: actorOf(user),
          action: "inventory.receipt_post",
          entityType: "receipt",
          entityId: id,
          summary: `Received ${items.length} product${items.length === 1 ? "" : "s"} from ${receipt.supplierName} (${receipt.number}, ${formatMoney(receipt.totalCost)})`,
        },
        tx,
      );
    });
  } catch (error) {
    if (error instanceof StockError) return { status: "error", message: error.message };
    throw error;
  }

  refresh(id);
  return { status: "success", message: "Stock added to the warehouse." };
}

export async function cancelReceipt(id: string): Promise<FormState> {
  const auth = await authorizeAction("inventory.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const db = await getDb();
  const [receipt] = await db.select().from(schema.stockReceipts).where(eq(schema.stockReceipts.id, id));
  if (!receipt) return { status: "error", message: "This receipt no longer exists." };
  if (receipt.status !== "draft") return { status: "error", message: "Only drafts can be cancelled. Use an adjustment to correct posted stock." };

  await db.transaction(async (tx) => {
    await tx.update(schema.stockReceipts).set({ status: "cancelled" }).where(eq(schema.stockReceipts.id, id));
    await audit(
      {
        actor: actorOf(auth.user),
        action: "inventory.receipt_cancel",
        entityType: "receipt",
        entityId: id,
        summary: `Cancelled draft ${receipt.number} from ${receipt.supplierName}`,
      },
      tx,
    );
  });
  refresh(id);
  return { status: "success", message: `${receipt.number} cancelled.` };
}
