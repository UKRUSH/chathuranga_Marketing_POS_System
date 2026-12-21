import "server-only";
import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import type { CurrentUser, UserScope } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getDb, schema, type Database, type Transaction } from "@/lib/db";
import { col } from "@/lib/db/sql";
import type { PaymentMethod } from "@/lib/db/schema";
import { todayIso } from "@/lib/format";
import { planProgress } from "@/lib/installment-labels";
import { customerBalance, docMoney, orderMoneyColumns, saleMoneyColumns, unallocatedAmount } from "@/lib/payments";
import { activePlanSchedules } from "./installments";
import { myTeamIdSql } from "./delivery";
import { likePattern } from "./search";

export const PAYMENT_PAGE_SIZE = 25;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const round2 = (n: number) => Math.round(n * 100) / 100;
const {
  payments: p,
  paymentAllocations: pa,
  refunds: r,
  refundItems: ri,
  cashHandovers: h,
  customers: c,
  sales: s,
  saleItems: si,
  orders: o,
  orderItems: oi,
  deliveries: d,
  deliveryItems: di,
  files,
} = schema;
const colomboDay = (column: SQL | typeof p.receivedAt) => sql`(${column} at time zone 'Asia/Colombo')::date`;

/* ------------------------------------------------------------------ */
/* Scope                                                               */
/* ------------------------------------------------------------------ */

/**
 * Office and Admin see every payment. Collectors see what they collected; a team leader also
 * sees their team's collections.
 */
export function paymentScope(user: UserScope): SQL | undefined {
  if (can(user.role, "payments.view")) return undefined;
  if (can(user.role, "discounts.authorize")) return or(eq(p.collectedById, user.id), sql`${p.teamId} = ${myTeamIdSql(user)}`)!;
  return eq(p.collectedById, user.id);
}

/* ------------------------------------------------------------------ */
/* Documents a customer pays for                                       */
/* ------------------------------------------------------------------ */

export type OpenDocument = {
  kind: "sale" | "order";
  id: string;
  number: string;
  date: Date;
  amount: number;
  returned: number;
  paid: number;
  pending: number;
  due: number;
  /** Its running installment plan, if any. */
  plan?: { id: string; number: string; count: number; paidCount: number; dueNow: number; overdueAmount: number; next: { seq: number; dueDate: string; left: number } | null } | null;
};

/** A customer's invoices and delivered orders, oldest first, with what is still due. */
export async function customerDocuments(customerId: string, opts: { openOnly?: boolean; withPlans?: boolean } = {}): Promise<OpenDocument[]> {
  if (!UUID_RE.test(customerId)) return [];
  const db = await getDb();
  const [sales, orders, plans] = await Promise.all([
    db
      .select({ id: s.id, number: s.number, date: s.createdAt, ...saleMoneyColumns() })
      .from(s)
      .where(and(eq(s.customerId, customerId), eq(s.status, "completed"))),
    db
      .select({
        id: o.id,
        number: o.number,
        date: sql<Date>`(select max(${col(d.completedAt)}) from ${d} where ${col(d.orderId)} = ${col(o.id)} and ${col(d.status)} in ('delivered','partially_delivered'))`.mapWith((v) => new Date(v)),
        ...orderMoneyColumns(),
      })
      .from(o)
      .where(and(eq(o.customerId, customerId), sql`exists (select 1 from ${d} where ${col(d.orderId)} = ${col(o.id)} and ${col(d.status)} in ('delivered','partially_delivered'))`)),
    opts.withPlans ? activePlanSchedules(customerId) : [],
  ]);
  const docs: OpenDocument[] = [
    ...sales.map((x) => ({ kind: "sale" as const, id: x.id, number: x.number, date: x.date, ...docMoney(x) })),
    ...orders.map((x) => ({ kind: "order" as const, id: x.id, number: x.number, date: x.date, ...docMoney(x) })),
  ].sort((a, b) => a.date.getTime() - b.date.getTime());
  if (plans.length) {
    const today = todayIso();
    for (const doc of docs) {
      const plan = plans.find((p) => (doc.kind === "sale" ? p.saleId : p.orderId) === doc.id);
      if (!plan) continue;
      const pr = planProgress(plan, doc, today);
      if (pr.state === "completed") continue;
      doc.plan = {
        id: plan.id,
        number: plan.number,
        count: pr.count,
        paidCount: pr.paidCount,
        dueNow: pr.dueNow,
        overdueAmount: pr.overdueAmount,
        next: pr.next ? { seq: pr.next.seq, dueDate: pr.next.dueDate, left: pr.next.left } : null,
      };
    }
  }
  return opts.openOnly ? docs.filter((x) => x.due > 0.005) : docs;
}

