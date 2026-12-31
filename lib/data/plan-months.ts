import "server-only";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { getDb, schema, type Transaction } from "@/lib/db";
import { docMoney, orderMoneyColumns } from "@/lib/payments";
import { routeRules } from "@/lib/route-schedule";
import { scheduledVisit } from "@/lib/route-labels";
import { scheduleDates } from "@/lib/order-month";

const round2 = (n: number) => Math.round(n * 100) / 100;
const { orders: o, monthlyOrders: m, deliveries: d, payments: p, paymentAllocations: pa, samples: sm } = schema;

export type MonthlyPlan = NonNullable<Awaited<ReturnType<typeof planMonths>>>;

// Use the same scheduled row as the payments table, including advances and
// payments awaiting verification. A later month's payment cannot pay this one.
export function deliveryInstallment(plan: MonthlyPlan, deliveryId: string, date: string) {
  const row = plan.rows.find(r => r.trip?.id === deliveryId)
    ?? plan.rows.find(r => r.month === date.slice(0, 7));
  if (!row || row.kind === "skipped" || row.kind === "sample") return null;
  return {
    month: row.month,
    due: Math.min(plan.remaining, Math.max(0, round2(row.expected - row.paid - row.pending))),
    remaining: plan.remaining,
    paid: row.paid,
    pending: row.pending,
  };
}

export type TripBill = {
  /** What this trip billed: the order's value, or — on a monthly plan — that month's installment. */
  bill: number;
  /** Still owed on this bill after the trip (0 when the month was paid now or in advance). */
  remaining: number;
  /** Monthly plan only: month number, plan length and what was left on the plan after this trip. */
  plan: { seq: number | null; months: number; balance: number } | null;
};

/**
 * What each completed delivery billed on its trip. A monthly plan's first delivery carries the
 * whole plan as its delivered value (and later months carry 0), but the crew only collects that
 * month's installment — the rest is future months, not money owed on the day.
 */
export async function tripBills(rows: { id: string; orderId: string; deliveryDate: string; deliveredValue: number; collectedAmount: number; planRemaining: number | null }[]) {
  const out = new Map<string, TripBill>();
  const plans = new Map<string, MonthlyPlan | null>();
  for (const r of rows) {
    if (r.planRemaining == null) {
      out.set(r.id, { bill: r.deliveredValue, remaining: round2(Math.max(0, r.deliveredValue - r.collectedAmount)), plan: null });
      continue;
    }
    const rootId = await planRootOf(r.orderId);
    if (rootId && !plans.has(rootId)) plans.set(rootId, await planMonths(rootId));
    const plan = rootId ? plans.get(rootId) : null;
    const row = plan?.rows.find((x) => x.trip?.id === r.id) ?? plan?.rows.find((x) => x.month === r.deliveryDate.slice(0, 7));
    const usable = row && row.kind !== "skipped" && row.kind !== "sample";
    const bill = usable ? row.expected : r.collectedAmount;
    const remaining = usable ? round2(Math.max(0, row.expected - row.paid - row.pending)) : 0;
    out.set(r.id, { bill, remaining, plan: plan ? { seq: row?.seq ?? null, months: plan.months, balance: r.planRemaining } : null });
  }
  return out;
}

/** The monthly plan an order belongs to (itself, or the original order of a monthly sub-order). */
export async function planRootOf(orderId: string) {
  const db = await getDb();
  const [link] = await db.select({ parentId: m.parentId }).from(m).where(eq(m.childId, orderId));
  const rootId = link?.parentId ?? orderId;
  const [root] = await db.select({ id: o.id, peopleCount: o.peopleCount }).from(o).where(eq(o.id, rootId));
  return root && root.peopleCount > 1 ? root.id : null;
}

/**
 * Every month of a monthly plan with what was delivered and what the customer paid for it.
 * A payment belongs to its plan month (or, for older payments, the month it was received).
 */
