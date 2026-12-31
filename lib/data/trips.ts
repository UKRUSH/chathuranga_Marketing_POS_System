import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import type { CurrentUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getDb, schema, type Database, type Transaction } from "@/lib/db";
import { round2 } from "@/lib/pos-pricing";
import { tripBills } from "./plan-months";

/**
 * A vehicle's trip = one working day. These reads add, to the daily vehicle report: who worked,
 * what each product earned, and the crew's expenses (food, fuel, other) — for income − expenses.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const { tripExpenses: x, teams: t, teamMembers: tm, employees: e, vehicleDayCrew: dc } = schema;

/** Per product: quantity delivered on orders that day, and the money it brought. */
export type TripProductSale = { quantity: number; value: number; name: string; sku: string; unit: string; sellingPrice: number };

type DayDelivery = { id: string; order_id: string; delivery_date: string; delivered_value: string; collected_amount: string; plan_remaining: string | null };
const dayDeliveryBills = (rows: DayDelivery[]) =>
  tripBills(
    [...new Map(rows.map((r) => [r.id, r])).values()].map((r) => ({
      id: r.id,
      orderId: r.order_id,
      deliveryDate: r.delivery_date,
      deliveredValue: Number(r.delivered_value),
      collectedAmount: Number(r.collected_amount),
      planRemaining: r.plan_remaining == null ? null : Number(r.plan_remaining),
    })),
  );

export async function tripProductSales(vehicleId: string, date: string) {
  if (!UUID_RE.test(vehicleId)) return new Map<string, TripProductSale>();
  const db = await getDb();
  const res = await db.execute<DayDelivery & { product_id: string; quantity: string; value: string; name: string; sku: string; unit: string; selling_price: string }>(sql`
    -- A delivered line is worth its order line's price after the line discount.
    select d.id, d.order_id, to_char(d.delivery_date, 'YYYY-MM-DD') as delivery_date, d.delivered_value, d.collected_amount, d.plan_remaining,
           di.product_id, di.delivered_quantity as quantity,
           di.delivered_quantity * coalesce(oi.line_total / nullif(oi.quantity, 0), p.selling_price) as value,
           p.name, p.sku, p.unit, p.selling_price
      from delivery_items di
      join deliveries d on d.id = di.delivery_id
      join products p on p.id = di.product_id
      left join order_items oi on oi.id = di.order_item_id
     where d.vehicle_id = ${vehicleId} and d.status in ('delivered', 'partially_delivered') and di.delivered_quantity > 0
       and (d.completed_at at time zone 'Asia/Colombo')::date = ${date}::date`);
  const bills = await dayDeliveryBills(res.rows);
  // A monthly plan's lines are priced for the whole plan (or at 0 on later months): share that
  // month's installment over the products handed over, in proportion to their price.
  const weight = (r: (typeof res.rows)[number]) => Number(r.value);
  const byDelivery = new Map<string, typeof res.rows>();
  for (const r of res.rows) byDelivery.set(r.id, [...(byDelivery.get(r.id) ?? []), r]);
  const out = new Map<string, TripProductSale>();
  for (const [id, lines] of byDelivery) {
    const b = bills.get(id);
    const plan = !!b?.plan;
    const w = (r: (typeof lines)[number]) => weight(r) || Number(r.quantity) * Number(r.selling_price) || Number(r.quantity);
    const total = lines.reduce((s, r) => s + w(r), 0);
    for (const r of lines) {
      const value = plan ? (total > 0 ? (b!.bill * w(r)) / total : 0) : Number(r.value);
      const cur = out.get(r.product_id) ?? { quantity: 0, value: 0, name: r.name, sku: r.sku, unit: r.unit, sellingPrice: Number(r.selling_price) };
      cur.quantity = Math.round((cur.quantity + Number(r.quantity)) * 1000) / 1000;
      cur.value += value;
      out.set(r.product_id, cur);
    }
  }
  for (const s of out.values()) s.value = round2(s.value);
  return out;
}