/** Money summary + payments + refunds of one invoice or order (for its page). */
export async function documentPayments(kind: "sale" | "order", id: string) {
  if (!UUID_RE.test(id)) return null;
  const db = await getDb();
  const [money] =
    kind === "sale"
      ? await db.select(saleMoneyColumns()).from(s).where(eq(s.id, id))
      : await db.select(orderMoneyColumns()).from(o).where(eq(o.id, id));
  if (!money) return null;
  const [allocations, refundRows] = await Promise.all([
    db
      .select({ id: pa.id, amount: pa.amount, paymentId: p.id, number: p.number, method: p.method, status: p.status, receivedAt: p.receivedAt, collectedByName: p.collectedByName })
      .from(pa)
      .innerJoin(p, eq(p.id, pa.paymentId))
      .where(kind === "sale" ? eq(pa.saleId, id) : eq(pa.orderId, id))
      .orderBy(asc(p.receivedAt)),
    db
      .select()
      .from(r)
      .where(kind === "sale" ? eq(r.saleId, id) : eq(r.orderId, id))
      .orderBy(asc(r.createdAt)),
  ]);
  return { ...docMoney(money), allocations, refunds: refundRows };
}

/** Balance, credit limit and what is waiting for verification. */
export async function customerAccount(customerId: string) {
  const db = await getDb();
  const [customer] = await db.select({ creditLimit: c.creditLimit }).from(c).where(eq(c.id, customerId));
  if (!customer) return null;
  const [{ balance, pending }, docs, [lastPayment]] = await Promise.all([
    customerBalance(customerId),
    customerDocuments(customerId, { openOnly: true, withPlans: true }),
    db.select({ receivedAt: p.receivedAt, amount: p.amount }).from(p).where(and(eq(p.customerId, customerId), eq(p.status, "confirmed"))).orderBy(desc(p.receivedAt)).limit(1),
  ]);
  const oldest = docs[0]?.date ?? null;
  return {
    balance,
    pending,
    creditLimit: customer.creditLimit,
    available: Math.max(0, round2(customer.creditLimit - balance)),
    openDocuments: docs,
    oldestDueSince: oldest,
    lastPayment: lastPayment ?? null,
  };
}

/* ------------------------------------------------------------------ */
/* Payments                                                            */
/* ------------------------------------------------------------------ */

export type PaymentFilters = { status?: string; method?: string; q?: string; from?: string; to?: string; customerId?: string; page: number };

function paymentWhere(f: PaymentFilters, user: CurrentUser) {
  const where: SQL[] = [];
  const scope = paymentScope(user);
  if (scope) where.push(scope);
  if (f.status && (schema.paymentStatus.enumValues as readonly string[]).includes(f.status)) where.push(sql`${p.status} = ${f.status}`);
  if (f.method && (schema.paymentMethod.enumValues as readonly string[]).includes(f.method)) where.push(sql`${p.method} = ${f.method}`);
  if (f.from && DATE_RE.test(f.from)) where.push(gte(colomboDay(p.receivedAt), sql`${f.from}::date`));
  if (f.to && DATE_RE.test(f.to)) where.push(lte(colomboDay(p.receivedAt), sql`${f.to}::date`));
  if (f.customerId && UUID_RE.test(f.customerId)) where.push(eq(p.customerId, f.customerId));
  if (f.q) {
    const pattern = likePattern(f.q);
    where.push(or(ilike(p.number, pattern), ilike(c.name, pattern), ilike(c.businessName, pattern), ilike(p.referenceNo, pattern), ilike(p.chequeNo, pattern), ilike(p.collectedByName, pattern))!);
  }
  return where.length ? and(...where) : undefined;
}