export async function planMonths(rootId: string, tx?: Transaction) {
  const db = tx ?? await getDb();
  const [root] = await db.select({ order: o, money: orderMoneyColumns(), routeId: schema.customers.routeId })
    .from(o).innerJoin(schema.customers, eq(o.customerId, schema.customers.id)).where(eq(o.id, rootId));
  if (!root || root.order.peopleCount < 2) return null;
  const calls = await db
    .select({ month: sql<string>`to_char(${m.month},'YYYY-MM')`, childId: m.childId, sampleId: m.sampleId, sampleNumber: sm.number })
    .from(m)
    .leftJoin(sm, eq(sm.id, m.sampleId))
    .where(eq(m.parentId, rootId));
  const skipped = calls.filter((c) => !c.childId && !c.sampleId).length;
  const rules = await routeRules(db, root.order.planRouteId ?? root.routeId);
  const dates = scheduleDates(root.order, skipped);
  const orderIds = [rootId, ...calls.flatMap((c) => (c.childId ? [c.childId] : []))];
  const trips = await db
    .select({ id: d.id, number: d.number, orderId: d.orderId, status: d.status, date: d.deliveryDate })
    .from(d)
    .where(and(inArray(d.orderId, orderIds), ne(d.status, "cancelled")))
    .orderBy(asc(d.assignedAt));
  const paid = await db
    .select({
      id: p.id,
      number: p.number,
      status: p.status,
      amount: pa.amount,
      method: p.method,
      month: sql<string>`coalesce(to_char(${p.planMonth},'YYYY-MM'), to_char(${p.receivedAt} at time zone 'Asia/Colombo','YYYY-MM'))`,
      receivedAt: p.receivedAt,
      by: p.collectedByName,
    })
    .from(pa)
    .innerJoin(p, eq(p.id, pa.paymentId))
    .where(and(eq(pa.orderId, rootId), inArray(p.status, ["confirmed", "pending"])))
    .orderBy(asc(p.receivedAt));

  const total = root.order.total;
  const months = root.order.peopleCount;
  const each = Math.floor(Math.round(total * 100) / months) / 100;
  const money = docMoney(root.money);
  // Left to collect on the plan, including months not delivered yet; unverified money counts as paid for now.
  const remaining = round2(Math.max(0, total - money.returned - money.paid - money.pending));
  let seq = 0;
  const rows = dates.map((date) => {
    const month = date.slice(0, 7);
    const call = calls.find((c) => c.month === month);
    const skip = !!call && !call.childId && !call.sampleId;
    if (!skip) seq++;
    const orderId = seq === 1 && !call ? rootId : call?.childId ?? null;
    const trip = orderId ? trips.findLast((t) => t.orderId === orderId) ?? null : null;
    const payments = paid.filter((x) => x.month === month);
    return {
      month,
      date: trip?.date ?? (orderId === rootId ? root.order.deliveryDate : scheduledVisit(date, rules, root.order.planStart ?? root.order.deliveryDate)),
      seq: skip ? null : seq,
      kind: skip ? ("skipped" as const) : call?.sampleId ? ("sample" as const) : trip ? ("delivery" as const) : ("upcoming" as const),
      sampleNumber: call?.sampleNumber ?? null,
      trip,
      expected: skip ? 0 : seq === months ? round2(total - each * (months - 1)) : each,
      paid: round2(payments.filter((x) => x.status === "confirmed").reduce((s, x) => s + x.amount, 0)),
      pending: round2(payments.filter((x) => x.status === "pending").reduce((s, x) => s + x.amount, 0)),
      payments,
    };
  });
  // Payments recorded in a month outside the schedule still count: show them under the nearest row.
  const known = new Set(rows.map((r) => r.month));
  const stray = paid.filter((x) => !known.has(x.month));
  return {
    rootId,
    number: root.order.number,
    customerId: root.order.customerId,
    total,
    months,
    paid: money.paid,
    pending: money.pending,
    remaining,
    rows,
    stray,
  };
}
