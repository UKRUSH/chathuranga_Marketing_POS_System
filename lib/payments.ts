import "server-only";
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { getDb, schema, type Database, type Transaction } from "@/lib/db";
import { col } from "@/lib/db/sql";
import type { PaymentMethod, PaymentSource } from "@/lib/db/schema";
import { formatMoney } from "@/lib/format";
import { nextDocumentNumber } from "@/lib/inventory";
import { notify } from "@/lib/notifications";
import { NEEDS_VERIFICATION, PAYMENT_METHODS } from "@/lib/payment-labels";

/**
 * Receivables. What a customer owes is worked out from the documents, never stored:
 *
 *   balance = POS invoices (completed) + value handed over on deliveries
 *           − goods returned − confirmed payments + money refunded
 *
 * Per document (a POS invoice or a delivered order):
 *   amount   = invoice total / sum of delivered value
 *   returned = goods the customer brought back
 *   paid     = confirmed payments allocated to it − money refunded against it
 *   pending  = bank transfers / cheques allocated to it, not yet verified
 *   due      = amount − returned − paid − pending   (what can still be allocated)
 */

export class PaymentError extends Error {}

const round2 = (n: number) => Math.round(n * 100) / 100;
const { sales: s, orders: o, deliveries: d, payments: p, paymentAllocations: pa, refunds: r, customers: c } = schema;

type Conn = Database | Transaction;

const allocated = (doc: "sale" | "order", id: SQL, status: "confirmed" | "pending") =>
  sql<number>`coalesce((select sum(${col(pa.amount)}) from ${pa} join ${p} on ${col(p.id)} = ${col(pa.paymentId)} where ${col(doc === "sale" ? pa.saleId : pa.orderId)} = ${id} and ${col(p.status)} = ${status}), 0)`.mapWith(Number);
const refunded = (doc: "sale" | "order", id: SQL, column: typeof r.returnedValue | typeof r.refundAmount) =>
  sql<number>`coalesce((select sum(${col(column)}) from ${r} where ${col(doc === "sale" ? r.saleId : r.orderId)} = ${id}), 0)`.mapWith(Number);

/** Column set giving amount / returned / paid / pending for POS invoices (use with `from(sales)`). */
export function saleMoneyColumns() {
  const id = sql`${col(s.id)}`;
  return {
    amount: sql<number>`${col(s.total)}`.mapWith(Number),
    returned: refunded("sale", id, r.returnedValue),
    confirmed: allocated("sale", id, "confirmed"),
    refunds: refunded("sale", id, r.refundAmount),
    pending: allocated("sale", id, "pending"),
  };
}

/** Same for orders: the amount is what was actually handed over on deliveries. */
export function orderMoneyColumns() {
  const id = sql`${col(o.id)}`;
  return {
    amount: sql<number>`coalesce((select sum(${col(d.deliveredValue)}) from ${d} where ${col(d.orderId)} = ${col(o.id)} and ${col(d.status)} in ('delivered','partially_delivered')), 0)`.mapWith(Number),
    returned: refunded("order", id, r.returnedValue),
    confirmed: allocated("order", id, "confirmed"),
    refunds: refunded("order", id, r.refundAmount),
    pending: allocated("order", id, "pending"),
  };
}

export function docMoney(row: { amount: number; returned: number; confirmed: number; refunds: number; pending: number }) {
  const paid = round2(row.confirmed - row.refunds);
  const due = round2(row.amount - row.returned - paid - row.pending);
  return { amount: row.amount, returned: row.returned, paid, pending: row.pending, due };
}

/** SQL: everything billed to the customer — POS invoices + delivered orders − goods returned. */
export function customerBilledSql(customerId: SQL | string) {
  return sql<number>`(
      coalesce((select sum(${col(s.total)}) from ${s} where ${col(s.customerId)} = ${customerId} and ${col(s.status)} = 'completed'), 0)
      + coalesce((select sum(${col(d.deliveredValue)}) from ${d} join ${o} on ${col(o.id)} = ${col(d.orderId)} where ${col(o.customerId)} = ${customerId} and ${col(d.status)} in ('delivered','partially_delivered')), 0)
      - coalesce((select sum(${col(r.returnedValue)}) from ${r} where ${col(r.customerId)} = ${customerId}), 0)
    )`.mapWith((v) => round2(Number(v)));
}