export async function listPayments(f: PaymentFilters, user: CurrentUser) {
  const db = await getDb();
  const where = paymentWhere(f, user);
  const [rows, [totals], byMethod] = await Promise.all([
    db
      .select({
        id: p.id,
        number: p.number,
        method: p.method,
        status: p.status,
        amount: p.amount,
        receivedAt: p.receivedAt,
        source: p.source,
        collectedByName: p.collectedByName,
        referenceNo: p.referenceNo,
        chequeNo: p.chequeNo,
        customerId: c.id,
        customerName: c.name,
        businessName: c.businessName,
        documents: sql<string | null>`(select string_agg(coalesce(${s.number}, ${o.number}), ', ') from ${pa} left join ${s} on ${s.id} = ${pa.saleId} left join ${o} on ${o.id} = ${pa.orderId} where ${pa.paymentId} = ${p.id})`,
      })
      .from(p)
      .leftJoin(c, eq(c.id, p.customerId))
      .where(where)
      .orderBy(desc(p.receivedAt))
      .limit(PAYMENT_PAGE_SIZE)
      .offset((f.page - 1) * PAYMENT_PAGE_SIZE),
    db
      .select({ total: count(), value: sql<number>`coalesce(sum(${p.amount}) filter (where ${p.status} = 'confirmed'), 0)`.mapWith(Number) })
      .from(p)
      .leftJoin(c, eq(c.id, p.customerId))
      .where(where),
    db
      .select({ method: p.method, value: sql<number>`coalesce(sum(${p.amount}), 0)`.mapWith(Number) })
      .from(p)
      .leftJoin(c, eq(c.id, p.customerId))
      .where(and(where, eq(p.status, "confirmed")))
      .groupBy(p.method),
  ]);
  return { rows, total: totals.total, value: totals.value, byMethod: Object.fromEntries(byMethod.map((m) => [m.method, m.value])) as Partial<Record<PaymentMethod, number>> };
}

/**
 * Payments-page summary (respecting the user's scope). `today` is the Colombo day (YYYY-MM-DD).
 * "Collected" counts confirmed money by the day it was received.
 */
export async function paymentSummary(user: CurrentUser, today: string) {
  const db = await getDb();
  const confirmed = sql`${p.status} = 'confirmed'`;
  const day = colomboDay(p.receivedAt);
  const [row] = await db
    .select({
      pendingCount: sql<number>`count(*) filter (where ${p.status} = 'pending')`.mapWith(Number),
      pendingValue: sql<number>`coalesce(sum(${p.amount}) filter (where ${p.status} = 'pending'), 0)`.mapWith(Number),
      oldestPendingAt: sql<Date | null>`min(${p.receivedAt}) filter (where ${p.status} = 'pending')`.mapWith((x) => (x ? new Date(x) : null)),
      todayValue: sql<number>`coalesce(sum(${p.amount}) filter (where ${confirmed} and ${day} = ${today}::date), 0)`.mapWith(Number),
      todayCount: sql<number>`count(*) filter (where ${confirmed} and ${day} = ${today}::date)`.mapWith(Number),
      monthValue: sql<number>`coalesce(sum(${p.amount}) filter (where ${confirmed} and ${day} >= ${`${today.slice(0, 7)}-01`}::date), 0)`.mapWith(Number),
      rejected30: sql<number>`count(*) filter (where ${p.status} = 'rejected' and ${p.receivedAt} >= now() - interval '30 days')`.mapWith(Number),
    })
    .from(p)
    .where(paymentScope(user));
  return row;
}

/** The oldest payments waiting for the office to verify (bank transfers, cheques). */
export async function pendingPaymentsQueue(user: CurrentUser, limit = 4) {
  const db = await getDb();
  return db
    .select({
      id: p.id,
      number: p.number,
      method: p.method,
      amount: p.amount,
      receivedAt: p.receivedAt,
      referenceNo: p.referenceNo,
      chequeNo: p.chequeNo,
      collectedByName: p.collectedByName,
      customerName: sql<string | null>`coalesce(${c.businessName}, ${c.name})`,
    })
    .from(p)
    .leftJoin(c, eq(c.id, p.customerId))
    .where(and(eq(p.status, "pending"), paymentScope(user)))
    .orderBy(asc(p.receivedAt))
    .limit(limit);
}

export async function paymentStatusCounts(user: CurrentUser) {
  const db = await getDb();
  const rows = await db.select({ status: p.status, n: count() }).from(p).where(paymentScope(user)).groupBy(p.status);
  return Object.fromEntries(rows.map((x) => [x.status, x.n])) as Record<string, number>;
}