/**
 * Who worked that day: the crew (people who had joined by then), plus anyone else who recorded
 * the vehicle's deliveries that day. People who have since left the crew show only if they did.
 */
export async function tripCrew(vehicleId: string, date: string) {
  if (!UUID_RE.test(vehicleId)) return [];
  const db = await getDb();
  const day = await db
    .select({ employeeId: e.id, fullName: e.fullName, code: e.code, role: dc.role, joined: sql<string>`to_char(${dc.workDate}, 'YYYY-MM-DD')` })
    .from(dc).innerJoin(e, eq(e.id, dc.employeeId))
    .where(and(eq(dc.vehicleId, vehicleId), eq(dc.workDate, date)))
    .orderBy(sql`case ${dc.role} when 'leader' then 0 when 'sales_rep' then 1 when 'driver' then 2 else 3 end`, asc(e.fullName));
  const [regular, sellers] = await Promise.all([
    db
      .select({ employeeId: e.id, fullName: e.fullName, code: e.code, role: tm.role, joined: sql<string>`to_char(${tm.joinedAt} at time zone 'Asia/Colombo', 'YYYY-MM-DD')` })
      .from(tm)
      .innerJoin(t, eq(t.id, tm.teamId))
      .innerJoin(e, eq(e.id, tm.employeeId))
      .where(eq(t.vehicleId, vehicleId))
      .orderBy(sql`case ${tm.role} when 'leader' then 0 when 'sales_rep' then 1 when 'driver' then 2 else 3 end`, asc(e.fullName)),
    // Who recorded the day's deliveries (the "invoices" field counts deliveries).
    db.execute<DayDelivery & { name: string }>(sql`
      select id, order_id, to_char(delivery_date, 'YYYY-MM-DD') as delivery_date, delivered_value, collected_amount, plan_remaining, completed_by_name as name
        from deliveries
       where vehicle_id = ${vehicleId} and status in ('delivered', 'partially_delivered') and completed_by_name is not null
         and (completed_at at time zone 'Asia/Colombo')::date = ${date}::date
       order by completed_by_name`),
  ]);
  // A crew set for that day (route day sheet) replaces the regular crew.
  const crew = day.length ? day : regular;
  // What each person billed (a monthly plan counts that month's installment, not the whole plan).
  const bills = await dayDeliveryBills(sellers.rows);
  const sold = new Map<string, { invoices: number; value: number }>();
  for (const r of sellers.rows) {
    const s = sold.get(r.name) ?? { invoices: 0, value: 0 };
    sold.set(r.name, { invoices: s.invoices + 1, value: round2(s.value + (bills.get(r.id)?.bill ?? Number(r.delivered_value))) });
  }
  // Crew members who had joined by then — or who sold that day (their role is shown either way).
  const people = crew
    .filter((m) => m.joined <= date || sold.has(m.fullName))
    .map((m) => ({ name: m.fullName, code: m.code, role: m.role as string, sold: sold.get(m.fullName) ?? null }));
  for (const [name, s] of sold) if (!people.some((p) => p.name === name)) people.push({ name, code: "", role: "seller", sold: s });
  return people;
}

export async function tripExpenses(vehicleId: string, date: string) {
  if (!UUID_RE.test(vehicleId)) return [];
  const db = await getDb();
  return db
    .select()
    .from(x)
    .where(and(eq(x.vehicleId, vehicleId), sql`${x.expenseDate} = ${date}::date`))
    .orderBy(asc(x.createdAt));
}

/** Days back a crew leader may still add expenses for (today and yesterday). */
export const LEADER_EXPENSE_DAYS = 1;

/**
 * Who may record a trip's expenses: the office (delivery.manage) for any past day, and the
 * vehicle's crew leader for today or yesterday.
 */
