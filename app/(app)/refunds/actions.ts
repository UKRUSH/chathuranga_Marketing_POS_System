"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { authorizeAction } from "@/lib/auth/dal";
import { returnableLines } from "@/lib/data/payments";
import { getDb, schema } from "@/lib/db";
import { formatMoney } from "@/lib/format";
import { nextDocumentNumber, postMovement, StockError } from "@/lib/inventory";
import { docMoney, orderMoneyColumns, PaymentError, saleMoneyColumns, unallocatedAmount } from "@/lib/payments";
import { formatQty, parseMoney, parseQuantity } from "@/lib/products";
import type { FormState } from "@/lib/validation";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const round2 = (n: number) => Math.round(n * 100) / 100;

export type RefundInput = {
  kind: "sale" | "order" | "payment";
  id: string;
  lines: { productId: string; quantity: string; damaged: boolean }[];
  refundAmount: string;
  refundMethod: "cash" | "bank_transfer";
  reason: string;
};

function refresh() {
  for (const path of ["/refunds", "/payments", "/customers", "/sales", "/orders", "/inventory"]) revalidatePath(path, "layout");
  invalidate("money", "stock", "orders", "customers", "notifications");
  revalidatePath("/dashboard");
}

/**
 * Customer returns and refunds (Admin).
 * - From an invoice or delivered order: returned goods go back into the warehouse (sellable or
 *   damaged) and lower what the document is worth; money can be paid back up to what the
 *   customer has then overpaid on it.
 * - From a payment: an unused advance can be paid back.
 */