export async function getPayment(id: string, user: CurrentUser) {
  if (!UUID_RE.test(id)) return null;
  const db = await getDb();
  const [row] = await db
    .select({ payment: p, customer: c, handoverNumber: h.number, handoverStatus: h.status, slipType: files.contentType })
    .from(p)
    .leftJoin(c, eq(c.id, p.customerId))
    .leftJoin(h, eq(h.id, p.handoverId))
    .leftJoin(files, eq(files.id, p.slipFileId))
    .where(and(eq(p.id, id), paymentScope(user)));
  if (!row) return null;
  const [allocations, refundRows, unallocated] = await Promise.all([
    db
      .select({ id: pa.id, amount: pa.amount, saleId: pa.saleId, orderId: pa.orderId, saleNumber: s.number, orderNumber: o.number })
      .from(pa)
      .leftJoin(s, eq(s.id, pa.saleId))
      .leftJoin(o, eq(o.id, pa.orderId))
      .where(eq(pa.paymentId, id))
      .orderBy(asc(pa.createdAt)),
    db.select().from(r).where(eq(r.paymentId, id)).orderBy(asc(r.createdAt)),
    unallocatedAmount(id),
  ]);
  return { ...row, allocations, refunds: refundRows, unallocated };
}

/* ------------------------------------------------------------------ */
/* Cash hand-overs                                                     */
/* ------------------------------------------------------------------ */

/** Cash a collector still holds: confirmed cash payments not yet handed over. */
export async function cashInHand(collectorId: string) {
  const db = await getDb();
  const rows = await db
    .select({
      id: p.id,
      number: p.number,
      amount: p.amount,
      receivedAt: p.receivedAt,
      source: p.source,
      customerName: sql<string | null>`coalesce(${c.businessName}, ${c.name})`,
      documents: sql<string | null>`(select string_agg(coalesce(${s.number}, ${o.number}), ', ') from ${pa} left join ${s} on ${s.id} = ${pa.saleId} left join ${o} on ${o.id} = ${pa.orderId} where ${pa.paymentId} = ${p.id})`,
    })
    .from(p)
    .leftJoin(c, eq(c.id, p.customerId))
    .where(and(eq(p.collectedById, collectorId), eq(p.method, "cash"), eq(p.status, "confirmed"), eq(p.needsHandover, true), isNull(p.handoverId)))
    .orderBy(asc(p.receivedAt));
  return { rows, total: round2(rows.reduce((sum, x) => sum + x.amount, 0)) };
}

/** Everyone holding field cash right now (for the office). */
export async function collectorsWithCash() {
  const db = await getDb();
  return db
    .select({
      collectorId: p.collectedById,
      collectorName: p.collectedByName,
      payments: count(),
      total: sql<number>`sum(${p.amount})`.mapWith(Number),
      oldest: sql<Date>`min(${p.receivedAt})`.mapWith((v) => new Date(v)),
    })
    .from(p)
    .where(and(eq(p.method, "cash"), eq(p.status, "confirmed"), eq(p.needsHandover, true), isNull(p.handoverId)))
    .groupBy(p.collectedById, p.collectedByName)
    .orderBy(desc(sql`sum(${p.amount})`));
}

export async function listHandovers(f: { status?: string; page: number }, user: CurrentUser) {
  const db = await getDb();
  const where: SQL[] = [];
  if (!can(user.role, "payments.manage")) where.push(eq(h.collectorId, user.id));
  if (f.status === "pending" || f.status === "confirmed" || f.status === "cancelled") where.push(eq(h.status, f.status));
  const condition = where.length ? and(...where) : undefined;
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({ handover: h, payments: sql<number>`(select count(*) from ${p} where ${col(p.handoverId)} = ${col(h.id)})`.mapWith(Number) })
      .from(h)
      .where(condition)
      .orderBy(desc(h.createdAt))
      .limit(PAYMENT_PAGE_SIZE)
      .offset((f.page - 1) * PAYMENT_PAGE_SIZE),
    db.select({ total: count() }).from(h).where(condition),
  ]);
  return { rows, total };
}

