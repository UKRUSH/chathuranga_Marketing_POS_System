"use server";

import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getMyTeam } from "@/lib/data/delivery";
import { planMonths } from "@/lib/data/plan-months";
import { customerAccount, type OpenDocument } from "@/lib/data/payments";
import { getDb, schema } from "@/lib/db";
import type { PaymentMethod } from "@/lib/db/schema";
import { MAX_IMAGE_BYTES, saveFile, sniffImageType } from "@/lib/files";
import { formatMoney } from "@/lib/format";
import { notify } from "@/lib/notifications";
import { PAYMENT_METHODS } from "@/lib/payment-labels";
import { allocate, createPayment, PaymentError, unallocatedAmount, type AllocationInput } from "@/lib/payments";
import { parseMoney } from "@/lib/products";
import type { FormState } from "@/lib/validation";

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function refresh(paymentId?: string, customerId?: string | null) {
  revalidatePath("/samples");
  invalidate("money", "customers", "orders", "notifications");
  revalidatePath("/payments", "layout");
  revalidatePath("/cash-handovers", "layout");
  revalidatePath("/customers", "layout");
  revalidatePath("/sales", "layout");
  revalidatePath("/orders", "layout");
  revalidatePath("/dashboard");
  if (paymentId) revalidatePath(`/payments/${paymentId}`);
  if (customerId) revalidatePath(`/customers/${customerId}`);
}

function canTakePayments(user: CurrentUser) {
  return can(user.role, "payments.manage") || can(user.role, "payments.collect");
}

/** For the payment form: what the customer owes, document by document. */
export async function loadCustomerAccount(customerId: string): Promise<{ balance: number; pending: number; creditLimit: number; documents: OpenDocument[] } | null> {
  const auth = await authorizeAction();
  if (!auth.ok || !canTakePayments(auth.user) || !UUID_RE.test(customerId)) return null;
  const account = await customerAccount(customerId);
  if (!account) return null;
  return { balance: account.balance, pending: account.pending, creditLimit: account.creditLimit, documents: account.openDocuments };
}

/* ------------------------------------------------------------------ */
/* Record a payment                                                    */
/* ------------------------------------------------------------------ */

function readAllocations(formData: FormData): AllocationInput[] | null {
  try {
    const raw = JSON.parse(String(formData.get("allocations") ?? "[]")) as { kind?: string; id?: string; amount?: string }[];
    if (!Array.isArray(raw)) return null;
    const result: AllocationInput[] = [];
    for (const a of raw) {
      const amount = parseMoney(String(a.amount ?? "").trim() || "0");
      if (Number.isNaN(amount) || amount < 0) return null;
      if (amount === 0) continue;
      if (!UUID_RE.test(String(a.id))) return null;
      result.push(a.kind === "order" ? { orderId: String(a.id), amount } : { saleId: String(a.id), amount });
    }
    return result;
  } catch {
    return null;
  }
}

/**
 * Office records a payment at the office (or a collector records money taken at a shop):
 * method details are required per method, a bank slip photo can be attached, and the amount is
 * allocated to the customer's invoices / delivered orders. Anything not allocated stays on the
 * account as an advance.
 */