export async function createRefund(input: RefundInput): Promise<FormState> {
  const auth = await authorizeAction("refunds.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  const reason = String(input.reason ?? "").trim();
  if (reason.length < 3) return { status: "error", message: "Give the reason for the return / refund." };
  if (!UUID_RE.test(String(input.id))) return { status: "error", message: "Not found." };
  const refundText = String(input.refundAmount ?? "").trim();
  const refundAmount = refundText === "" ? 0 : parseMoney(refundText);
  if (Number.isNaN(refundAmount) || refundAmount < 0) return { status: "error", message: "Enter a valid refund amount (0 for none)." };
  const method = input.refundMethod === "bank_transfer" ? "bank_transfer" : "cash";

  const db = await getDb();
  let id = "";
  try {
    id = await db.transaction(async (tx) => {
      // ---------- advance refund ----------
      if (input.kind === "payment") {
        const [payment] = await tx.select().from(schema.payments).where(eq(schema.payments.id, input.id)).for("update");
        if (!payment || payment.status !== "confirmed") throw new PaymentError("Only confirmed payments can be refunded.");
        const free = await unallocatedAmount(payment.id, tx);
        if (refundAmount <= 0) throw new PaymentError("Enter the amount to refund.");
        if (refundAmount > free + 0.005) throw new PaymentError(`Only ${formatMoney(free)} of ${payment.number} is unused.`);
        const number = await nextDocumentNumber(tx, "refund");
        const [created] = await tx
          .insert(schema.refunds)
          .values({ number, customerId: payment.customerId, paymentId: payment.id, refundAmount: round2(refundAmount), refundMethod: method, reason: reason.slice(0, 500), createdById: user.id, createdByName: user.fullName })
          .returning({ id: schema.refunds.id });
        await audit(
          { actor: { id: user.id, fullName: user.fullName, role: user.role }, action: "refund.create", entityType: "refund", entityId: created.id, summary: `Refunded ${formatMoney(refundAmount)} of ${payment.number}'s advance (${number}): ${reason.slice(0, 200)}` },
          tx,
        );
        return created.id;
      }

      // ---------- goods returned from an invoice / delivered order ----------
      if (input.kind === "sale") await tx.select({ id: schema.sales.id }).from(schema.sales).where(eq(schema.sales.id, input.id)).for("update");
      else await tx.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.id, input.id)).for("update");
      const source = await returnableLines(input.kind, input.id, tx);
      if (!source) throw new PaymentError("Only completed invoices and delivered orders can take returns.");
      const byProduct = new Map(source.lines.map((l) => [l.productId, l]));
      const errors: string[] = [];
      const items: { productId: string; productName: string; unit: string; quantity: number; value: number; damaged: boolean }[] = [];
      for (const l of Array.isArray(input.lines) ? input.lines : []) {
        const line = byProduct.get(String(l.productId));
        if (!line) continue;
        const text = String(l.quantity ?? "").trim();
        if (!text || text === "0") continue;
        const quantity = parseQuantity(text, line.unit);
        if (Number.isNaN(quantity) || quantity <= 0) errors.push(`${line.name}: enter a valid quantity.`);
        else if (quantity > line.returnable) errors.push(`${line.name}: only ${formatQty(line.returnable, line.unit)} can still be returned.`);
        else items.push({ productId: line.productId, productName: line.name, unit: line.unit, quantity, value: round2(quantity * line.unitValue), damaged: !!l.damaged });
      }
      if (errors.length) throw new PaymentError(errors.join(" "));
      if (!items.length && refundAmount <= 0) throw new PaymentError("Enter the quantities returned.");
      const returnedValue = round2(items.reduce((s, i) => s + i.value, 0));

      const [money] =
        input.kind === "sale"
          ? await tx.select(saleMoneyColumns()).from(schema.sales).where(eq(schema.sales.id, input.id))
          : await tx.select(orderMoneyColumns()).from(schema.orders).where(eq(schema.orders.id, input.id));
      const doc = docMoney(money);
      // What the customer has overpaid on this document once these goods are taken back.
      const overpaid = Math.max(0, round2(doc.paid - (doc.amount - doc.returned - returnedValue)));
      if (refundAmount > overpaid + 0.005) {
        throw new PaymentError(
          overpaid > 0 ? `At most ${formatMoney(overpaid)} can be paid back — that is what the customer paid beyond the remaining value.` : "Nothing can be paid back: the customer hasn't paid more than what they keep.",
        );
      }

      const number = await nextDocumentNumber(tx, "refund");
      const [created] = await tx
        .insert(schema.refunds)
        .values({
          number,
          customerId: source.customerId,
          saleId: input.kind === "sale" ? input.id : null,
          orderId: input.kind === "order" ? input.id : null,
          returnedValue,
          refundAmount: round2(refundAmount),
          refundMethod: refundAmount > 0 ? method : null,
          reason: reason.slice(0, 500),
          createdById: user.id,
          createdByName: user.fullName,
        })
        .returning({ id: schema.refunds.id });
      if (items.length) await tx.insert(schema.refundItems).values(items.map((i) => ({ ...i, refundId: created.id })));
      for (const i of [...items].sort((a, b) => a.productId.localeCompare(b.productId))) {
        await postMovement(tx, {
          productId: i.productId,
          type: "customer_return",
          quantity: i.damaged ? 0 : i.quantity,
          damagedQuantity: i.damaged ? i.quantity : 0,
          reference: { type: "refund", id: created.id, number },
          note: `${source.number} — ${source.customerName}${i.damaged ? " (damaged)" : ""}`,
          actor: user,
        });
      }
      await audit(
        {
          actor: { id: user.id, fullName: user.fullName, role: user.role },
          action: "refund.create",
          entityType: "refund",
          entityId: created.id,
          summary: `${number} on ${source.number}: ${items.length ? `${items.length} product${items.length === 1 ? "" : "s"} returned worth ${formatMoney(returnedValue)}` : "no goods"}${refundAmount > 0 ? `, ${formatMoney(refundAmount)} paid back (${method.replace("_", " ")})` : ""} — ${reason.slice(0, 200)}`,
          metadata: { items, returnedValue, refundAmount, method },
        },
        tx,
      );
      return created.id;
    });
  } catch (error) {
    if (error instanceof PaymentError || error instanceof StockError) return { status: "error", message: error.message };
    throw error;
  }
  refresh();
  redirect(`/refunds?created=${id}`);
}