/**
 * Hand-overs page summary. Office sees everyone; a collector sees their own hand-overs.
 * `today` is the Colombo day (YYYY-MM-DD).
 */
export async function handoverSummary(user: CurrentUser, today: string) {
  const db = await getDb();
  const scope = can(user.role, "payments.manage") ? undefined : eq(h.collectorId, user.id);
  const recent = sql`${h.confirmedAt} >= now() - interval '30 days'`;
  const [row] = await db
    .select({
      pendingCount: sql<number>`count(*) filter (where ${h.status} = 'pending')`.mapWith(Number),
      pendingValue: sql<number>`coalesce(sum(${h.declaredAmount}) filter (where ${h.status} = 'pending'), 0)`.mapWith(Number),
      oldestPendingAt: sql<Date | null>`min(${h.createdAt}) filter (where ${h.status} = 'pending')`.mapWith((x) => (x ? new Date(x) : null)),
      receivedToday: sql<number>`coalesce(sum(${h.countedAmount}) filter (where ${h.status} = 'confirmed' and ${colomboDay(sql`${h.confirmedAt}`)} = ${today}::date), 0)`.mapWith(Number),
      confirmed30: sql<number>`count(*) filter (where ${h.status} = 'confirmed' and ${recent})`.mapWith(Number),
      exact30: sql<number>`count(*) filter (where ${h.status} = 'confirmed' and ${recent} and coalesce(${h.difference}, 0) = 0)`.mapWith(Number),
      short30: sql<number>`coalesce(-sum(${h.difference}) filter (where ${h.status} = 'confirmed' and ${recent} and ${h.difference} < 0), 0)`.mapWith(Number),
      over30: sql<number>`coalesce(sum(${h.difference}) filter (where ${h.status} = 'confirmed' and ${recent} and ${h.difference} > 0), 0)`.mapWith(Number),
    })
    .from(h)
    .where(scope);
  return row;
}

/** Hand-over counts per status (same scope as the list). */
export async function handoverStatusCounts(user: CurrentUser) {
  const db = await getDb();
  const rows = await db
    .select({ status: h.status, n: count() })
    .from(h)
    .where(can(user.role, "payments.manage") ? undefined : eq(h.collectorId, user.id))
    .groupBy(h.status);
  return Object.fromEntries(rows.map((x) => [x.status, x.n])) as Record<string, number>;
}

export async function getHandover(id: string, user: CurrentUser) {
  if (!UUID_RE.test(id)) return null;
  const db = await getDb();
  const [handover] = await db
    .select()
    .from(h)
    .where(and(eq(h.id, id), can(user.role, "payments.manage") ? undefined : eq(h.collectorId, user.id)));
  if (!handover) return null;
  const rows = await db
    .select({ id: p.id, number: p.number, amount: p.amount, receivedAt: p.receivedAt, source: p.source, customerName: sql<string | null>`coalesce(${c.businessName}, ${c.name})` })
    .from(p)
    .leftJoin(c, eq(c.id, p.customerId))
    .where(eq(p.handoverId, id))
    .orderBy(asc(p.receivedAt));
  return { handover, payments: rows };
}

/* ------------------------------------------------------------------ */
/* Refunds                                                             */
/* ------------------------------------------------------------------ */

/** Returns & refunds summary for this month (Colombo days) and all time. */
export async function refundSummary(today: string) {
  const db = await getDb();
  const month = sql`${colomboDay(sql`${r.createdAt}`)} >= ${`${today.slice(0, 7)}-01`}::date`;
  const [row] = await db
    .select({
      monthCount: sql<number>`count(*) filter (where ${month})`.mapWith(Number),
      monthReturned: sql<number>`coalesce(sum(${r.returnedValue}) filter (where ${month}), 0)`.mapWith(Number),
      monthRefunded: sql<number>`coalesce(sum(${r.refundAmount}) filter (where ${month}), 0)`.mapWith(Number),
      total: count(),
      fromSales: sql<number>`count(*) filter (where ${r.saleId} is not null)`.mapWith(Number),
      fromOrders: sql<number>`count(*) filter (where ${r.orderId} is not null)`.mapWith(Number),
      advances: sql<number>`count(*) filter (where ${r.saleId} is null and ${r.orderId} is null)`.mapWith(Number),
    })
    .from(r);
  return row;
}

