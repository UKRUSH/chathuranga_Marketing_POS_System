import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import type { CurrentUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getDb, schema, type Database, type Transaction } from "@/lib/db";
import { round2 } from "@/lib/pos-pricing";

/**
 * A vehicle's trip = one working day. These reads add, to the daily vehicle report: who worked,
 * what each product earned, and the crew's expenses (food, fuel, other) — for income − expenses.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const { tripExpenses: x, teams: t, teamMembers: tm, employees: e } = schema;

/** Per product: quantity delivered on orders that day, and the money it brought. */
export type TripProductSale = { quantity: number; value: number; name: string; sku: string; unit: string; sellingPrice: number };

export async function tripProductSales(vehicleId: string, date: string) {
  if (!UUID_RE.test(vehicleId)) return new Map<string, TripProductSale>();
  const db = await getDb();
  const res = await db.execute<{ product_id: string; quantity: string; value: string; name: string; sku: string; unit: string; selling_price: string }>(sql`
    select lines.product_id, sum(lines.quantity) as quantity, sum(lines.value) as value, p.name, p.sku, p.unit, p.selling_price from (
      -- A delivered line is worth its order line's price after the line discount.
      select di.product_id, di.delivered_quantity as quantity,
             di.delivered_quantity * coalesce(oi.line_total / nullif(oi.quantity, 0), p.selling_price) as value
        from delivery_items di
        join deliveries d on d.id = di.delivery_id
        join products p on p.id = di.product_id
        left join order_items oi on oi.id = di.order_item_id
       where d.vehicle_id = ${vehicleId} and d.status in ('delivered', 'partially_delivered') and di.delivered_quantity > 0
         and (d.completed_at at time zone 'Asia/Colombo')::date = ${date}::date
    ) lines
    join products p on p.id = lines.product_id
    group by lines.product_id, p.name, p.sku, p.unit, p.selling_price`);
  return new Map(
    res.rows.map((r) => [r.product_id, { quantity: Number(r.quantity), value: round2(Number(r.value)), name: r.name, sku: r.sku, unit: r.unit, sellingPrice: Number(r.selling_price) }]),
  );
}

/**
 * Who worked that day: the crew (people who had joined by then), plus anyone else who recorded
 * the vehicle's deliveries that day. People who have since left the crew show only if they did.
 */
export async function tripCrew(vehicleId: string, date: string) {
  if (!UUID_RE.test(vehicleId)) return [];
  const db = await getDb();
  const [crew, sellers] = await Promise.all([
    db
      .select({ employeeId: e.id, fullName: e.fullName, code: e.code, role: tm.role, joined: sql<string>`to_char(${tm.joinedAt} at time zone 'Asia/Colombo', 'YYYY-MM-DD')` })
      .from(tm)
      .innerJoin(t, eq(t.id, tm.teamId))
      .innerJoin(e, eq(e.id, tm.employeeId))
      .where(eq(t.vehicleId, vehicleId))
      .orderBy(sql`case ${tm.role} when 'leader' then 0 when 'sales_rep' then 1 when 'driver' then 2 else 3 end`, asc(e.fullName)),
    // Who recorded the day's deliveries (the "invoices" field counts deliveries).
    db.execute<{ name: string; invoices: string; value: string }>(sql`
      select completed_by_name as name, count(*) as invoices, sum(delivered_value) as value from deliveries
       where vehicle_id = ${vehicleId} and status in ('delivered', 'partially_delivered') and completed_by_name is not null
         and (completed_at at time zone 'Asia/Colombo')::date = ${date}::date
       group by completed_by_name order by completed_by_name`),
  ]);
  const sold = new Map(sellers.rows.map((r) => [r.name, { invoices: Number(r.invoices), value: round2(Number(r.value)) }]));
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
  const [row] = await db
    .select({ id: tm.id })
    .from(tm)
    .innerJoin(t, eq(t.id, tm.teamId))
    .where(and(eq(t.vehicleId, vehicleId), eq(tm.employeeId, user.employeeId), eq(tm.role, "leader")));
  return !!row;
}