export async function recordPayment(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction();
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  if (!canTakePayments(user)) return { status: "error", message: "You don't have permission to do this." };

  const text = (k: string) => String(formData.get(k) ?? "").trim();
  const values = { customerId: text("customerId"), method: text("method"), amount: text("amount"), bankName: text("bankName"), referenceNo: text("referenceNo"), chequeNo: text("chequeNo"), chequeDate: text("chequeDate"), notes: text("notes") };
  const fieldErrors: Record<string, string[]> = {};
  if (!UUID_RE.test(values.customerId)) fieldErrors.customerId = ["Choose the customer"];
  const method = values.method as PaymentMethod;
  if (!(method in PAYMENT_METHODS)) fieldErrors.method = ["Choose how they paid"];
  const amount = parseMoney(values.amount);
  if (Number.isNaN(amount) || amount <= 0) fieldErrors.amount = ["Enter the amount received"];
  else if (amount > 99_999_999) fieldErrors.amount = ["Amount is too large"];
  if (method === "bank_transfer") {
    if (!values.bankName) fieldErrors.bankName = ["Which bank?"];
    if (!values.referenceNo) fieldErrors.referenceNo = ["Enter the transfer reference"];
  }
  if (method === "cheque") {
    if (!values.bankName) fieldErrors.bankName = ["Which bank?"];
    if (!/^\d{4,12}$/.test(values.chequeNo)) fieldErrors.chequeNo = ["Enter the cheque number (digits)"];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(values.chequeDate)) fieldErrors.chequeDate = ["Enter the date on the cheque"];
  }
  const allocations = readAllocations(formData);
  const targetOrder=formData.get("targetOrder");
  if (targetOrder && (allocations?.length!==1 || allocations[0].orderId!==targetOrder || allocations[0].amount!==amount))
    return {status:"error",message:"Apply the full payment to the selected order.",values};
  if (!allocations) return { status: "error", message: "The allocation could not be read. Reload and try again.", values };
  if (Object.keys(fieldErrors).length) return { status: "error", message: "Please fix the highlighted fields.", fieldErrors, values };

  // Optional bank slip / cheque photo (already resized in the browser).
  let slip: { contentType: string; data: Buffer } | null = null;
  const file = formData.get("slip");
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_IMAGE_BYTES) return { status: "error", message: "The slip photo is too large.", values };
    const data = Buffer.from(await file.arrayBuffer());
    const contentType = sniffImageType(data);
    if (!contentType) return { status: "error", message: "The slip must be a photo (JPEG, PNG or WebP).", values };
    slip = { contentType, data };
  }

  const db = await getDb();
  const [customer] = await db.select({ name: schema.customers.name, businessName: schema.customers.businessName }).from(schema.customers).where(eq(schema.customers.id, values.customerId));
  if (!customer) return { status: "error", fieldErrors: { customerId: ["Choose the customer"] }, values };

  const office = can(user.role, "payments.manage");
  const mine = office ? null : await getMyTeam(user);
  let teamVehicle: string | null = null;
  if (mine) {
    const [team] = await db.select({ vehicleId: schema.teams.vehicleId }).from(schema.teams).where(eq(schema.teams.id, mine.teamId));
    teamVehicle = team?.vehicleId ?? null;
  }

  let id = "";
  try {
    id = await db.transaction(async (tx) => {
      const slipFileId = slip ? await saveFile(tx, { ...slip, createdById: user.id }) : null;
      const payment = await createPayment(tx, {
        customerId: values.customerId,
        method,
        amount,
        source: office ? "office" : "field",
        collector: user,
        teamId: mine?.teamId ?? null,
        vehicleId: teamVehicle,
        bankName: values.bankName || null,
        referenceNo: values.referenceNo || null,
        chequeNo: values.chequeNo || null,
        chequeDate: values.chequeDate || null,
        slipFileId,
        notes: values.notes.slice(0, 500) || null,
        allocations,
      });
      const allocatedTotal = allocations.reduce((s, a) => s + a.amount, 0);
      await audit(
        {
          actor: actorOf(user),
          action: "payment.create",
          entityType: "payment",
          entityId: payment.id,
          summary: `Recorded ${payment.number}: ${formatMoney(amount)} by ${PAYMENT_METHODS[method].label.toLowerCase()} from ${customer.businessName ?? customer.name}${
            payment.status === "pending" ? " — awaiting verification" : ""
          }${allocatedTotal < amount ? ` (${formatMoney(amount - allocatedTotal)} kept as an advance)` : ""}`,
          metadata: { amount, method, allocations, slip: !!slipFileId },
        },
        tx,
      );
      return payment.id;
    });
  } catch (error) {
    if (error instanceof PaymentError) return { status: "error", message: error.message, values };
    throw error;
  }
  refresh(id, values.customerId);
  redirect(`/payments/${id}?created=1`);
}

/* ------------------------------------------------------------------ */
/* Verify / reject / allocate / void                                   */
/* ------------------------------------------------------------------ */