/** SQL: what the customer has paid (confirmed payments − refunds paid back). Billed − paid = balance. */
export function customerPaidSql(customerId: SQL | string) {
  return sql<number>`(
      coalesce((select sum(${col(p.amount)}) from ${p} where ${col(p.customerId)} = ${customerId} and ${col(p.status)} = 'confirmed'), 0)
      - coalesce((select sum(${col(r.refundAmount)}) from ${r} where ${col(r.customerId)} = ${customerId}), 0)
    )`.mapWith((v) => round2(Number(v)));
}

/**
 * SQL for a customer's balance (positive = they owe), for use inside larger queries, e.g. as a
 * per-row column: `customerBalanceSql(sql\`${customers.id}\`)`. Same formula as customerBalance().
 */
export function customerBalanceSql(customerId: SQL | string) {
  return sql<number>`(
      coalesce((select sum(${col(s.total)}) from ${s} where ${col(s.customerId)} = ${customerId} and ${col(s.status)} = 'completed'), 0)
      + coalesce((select sum(${col(d.deliveredValue)}) from ${d} join ${o} on ${col(o.id)} = ${col(d.orderId)} where ${col(o.customerId)} = ${customerId} and ${col(d.status)} in ('delivered','partially_delivered')), 0)
      - coalesce((select sum(${col(r.returnedValue)}) from ${r} where ${col(r.customerId)} = ${customerId}), 0)
      - coalesce((select sum(${col(p.amount)}) from ${p} where ${col(p.customerId)} = ${customerId} and ${col(p.status)} = 'confirmed'), 0)
      + coalesce((select sum(${col(r.refundAmount)}) from ${r} where ${col(r.customerId)} = ${customerId}), 0)
    )`.mapWith((v) => round2(Number(v)));
}

/** The customer's balance (positive = they owe; negative = they are in credit). */
export async function customerBalance(customerId: string, conn?: Conn) {
  const db = conn ?? (await getDb());
  const [row] = await db.execute<{ owed: string; pending: string }>(sql`
    select
      ${customerBalanceSql(customerId)} as owed,
      coalesce((select sum(${p.amount}) from ${p} where ${p.customerId} = ${customerId} and ${p.status} = 'pending'), 0) as pending
  `).then((res) => res.rows);
  return { balance: round2(Number(row.owed)), pending: round2(Number(row.pending)) };
}

/**
 * Locks the customer (so two sales can't both squeeze under the limit) and checks that putting
 * `onAccount` more on their account keeps them within their credit limit.
 * Pending (unverified) payments don't count as paid.
 */
/**
 * `alreadyCounted`: value already in the customer's balance when this runs (a delivery that was
 * just marked delivered in the same transaction), so it isn't counted twice.
 */
export async function assertCreditLimit(tx: Transaction, customerId: string, onAccount: number, alreadyCounted = 0) {
  if (onAccount <= 0.005) return;
  const [customer] = await tx
    .select({ name: c.name, businessName: c.businessName, creditLimit: c.creditLimit })
    .from(c)
    .where(eq(c.id, customerId))
    .for("update");
  const { balance: counted } = await customerBalance(customerId, tx);
  const balance = round2(counted - alreadyCounted);
  const after = round2(balance + onAccount);
  if (after > customer.creditLimit + 0.005) {
    const name = customer.businessName ?? customer.name;
    throw new PaymentError(
      customer.creditLimit <= 0
        ? `${name} is cash only (no credit limit) — they must pay the full amount now.`
        : `${name}'s credit limit is ${formatMoney(customer.creditLimit)} and they already owe ${formatMoney(Math.max(0, balance))}. Collect at least ${formatMoney(round2(after - customer.creditLimit))} now.`,
    );
  }
}