export async function listRefunds(page: number) {
  const db = await getDb();
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        refund: r,
        customerName: sql<string | null>`coalesce(${c.businessName}, ${c.name})`,
        saleNumber: s.number,
        orderNumber: o.number,
        paymentNumber: p.number,
        items: sql<number>`(select count(*) from ${ri} where ${ri.refundId} = ${r.id})`.mapWith(Number),
      })
      .from(r)
      .leftJoin(c, eq(c.id, r.customerId))
      .leftJoin(s, eq(s.id, r.saleId))
      .leftJoin(o, eq(o.id, r.orderId))
      .leftJoin(p, eq(p.id, r.paymentId))
      .orderBy(desc(r.createdAt))
      .limit(PAYMENT_PAGE_SIZE)
      .offset((page - 1) * PAYMENT_PAGE_SIZE),
    db.select({ total: count() }).from(r),
  ]);
  return { rows, total };
}

export type ReturnableLine = { productId: string; name: string; unit: string; sold: number; returned: number; returnable: number; unitValue: number };

/**
 * What a customer can bring back from an invoice or a delivered order: quantities handed over
 * minus earlier returns, valued at the net price actually charged (after the document's
 * discount share).
 */
export async function returnableLines(
  kind: "sale" | "order",
  id: string,
  conn?: Database | Transaction,
): Promise<{ number: string; customerId: string | null; customerName: string; lines: ReturnableLine[] } | null> {
  if (!UUID_RE.test(id)) return null;
  const db = conn ?? (await getDb());
  const returnedQty = (productId: SQL, doc: SQL) =>
    sql<number>`coalesce((select sum(${col(ri.quantity)}) from ${ri} join ${r} on ${col(r.id)} = ${col(ri.refundId)} where ${col(ri.productId)} = ${productId} and ${doc}), 0)`.mapWith(Number);
  if (kind === "sale") {
    const [sale] = await db.select().from(s).where(eq(s.id, id));
    if (!sale || sale.status !== "completed") return null;
    const factor = sale.subtotal - sale.lineDiscountTotal > 0 ? sale.total / (sale.subtotal - sale.lineDiscountTotal) : 1;
    const lines = await db
      .select({ productId: si.productId, name: si.productName, unit: si.unit, sold: si.quantity, lineTotal: si.lineTotal, returned: returnedQty(sql`${si.productId}`, sql`${r.saleId} = ${id}`) })
      .from(si)
      .where(eq(si.saleId, id))
      .orderBy(asc(si.productName));
    return {
      number: sale.number,
      customerId: sale.customerId,
      customerName: sale.customerName,
      lines: lines.map((l) => ({
        productId: l.productId,
        name: l.name,
        unit: l.unit,
        sold: l.sold,
        returned: l.returned,
        returnable: Math.max(0, Math.round((l.sold - l.returned) * 1000) / 1000),
        unitValue: l.sold > 0 ? Math.round((l.lineTotal / l.sold) * factor * 10000) / 10000 : 0,
      })),
    };
  }
  const [order] = await db.select({ order: o, customerName: sql<string>`coalesce(${c.businessName}, ${c.name})` }).from(o).innerJoin(c, eq(c.id, o.customerId)).where(eq(o.id, id));
  if (!order) return null;
  const x = order.order;
  const factor = x.subtotal - x.lineDiscountTotal > 0 ? x.total / (x.subtotal - x.lineDiscountTotal) : 1;
  const lines = await db
    .select({
      productId: di.productId,
      name: di.productName,
      unit: di.unit,
      delivered: sql<number>`sum(${di.deliveredQuantity})`.mapWith(Number),
      unitNet: sql<number>`max(${oi.lineTotal} / nullif(${oi.quantity}, 0))`.mapWith(Number),
      returned: returnedQty(sql`${di.productId}`, sql`${r.orderId} = ${id}`),
    })
    .from(di)
    .innerJoin(d, eq(d.id, di.deliveryId))
    .leftJoin(oi, and(eq(oi.orderId, id), eq(oi.productId, di.productId)))
    .where(and(eq(d.orderId, id), inArray(d.status, ["delivered", "partially_delivered"])))
    .groupBy(di.productId, di.productName, di.unit)
    .orderBy(asc(di.productName));
  return {
    number: x.number,
    customerId: x.customerId,
    customerName: order.customerName,
    lines: lines
      .filter((l) => l.delivered > 0)
      .map((l) => ({
        productId: l.productId,
        name: l.name,
        unit: l.unit,
        sold: l.delivered,
        returned: l.returned,
        returnable: Math.max(0, Math.round((l.delivered - l.returned) * 1000) / 1000),
        unitValue: Math.round((l.unitNet ?? 0) * factor * 10000) / 10000,
      })),
  };
}