/** The office checks a bank transfer or cheque against the bank and confirms or rejects it. */
export async function verifyPayment(id: string, decision: "confirm" | "reject", noteInput: string): Promise<FormState> {
  const auth = await authorizeAction("payments.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const note = String(noteInput ?? "").trim().slice(0, 500) || null;
  if (decision === "reject" && !note) return { status: "error", message: "Say why it is rejected (e.g. not in the bank statement, cheque bounced)." };
  const db = await getDb();
  let customerId: string | null = null;
  const result = await db.transaction(async (tx): Promise<FormState> => {
    const [payment] = await tx.select().from(schema.payments).where(eq(schema.payments.id, id)).for("update");
    if (!payment) return { status: "error", message: "This payment no longer exists." };
    if (payment.status !== "pending") return { status: "error", message: "This payment was already decided." };
    customerId = payment.customerId;
    const status = decision === "confirm" ? "confirmed" : "rejected";
    await tx
      .update(schema.payments)
      .set({ status, verifiedById: auth.user.id, verifiedByName: auth.user.fullName, verifiedAt: new Date(), verificationNote: note })
      .where(eq(schema.payments.id, id));
    await audit(
      {
        actor: actorOf(auth.user),
        action: decision === "confirm" ? "payment.verify" : "payment.reject",
        entityType: "payment",
        entityId: id,
        summary: `${decision === "confirm" ? "Verified" : "Rejected"} ${payment.number} (${PAYMENT_METHODS[payment.method].label.toLowerCase()}, ${formatMoney(payment.amount)})${note ? `: ${note}` : ""}`,
      },
      tx,
    );
    await notify(tx, {
      type: decision === "confirm" ? "payment.verified" : "payment.rejected",
      title: `${payment.number} ${decision === "confirm" ? "verified" : "rejected"} — ${formatMoney(payment.amount)} ${PAYMENT_METHODS[payment.method].label.toLowerCase()}`,
      body: note ?? (decision === "confirm" ? "The money is in — the customer's balance is updated." : null),
      href: `/payments/${id}`,
      to: { userIds: [payment.collectedById] },
      actor: auth.user,
    });
    return { status: "success", message: decision === "confirm" ? `${payment.number} confirmed — the customer's balance is updated.` : `${payment.number} rejected — the documents are unpaid again.` };
  });
  if (result.status === "success") refresh(id, customerId);
  return result;
}

/** Puts an advance (the unallocated part of a payment) against invoices / delivered orders. */
export async function allocatePayment(id: string, raw: { kind: "sale" | "order"; id: string; amount: string }[]): Promise<FormState> {
  const auth = await authorizeAction("payments.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const allocations: AllocationInput[] = [];
  for (const a of Array.isArray(raw) ? raw : []) {
    const amount = parseMoney(String(a.amount ?? "").trim() || "0");
    if (Number.isNaN(amount) || amount < 0 || !UUID_RE.test(String(a.id))) return { status: "error", message: "Check the amounts." };
    if (amount > 0) allocations.push(a.kind === "order" ? { orderId: a.id, amount } : { saleId: a.id, amount });
  }
  if (!allocations.length) return { status: "error", message: "Enter an amount against at least one document." };
  const db = await getDb();
  let customerId: string | null = null;
  try {
    await db.transaction(async (tx) => {
      const [payment] = await tx.select().from(schema.payments).where(eq(schema.payments.id, id)).for("update");
      if (!payment || (payment.status !== "confirmed" && payment.status !== "pending")) throw new PaymentError("Only confirmed or pending payments can be allocated.");
      customerId = payment.customerId;
      const free = await unallocatedAmount(id, tx);
      await allocate(tx, { id, customerId: payment.customerId, amount: payment.amount, alreadyAllocated: payment.amount - free }, allocations);
      await audit(
        {
          actor: actorOf(auth.user),
          action: "payment.allocate",
          entityType: "payment",
          entityId: id,
          summary: `Allocated ${formatMoney(allocations.reduce((s, a) => s + a.amount, 0))} of ${payment.number}'s advance`,
          metadata: { allocations },
        },
        tx,
      );
    });
  } catch (error) {
    if (error instanceof PaymentError) return { status: "error", message: error.message };
    throw error;
  }
  refresh(id, customerId);
  return { status: "success", message: "Allocated." };
}

/**
 * Cancels a payment entered by mistake (Admin). Not possible once its cash has been received in
 * a confirmed hand-over, or when money was already refunded from it.
 */
export async function voidPayment(id: string, reasonInput: string): Promise<FormState> {
  const auth = await authorizeAction("refunds.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const reason = String(reasonInput ?? "").trim();
  if (reason.length < 3) return { status: "error", message: "Give a reason." };
  const db = await getDb();
  let customerId: string | null = null;
  const result = await db.transaction(async (tx): Promise<FormState> => {
    const [payment] = await tx.select().from(schema.payments).where(eq(schema.payments.id, id)).for("update");
    if (!payment) return { status: "error", message: "This payment no longer exists." };
    if (payment.status === "voided" || payment.status === "rejected") return { status: "error", message: "This payment is already cancelled." };
    customerId = payment.customerId;
    if (payment.handoverId) {
      const [handover] = await tx.select({ status: schema.cashHandovers.status, number: schema.cashHandovers.number }).from(schema.cashHandovers).where(eq(schema.cashHandovers.id, payment.handoverId));
      if (handover?.status !== "cancelled") return { status: "error", message: `Its cash is in hand-over ${handover?.number}. Refund the customer instead.` };
    }
    const [{ n }] = await tx.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(schema.refunds).where(eq(schema.refunds.paymentId, id));
    if (n > 0) return { status: "error", message: "Money was already refunded from this payment." };
    await tx.update(schema.payments).set({ status: "voided", verificationNote: `Voided: ${reason.slice(0, 400)}`, verifiedById: auth.user.id, verifiedByName: auth.user.fullName, verifiedAt: new Date() }).where(eq(schema.payments.id, id));
    await audit(
      { actor: actorOf(auth.user), action: "payment.void", entityType: "payment", entityId: id, summary: `Voided ${payment.number} (${formatMoney(payment.amount)}): ${reason.slice(0, 200)}` },
      tx,
    );
    return { status: "success", message: `${payment.number} voided.` };
  });
  if (result.status === "success") refresh(id, customerId);
  return result;
}

/* ------------------------------------------------------------------ */
/* Monthly plans: a payment for one month                              */
/* ------------------------------------------------------------------ */

export type MonthPaymentInput = { method: string; amount: string; chequeNo?: string; chequeDate?: string; bankName?: string; reference?: string };

/** The customer pays for one month of a monthly plan; the money goes to the plan's original order. */
export async function recordMonthPayment(rootId: string, month: string, input: MonthPaymentInput): Promise<FormState> {
  const auth = await authorizeAction();
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  if (!canTakePayments(user)) return { status: "error", message: "You don't have permission to do this." };
  if (!UUID_RE.test(rootId) || !/^\d{4}-\d{2}$/.test(month)) return { status: "error", message: "Choose a month of the plan." };
  const method = input.method as PaymentMethod;
  if (!["cash", "card", "cheque", "bank_transfer"].includes(method)) return { status: "error", message: "Choose how they paid." };
  const amount = parseMoney(String(input.amount ?? ""));
  if (Number.isNaN(amount) || amount <= 0) return { status: "error", message: "Enter the amount received." };
  const chequeNo = String(input.chequeNo ?? "").trim();
  const chequeDate = String(input.chequeDate ?? "").trim();
  const bankName = String(input.bankName ?? "").trim().slice(0, 80);
  const reference = String(input.reference ?? "").trim().slice(0, 60);
  if (method === "cheque" && (!/^\d{4,12}$/.test(chequeNo) || !/^\d{4}-\d{2}-\d{2}$/.test(chequeDate) || !bankName)) return { status: "error", message: "Enter the cheque number, date and bank." };
  if (method === "bank_transfer" && (!bankName || !reference)) return { status: "error", message: "Enter the bank and the transfer reference." };

  const plan = await planMonths(rootId);
  if (!plan) return { status: "error", message: "This order has no monthly plan." };
  const row = plan.rows.find((r) => r.month === month);
  if (!row || row.kind === "skipped") return { status: "error", message: "Choose a month of the plan that wasn't skipped." };
  if (amount > plan.remaining + 0.005) return { status: "error", message: `Only ${formatMoney(plan.remaining)} is left to pay on ${plan.number}.` };

  const db = await getDb();
  const office = can(user.role, "payments.manage");
  const mine = office ? null : await getMyTeam(user);
  let teamVehicle: string | null = null;
  if (mine) {
    const [team] = await db.select({ vehicleId: schema.teams.vehicleId }).from(schema.teams).where(eq(schema.teams.id, mine.teamId));
    teamVehicle = team?.vehicleId ?? null;
  }
  let number = "";
  try {
    number = await db.transaction(async (tx) => {
      const payment = await createPayment(tx, {
        customerId: plan.customerId,
        method,
        amount,
        source: office ? "office" : "field",
        collector: user,
        teamId: mine?.teamId ?? null,
        vehicleId: teamVehicle,
        bankName: bankName || null,
        referenceNo: reference || null,
        chequeNo: method === "cheque" ? chequeNo : null,
        chequeDate: method === "cheque" ? chequeDate : null,
        notes: `${plan.number} · month ${row.seq} of ${plan.months} (${month})`,
        planMonth: month + "-01",
        allocations: [{ orderId: rootId, amount, advance: true }],
      });
      await audit(
        { actor: actorOf(user), action: "payment.create", entityType: "payment", entityId: payment.id, summary: `Recorded ${payment.number}: ${formatMoney(amount)} for ${plan.number} month ${month}${payment.status === "pending" ? " — awaiting verification" : ""}`, metadata: { amount, method, orderId: rootId, planMonth: month } },
        tx,
      );
      return payment.number + (payment.status === "pending" ? " (awaiting verification)" : "");
    });
  } catch (error) {
    if (error instanceof PaymentError) return { status: "error", message: error.message };
    throw error;
  }
  refresh(undefined, plan.customerId);
  revalidatePath("/deliveries", "layout");
  return { status: "success", message: `${formatMoney(amount)} recorded for ${month} — ${number}.` };
}