/** The most a customer can still take on account (never negative). */
export async function availableCredit(customerId: string, conn?: Conn) {
  const db = conn ?? (await getDb());
  const [customer] = await db.select({ creditLimit: c.creditLimit }).from(c).where(eq(c.id, customerId));
  const { balance } = await customerBalance(customerId, db);
  return { creditLimit: customer?.creditLimit ?? 0, balance, available: Math.max(0, round2((customer?.creditLimit ?? 0) - balance)) };
}

/** Locks a document and returns what can still be allocated to it. */
export async function lockedDue(tx: Transaction, doc: { saleId?: string | null; orderId?: string | null }) {
  if (doc.saleId) {
    const [row] = await tx
      .select({ number: s.number, customerId: s.customerId, status: s.status, ...saleMoneyColumns() })
      .from(s)
      .where(eq(s.id, doc.saleId))
      .for("update", { of: s });
    if (!row) throw new PaymentError("That invoice no longer exists.");
    if (row.status !== "completed") throw new PaymentError(`${row.number} was voided.`);
    return { number: row.number, customerId: row.customerId, ...docMoney(row) };
  }
  const [row] = await tx
    .select({ number: o.number, customerId: o.customerId, ...orderMoneyColumns() })
    .from(o)
    .where(eq(o.id, doc.orderId!))
    .for("update", { of: o });
  if (!row) throw new PaymentError("That order no longer exists.");
  return { number: row.number, customerId: row.customerId, ...docMoney(row) };
}

/** `advance`: a monthly plan paid ahead of delivery — fits the order's total, not only what was delivered so far. */
export type AllocationInput = { saleId?: string | null; orderId?: string | null; amount: number; advance?: boolean };

/**
 * Allocates (part of) a payment to documents. Each amount must fit what is still due on the
 * document, and documents must belong to the payment's customer.
 */
export async function allocate(tx: Transaction, payment: { id: string; customerId: string | null; amount: number; alreadyAllocated: number }, allocations: AllocationInput[]) {
  const total = round2(allocations.reduce((sum, a) => sum + a.amount, 0));
  if (total > round2(payment.amount - payment.alreadyAllocated) + 0.005) throw new PaymentError("You allocated more than the payment.");
  // Fixed order (by id) so two payments allocating to the same documents can't deadlock.
  const ordered = [...allocations].sort((a, b) => String(a.saleId ?? a.orderId).localeCompare(String(b.saleId ?? b.orderId)));
  for (const a of ordered) {
    if (a.amount <= 0) continue;
    const doc = await lockedDue(tx, a);
    if (doc.customerId !== payment.customerId) throw new PaymentError(`${doc.number} belongs to another customer.`);
    if (a.advance && a.orderId) {
      const [order] = await tx.select({ total: o.total, status: o.status }).from(o).where(eq(o.id, a.orderId));
      if (!order || order.status === "cancelled") throw new PaymentError(`${doc.number} was cancelled.`);
      doc.due = round2(Math.max(doc.amount, order.total) - doc.returned - doc.paid - doc.pending);
    }
    if (a.amount > doc.due + 0.005) throw new PaymentError(`${doc.number}: only ${formatMoney(Math.max(0, doc.due))} is still due.`);
    await tx.insert(pa).values({ paymentId: payment.id, saleId: a.saleId ?? null, orderId: a.orderId ?? null, amount: round2(a.amount) });
  }
}

export type NewPayment = {
  customerId: string | null;
  method: PaymentMethod;
  amount: number;
  source: PaymentSource;
  collector: { id: string; fullName: string };
  teamId?: string | null;
  vehicleId?: string | null;
  bankName?: string | null;
  referenceNo?: string | null;
  chequeNo?: string | null;
  chequeDate?: string | null;
  slipFileId?: string | null;
  notes?: string | null;
  /** Defaults to now; pass the document's own timestamp so statements list it after the charge. */
  receivedAt?: Date;
  /** Monthly plans: the plan month (YYYY-MM-01) the money is for. */
  planMonth?: string | null;
  allocations: AllocationInput[];
};

/**
 * The one way payments are created. Cash and card are confirmed at once; bank transfers and
 * cheques wait for the office. Cash taken outside the office must be handed over later.
 */
