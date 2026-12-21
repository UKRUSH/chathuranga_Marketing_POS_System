"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { invalidate } from "@/lib/cache";
import { getDb, schema } from "@/lib/db";
import type { InstallmentFrequency } from "@/lib/db/schema";
import { formatDate, formatMoney, todayIso } from "@/lib/format";
import { nextDocumentNumber } from "@/lib/inventory";
import { INSTALLMENT_FREQUENCIES, MAX_INSTALLMENTS, MIN_INSTALLMENTS } from "@/lib/installment-labels";
import { lockedDue, PaymentError } from "@/lib/payments";
import { parseMoney } from "@/lib/products";
import type { FormState } from "@/lib/validation";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const round2 = (n: number) => Math.round(n * 100) / 100;
const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });
const { installmentPlans: ip, installmentPlanItems: ipi } = schema;

function refresh(doc: { saleId: string | null; orderId: string | null }, customerId: string) {
  invalidate("money", "customers");
  revalidatePath("/payments", "layout");
  revalidatePath(`/customers/${customerId}`);
  if (doc.saleId) revalidatePath(`/sales/${doc.saleId}`);
  if (doc.orderId) revalidatePath(`/orders/${doc.orderId}`);
  revalidatePath("/dashboard");
}

export type NewPlanInput = {
  kind: "sale" | "order";
  id: string;
  frequency: string;
  notes: string;
  items: { dueDate: string; amount: string }[];
};

/**
 * Office splits what is still due on an invoice / delivered order into dated installments.
 * The installments must add up to exactly what is due, dates must run forward from today, and a
 * document can have only one running plan. The debt itself already passed the credit-limit check
 * when the goods went out, so the plan doesn't change the customer's balance.
 */
export async function createInstallmentPlan(input: NewPlanInput): Promise<FormState & { planId?: string }> {
  const auth = await authorizeAction("payments.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;

  if ((input.kind !== "sale" && input.kind !== "order") || !UUID_RE.test(String(input.id))) return { status: "error", message: "That document could not be found." };
  const frequency = input.frequency as InstallmentFrequency;
  if (!(frequency in INSTALLMENT_FREQUENCIES)) return { status: "error", message: "Choose how often they pay." };
  const raw = Array.isArray(input.items) ? input.items : [];
  if (raw.length < MIN_INSTALLMENTS || raw.length > MAX_INSTALLMENTS) return { status: "error", message: `A plan has ${MIN_INSTALLMENTS} to ${MAX_INSTALLMENTS} installments.` };
  const today = todayIso();
  const items: { dueDate: string; amount: number }[] = [];
  for (const [i, item] of raw.entries()) {
    const amount = parseMoney(String(item.amount ?? "").trim());
    const dueDate = String(item.dueDate ?? "");
    if (Number.isNaN(amount) || amount <= 0) return { status: "error", message: `Installment ${i + 1}: enter an amount above zero.` };
    if (!DATE_RE.test(dueDate) || Number.isNaN(Date.parse(dueDate))) return { status: "error", message: `Installment ${i + 1}: enter the due date.` };
    if (i === 0 && dueDate < today) return { status: "error", message: "The first installment can't be due in the past." };
    if (i > 0 && dueDate <= items[i - 1].dueDate) return { status: "error", message: `Installment ${i + 1} must be due after installment ${i}.` };
    items.push({ dueDate, amount: round2(amount) });
  }
  const total = round2(items.reduce((sum, i) => sum + i.amount, 0));
  const notes = String(input.notes ?? "").trim().slice(0, 500) || null;
  const doc = input.kind === "sale" ? { saleId: input.id, orderId: null } : { saleId: null, orderId: input.id };

  const db = await getDb();
  let created: { id: string; number: string; customerId: string } | null = null;
  try {
    created = await db.transaction(async (tx) => {
      // Locks the document, so two people can't set up a plan on it at the same time.
      const money = await lockedDue(tx, doc);
      if (!money.customerId) throw new PaymentError("A walk-in sale has no customer account — it can't be paid in installments.");
      if (money.due <= 0.005) throw new PaymentError(`Nothing is left to pay on ${money.number}.`);
      if (Math.abs(total - money.due) > 0.005)
        throw new PaymentError(`The installments add up to ${formatMoney(total)}, but ${formatMoney(money.due)} is due on ${money.number}${money.pending > 0 ? ` (${formatMoney(money.pending)} is awaiting verification and isn't part of the plan)` : ""}.`);
      const [running] = await tx
        .select({ number: ip.number })
        .from(ip)
        .where(and(eq(ip.status, "active"), doc.saleId ? eq(ip.saleId, doc.saleId) : eq(ip.orderId, doc.orderId!)));
      if (running) throw new PaymentError(`${money.number} already has installment plan ${running.number}. Cancel it first to make a new one.`);

      const number = await nextDocumentNumber(tx, "installment");
      const [plan] = await tx
        .insert(ip)
        .values({ number, customerId: money.customerId, ...doc, planAmount: total, frequency, notes, createdById: user.id, createdByName: user.fullName })
        .returning({ id: ip.id });
      await tx.insert(ipi).values(items.map((item, i) => ({ planId: plan.id, seq: i + 1, dueDate: item.dueDate, amount: item.amount })));
      await audit(
        {
          actor: actorOf(user),
          action: "installment.create",
          entityType: "installment_plan",
          entityId: plan.id,
          summary: `Set up ${number} on ${money.number}: ${formatMoney(total)} in ${items.length} installments (${INSTALLMENT_FREQUENCIES[frequency].label.toLowerCase()}), first due ${formatDate(items[0].dueDate)}`,
          metadata: { document: money.number, total, frequency, items },
        },
        tx,
      );
      return { id: plan.id, number, customerId: money.customerId };
    });
  } catch (error) {
    if (error instanceof PaymentError) return { status: "error", message: error.message };
    throw error;
  }
  refresh(doc, created!.customerId);
  return { status: "success", message: `${created!.number} set up — ${items.length} installments.`, planId: created!.id };
}

/** Office stops a plan (e.g. agreed new terms). Payments already made stay as they are. */
export async function cancelInstallmentPlan(id: string, reasonInput: string): Promise<FormState> {
  const auth = await authorizeAction("payments.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const reason = String(reasonInput ?? "").trim();
  if (reason.length < 3) return { status: "error", message: "Say why the plan is cancelled." };
  if (!UUID_RE.test(String(id))) return { status: "error", message: "This plan no longer exists." };
  const db = await getDb();
  const result = await db.transaction(async (tx) => {
    const [plan] = await tx.select().from(ip).where(eq(ip.id, id)).for("update");
    if (!plan) return { state: { status: "error", message: "This plan no longer exists." } as FormState };
    if (plan.status === "cancelled") return { state: { status: "error", message: "This plan is already cancelled." } as FormState };
    await tx
      .update(ip)
      .set({ status: "cancelled", cancelledById: auth.user.id, cancelledByName: auth.user.fullName, cancelledAt: new Date(), cancelReason: reason.slice(0, 500) })
      .where(eq(ip.id, id));
    await audit(
      { actor: actorOf(auth.user), action: "installment.cancel", entityType: "installment_plan", entityId: id, summary: `Cancelled installment plan ${plan.number}: ${reason.slice(0, 200)}` },
      tx,
    );
    return { state: { status: "success", message: `${plan.number} cancelled.` } as FormState, plan };
  });
  if (result.plan) refresh(result.plan, result.plan.customerId);
  return result.state;
}