export async function canRecordTripExpenses(user: Pick<CurrentUser, "role" | "employeeId">, vehicleId: string, date: string, today: string, conn?: Database | Transaction) {
  if (date > today) return false;
  if (can(user.role, "delivery.manage")) return true;
  const earliest = new Date(`${today}T00:00:00Z`);
  earliest.setUTCDate(earliest.getUTCDate() - LEADER_EXPENSE_DAYS);
  if (date < earliest.toISOString().slice(0, 10)) return false;
  const db = conn ?? (await getDb());
  // The leader of that day's crew (route day sheet) — else the vehicle's regular leader, on days without one.
  const dayRows = await db.select({ employeeId: dc.employeeId, role: dc.role }).from(dc).where(and(eq(dc.vehicleId, vehicleId), eq(dc.workDate, date)));
  if (dayRows.length) return dayRows.some((r) => r.employeeId === user.employeeId && r.role === "leader");
  const [row] = await db
    .select({ id: tm.id })
    .from(tm)
    .innerJoin(t, eq(t.id, tm.teamId))
    .where(and(eq(t.vehicleId, vehicleId), eq(tm.employeeId, user.employeeId), eq(tm.role, "leader")));
  return !!row;
}

/**
 * A vehicle's money for one day: what was billed on deliveries and sold at the POS (income), the
 * money taken (all payments recorded on the vehicle that day) and the trip's expenses.
 */
export async function tripMoney(vehicleId: string, date: string) {
  if (!UUID_RE.test(vehicleId)) return null;
  const db = await getDb();
  const res = await db.execute<Record<string, string | null>>(sql`
    select
      (select coalesce(sum(d.delivered_value), 0) from deliveries d where d.vehicle_id = ${vehicleId} and d.delivery_date = ${date}::date and d.status in ('delivered', 'partially_delivered')) as delivered,
      (select count(*) from deliveries d where d.vehicle_id = ${vehicleId} and d.delivery_date = ${date}::date and d.status in ('delivered', 'partially_delivered')) as deliveries,
      (select coalesce(sum(s.total), 0) from sales s where s.vehicle_id = ${vehicleId} and s.status = 'completed' and (s.created_at at time zone 'Asia/Colombo')::date = ${date}::date) as pos,
      (select coalesce(sum(p.amount), 0) from payments p where p.vehicle_id = ${vehicleId} and p.status in ('confirmed', 'pending') and (p.received_at at time zone 'Asia/Colombo')::date = ${date}::date) as collected,
      (select coalesce(sum(p.amount), 0) from payments p where p.vehicle_id = ${vehicleId} and p.status = 'pending' and (p.received_at at time zone 'Asia/Colombo')::date = ${date}::date) as pending,
      (select coalesce(sum(x.amount), 0) from trip_expenses x where x.vehicle_id = ${vehicleId} and x.expense_date = ${date}::date) as expenses`);
  const r = res.rows[0] ?? {};
  const n = (k: string) => round2(Number(r[k] ?? 0));
  // Delivered value as billed on the trip (a monthly plan: that month's installment, not the whole plan).
  const dayRows = await db.execute<DayDelivery>(sql`
    select id, order_id, to_char(delivery_date, 'YYYY-MM-DD') as delivery_date, delivered_value, collected_amount, plan_remaining
      from deliveries where vehicle_id = ${vehicleId} and delivery_date = ${date}::date and status in ('delivered', 'partially_delivered')`);
  const bills = await dayDeliveryBills(dayRows.rows);
  const delivered = round2([...bills.values()].reduce((s, b) => s + b.bill, 0));
  const income = round2(delivered + n("pos"));
  return {
    delivered, deliveries: Number(r.deliveries ?? 0), pos: n("pos"), income,
    collected: n("collected"), pending: n("pending"), expenses: n("expenses"),
    net: round2(income - n("expenses")),
    cashLeft: round2(n("collected") - n("expenses")),
  };
}