export async function createPayment(tx: Transaction, input: NewPayment) {
  if (!(input.amount > 0)) throw new PaymentError("Enter the amount received.");
  const number = await nextDocumentNumber(tx, "payment");
  const status = NEEDS_VERIFICATION.includes(input.method) ? "pending" : "confirmed";
  const [payment] = await tx
    .insert(p)
    .values({
      number,
      customerId: input.customerId,
      method: input.method,
      status,
      amount: round2(input.amount),
      source: input.source,
      collectedById: input.collector.id,
      collectedByName: input.collector.fullName,
      teamId: input.teamId ?? null,
      vehicleId: input.vehicleId ?? null,
      needsHandover: input.method === "cash" && input.source !== "office",
      bankName: input.bankName ?? null,
      referenceNo: input.referenceNo ?? null,
      chequeNo: input.chequeNo ?? null,
      chequeDate: input.chequeDate ?? null,
      slipFileId: input.slipFileId ?? null,
      notes: input.notes ?? null,
      planMonth: input.planMonth ?? null,
      ...(input.receivedAt ? { receivedAt: input.receivedAt } : {}),
    })
    .returning({ id: p.id, number: p.number, status: p.status });
  await allocate(tx, { id: payment.id, customerId: input.customerId, amount: input.amount, alreadyAllocated: 0 }, input.allocations);

  // The office hears about money to verify, and about money collected outside the office.
  if (status === "pending" || input.source === "delivery" || input.source === "field") {
    const [c] = input.customerId
      ? await tx.select({ name: schema.customers.name, business: schema.customers.businessName }).from(schema.customers).where(eq(schema.customers.id, input.customerId))
      : [];
    const who = c ? (c.business ?? c.name) : "Walk-in customer";
    const method = PAYMENT_METHODS[input.method].label;
    await notify(tx, {
      type: status === "pending" ? "payment.pending" : "payment.received",
      title: status === "pending" ? `${method} of ${formatMoney(input.amount)} to verify` : `${formatMoney(input.amount)} ${method.toLowerCase()} received`,
      body: `${who} · ${number} · collected by ${input.collector.fullName}${input.chequeNo ? ` · cheque ${input.chequeNo}` : ""}${input.referenceNo && status === "pending" ? ` · ref ${input.referenceNo}` : ""}`,
      href: `/payments/${payment.id}`,
      to: { permission: "payments.manage" },
      actor: input.collector,
    });
  }
  return payment;
}

/** How much of a payment isn't allocated to any document yet (and wasn't refunded as an advance). */
export async function unallocatedAmount(paymentId: string, conn?: Conn) {
  const db = conn ?? (await getDb());
  const [row] = await db
    .select({
      amount: p.amount,
      allocated: sql<number>`coalesce((select sum(${col(pa.amount)}) from ${pa} where ${col(pa.paymentId)} = ${col(p.id)}), 0)`.mapWith(Number),
      advanceRefunds: sql<number>`coalesce((select sum(${col(r.refundAmount)}) from ${r} where ${col(r.paymentId)} = ${col(p.id)} and ${col(r.saleId)} is null and ${col(r.orderId)} is null), 0)`.mapWith(Number),
    })
    .from(p)
    .where(eq(p.id, paymentId));
  return row ? round2(row.amount - row.allocated - row.advanceRefunds) : 0;
}

/** First-in, first-out suggestion: oldest documents first. */
export function autoAllocate(amount: number, docs: { key: string; due: number }[]) {
  let left = round2(amount);
  const result: Record<string, number> = {};
  for (const doc of docs) {
    if (left <= 0) break;
    const take = round2(Math.min(left, Math.max(0, doc.due)));
    if (take > 0) {
      result[doc.key] = take;
      left = round2(left - take);
    }
  }
  return result;
}

/** Payments attached to a POS sale (used when voiding it). */
export async function salePayments(tx: Transaction, saleId: string) {
  return tx
    .select({ payment: p, allocation: pa.amount })
    .from(pa)
    .innerJoin(p, eq(p.id, pa.paymentId))
    .where(and(eq(pa.saleId, saleId), inArray(p.status, ["pending", "confirmed"])));
}