/* ------------------------------------------------------------------ */
/* Customer statement                                                  */
/* ------------------------------------------------------------------ */

/** At the same moment, show what was charged before what was paid against it. */
const KIND_ORDER: Record<StatementLine["kind"], number> = { invoice: 0, delivery: 0, refund: 1, return: 2, payment: 3 };

export type StatementLine = { date: Date; kind: "invoice" | "delivery" | "payment" | "return" | "refund"; reference: string; description: string; debit: number; credit: number; href: string | null };

/** Everything that changed the customer's balance, oldest first, with the balance before `from`. */
export async function customerStatement(customerId: string, from: string, to: string) {
  const db = await getDb();
  const inRange = (column: SQL) => and(gte(colomboDay(column), sql`${from}::date`), lte(colomboDay(column), sql`${to}::date`));
  const before = (column: SQL) => lt(colomboDay(column), sql`${from}::date`);

  const salesQ = (range: SQL | undefined) =>
    db.select({ id: s.id, date: s.createdAt, number: s.number, total: s.total, seller: s.sellerName }).from(s).where(and(eq(s.customerId, customerId), eq(s.status, "completed"), range));
  const deliveriesQ = (range: SQL | undefined) =>
    db
      .select({ id: d.id, orderId: o.id, date: sql<Date>`${d.completedAt}`.mapWith((v) => new Date(v)), number: d.number, orderNumber: o.number, value: d.deliveredValue })
      .from(d)
      .innerJoin(o, eq(o.id, d.orderId))
      .where(and(eq(o.customerId, customerId), inArray(d.status, ["delivered", "partially_delivered"]), range));
  const paymentsQ = (range: SQL | undefined) =>
    db.select({ id: p.id, date: p.receivedAt, number: p.number, amount: p.amount, method: p.method }).from(p).where(and(eq(p.customerId, customerId), eq(p.status, "confirmed"), range));
  const refundsQ = (range: SQL | undefined) =>
    db.select({ id: r.id, date: r.createdAt, number: r.number, returned: r.returnedValue, refunded: r.refundAmount, reason: r.reason }).from(r).where(and(eq(r.customerId, customerId), range));

  const [sOpen, dOpen, pOpen, rOpen, sRows, dRows, pRows, rRows, pending] = await Promise.all([
    salesQ(before(sql`${s.createdAt}`)),
    deliveriesQ(before(sql`${d.completedAt}`)),
    paymentsQ(before(sql`${p.receivedAt}`)),
    refundsQ(before(sql`${r.createdAt}`)),
    salesQ(inRange(sql`${s.createdAt}`)),
    deliveriesQ(inRange(sql`${d.completedAt}`)),
    paymentsQ(inRange(sql`${p.receivedAt}`)),
    refundsQ(inRange(sql`${r.createdAt}`)),
    db.select({ id: p.id, date: p.receivedAt, number: p.number, amount: p.amount, method: p.method }).from(p).where(and(eq(p.customerId, customerId), eq(p.status, "pending"))),
  ]);
  const opening = round2(
    sOpen.reduce((t, x) => t + x.total, 0) +
      dOpen.reduce((t, x) => t + x.value, 0) -
      pOpen.reduce((t, x) => t + x.amount, 0) -
      rOpen.reduce((t, x) => t + x.returned - x.refunded, 0),
  );
  const lines: StatementLine[] = [
    ...sRows.map((x) => ({ date: x.date, kind: "invoice" as const, reference: x.number, description: `POS invoice (${x.seller})`, debit: x.total, credit: 0, href: `/sales/${x.id}` })),
    ...dRows.map((x) => ({ date: x.date, kind: "delivery" as const, reference: x.orderNumber, description: `Delivery ${x.number}`, debit: x.value, credit: 0, href: `/orders/${x.orderId}` })),
    ...pRows.map((x) => ({ date: x.date, kind: "payment" as const, reference: x.number, description: `Payment — ${x.method.replace("_", " ")}`, debit: 0, credit: x.amount, href: `/payments/${x.id}` })),
    ...rRows.flatMap((x) => [
      ...(x.returned > 0 ? [{ date: x.date, kind: "return" as const, reference: x.number, description: `Goods returned — ${x.reason}`, debit: 0, credit: x.returned, href: null }] : []),
      ...(x.refunded > 0 ? [{ date: x.date, kind: "refund" as const, reference: x.number, description: "Money refunded", debit: x.refunded, credit: 0, href: null }] : []),
    ]),
  ].sort((a, b) => a.date.getTime() - b.date.getTime() || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
  let running = opening;
  const withBalance = lines.map((l) => {
    running = round2(running + l.debit - l.credit);
    return { ...l, balance: running };
  });
  return { opening, closing: running, lines: withBalance, pending };
}

/* ------------------------------------------------------------------ */
/* Summaries                                                           */
/* ------------------------------------------------------------------ */

export async function paymentDashboard(today: string, user: UserScope) {
  const db = await getDb();
  const scope = paymentScope(user);
  const [[row], [handovers]] = await Promise.all([
    db
      .select({
        todayValue: sql<number>`coalesce(sum(${p.amount}) filter (where ${colomboDay(p.receivedAt)} = ${today}::date and ${p.status} = 'confirmed'), 0)`.mapWith(Number),
        todayCash: sql<number>`coalesce(sum(${p.amount}) filter (where ${colomboDay(p.receivedAt)} = ${today}::date and ${p.status} = 'confirmed' and ${p.method} = 'cash'), 0)`.mapWith(Number),
        awaiting: sql<number>`count(*) filter (where ${p.status} = 'pending')`.mapWith(Number),
        awaitingValue: sql<number>`coalesce(sum(${p.amount}) filter (where ${p.status} = 'pending'), 0)`.mapWith(Number),
        cashInField: sql<number>`coalesce(sum(${p.amount}) filter (where ${p.method} = 'cash' and ${p.status} = 'confirmed' and ${p.needsHandover} and ${p.handoverId} is null), 0)`.mapWith(Number),
      })
      .from(p)
      .where(scope),
    db
      .select({ n: count() })
      .from(h)
      .where(and(eq(h.status, "pending"), can(user.role, "payments.manage") ? undefined : eq(h.collectorId, user.id))),
  ]);
  return { ...row, pendingHandovers: handovers.n };
}

/** Total owed by all customers (office dashboard). */
export async function receivablesTotal() {
  const db = await getDb();
  const [row] = await db.execute<{ owed: string }>(sql`
    select
      coalesce((select sum(${s.total}) from ${s} where ${s.customerId} is not null and ${s.status} = 'completed'), 0)
      + coalesce((select sum(${d.deliveredValue}) from ${d} where ${d.status} in ('delivered','partially_delivered')), 0)
      - coalesce((select sum(${r.returnedValue}) from ${r} where ${r.customerId} is not null), 0)
      - coalesce((select sum(${p.amount}) from ${p} where ${p.customerId} is not null and ${p.status} = 'confirmed'), 0)
      + coalesce((select sum(${r.refundAmount}) from ${r} where ${r.customerId} is not null), 0) as owed
  `).then((res) => res.rows);
  return round2(Number(row.owed));
}

/** Money taken by one vehicle's team on one day (daily vehicle report). */
export async function vehicleDayCollections(vehicleId: string, date: string) {
  const db = await getDb();
  const rows = await db
    .select({ method: p.method, value: sql<number>`coalesce(sum(${p.amount}), 0)`.mapWith(Number) })
    .from(p)
    .where(and(eq(p.vehicleId, vehicleId), inArray(p.status, ["confirmed", "pending"]), sql`${colomboDay(p.receivedAt)} = ${date}::date`))
    .groupBy(p.method);
  const by = Object.fromEntries(rows.map((x) => [x.method, x.value])) as Partial<Record<PaymentMethod, number>>;
  return { cash: by.cash ?? 0, other: round2((by.card ?? 0) + (by.cheque ?? 0) + (by.bank_transfer ?? 0)), total: round2(rows.reduce((t, x) => t + x.value, 0)) };
}
