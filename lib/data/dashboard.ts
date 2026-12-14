import "server-only";
import { and, count, countDistinct, eq, gt, sql, type SQL } from "drizzle-orm";
import type { CurrentUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { isTeamScoped, myTeamIdSql } from "@/lib/data/delivery";
import { getDb, schema } from "@/lib/db";
import { addDaysIso } from "@/lib/format";
import { ORDER_STATUS } from "@/lib/order-labels";
import { FACTS, num, round2, rows } from "@/lib/reports/core";

export async function coreStats() {
  const db = await getDb();
  const now = new Date();
  const [[employees], [activeEmployees], [accounts], [online]] = await Promise.all([
    db.select({ n: count() }).from(schema.employees),
    db.select({ n: count() }).from(schema.employees).where(eq(schema.employees.status, "active")),
    db.select({ n: count() }).from(schema.users).where(eq(schema.users.isActive, true)),
    db
      .select({ n: countDistinct(schema.sessions.userId) })
      .from(schema.sessions)
      .where(
        and(
          gt(schema.sessions.expiresAt, now),
          gt(schema.sessions.lastSeenAt, new Date(now.getTime() - 30 * 60 * 1000)),
        ),
      ),
  ]);
  return {
    employees: employees.n,
    activeEmployees: activeEmployees.n,
    activeAccounts: accounts.n,
    onlineUsers: online.n,
  };
}

/* ------------------------------------------------------------------ */
/* Part 10 — live dashboard figures                                     */
/* ------------------------------------------------------------------ */


export type SalesScope = "all" | "team" | "mine";

/** Whose sales a user sees: everyone's, their team's (team leader) or their own (sales rep). */
export function salesScopeOf(user: CurrentUser): SalesScope {
  if (!isTeamScoped(user)) return "all";
  return can(user.role, "discounts.authorize") ? "team" : "mine";
}

function factScope(user: CurrentUser): SQL {
  const scope = salesScopeOf(user);
  if (scope === "team") return sql`and f.team_id = ${myTeamIdSql(user)}`;
  if (scope === "mine") return sql`and f.rep_id = ${user.id}`;
  return sql``;
}

const fday = sql`(f.at at time zone 'Asia/Colombo')::date`;

/** Sales (POS invoices + delivered orders) per day for the last 30 days, plus today / month totals. */
export async function salesOverview(user: CurrentUser, today: string) {
  const from = addDaysIso(today, -29);
  const monthStart = `${today.slice(0, 7)}-01`;
  const start = from < monthStart ? from : monthStart;
  const data = await rows<{ d: string; source: string; revenue: string; docs: string }>(sql`
    select to_char(${fday}, 'YYYY-MM-DD') as d, f.source, sum(f.revenue) as revenue, count(distinct f.doc_id) as docs
      from (${FACTS}) f
     where ${fday} between ${start}::date and ${today}::date ${factScope(user)}
     group by 1, 2`);
  const days: { day: string; pos: number; orders: number }[] = [];
  for (let d = from; d <= today; d = addDaysIso(d, 1)) {
    const pick = (source: string) => round2(num(data.find((r) => r.d === d && r.source === source)?.revenue));
    days.push({ day: d, pos: pick("pos"), orders: pick("order") });
  }
  const sum = (filter: (r: { d: string }) => boolean, key: "revenue" | "docs", source?: string) =>
    round2(data.filter((r) => filter(r) && (!source || r.source === source)).reduce((s, r) => s + num(r[key]), 0));
  const isToday = (r: { d: string }) => r.d === today;
  const inMonth = (r: { d: string }) => r.d >= monthStart;
  return {
    days,
    today: sum(isToday, "revenue"),
    todayInvoices: sum(isToday, "docs", "pos"),
    todayDeliveries: sum(isToday, "docs", "order"),
    month: sum(inMonth, "revenue"),
    monthInvoices: sum(inMonth, "docs", "pos"),
    monthDeliveries: sum(inMonth, "docs", "order"),
  };
}

/** Best-selling products this month by sales value. */
export async function topProducts(user: CurrentUser, today: string, limit = 8) {
  const monthStart = `${today.slice(0, 7)}-01`;
  const data = await rows<{ name: string; revenue: string; qty: string; unit: string }>(sql`
    select p.name, p.unit, sum(f.revenue) as revenue, sum(f.qty) as qty
      from (${FACTS}) f join products p on p.id = f.product_id
     where ${fday} between ${monthStart}::date and ${today}::date ${factScope(user)}
     group by p.id, p.name, p.unit
     order by sum(f.revenue) desc
     limit ${limit}`);
  return data.map((r) => ({ name: r.name, revenue: round2(num(r.revenue)), qty: num(r.qty), unit: r.unit }));
}

/** Sales per delivery team this month, POS and delivered orders separately. */
export async function teamPerformance(today: string) {
  const monthStart = `${today.slice(0, 7)}-01`;
  const data = await rows<{ name: string; pos: string; orders: string; deliveries: string }>(sql`
    select t.name,
           coalesce(sum(f.revenue) filter (where f.source = 'pos'), 0) as pos,
           coalesce(sum(f.revenue) filter (where f.source = 'order'), 0) as orders,
           count(distinct f.doc_id) filter (where f.source = 'order') as deliveries
      from teams t
      left join (${FACTS}) f on f.team_id = t.id and ${fday} between ${monthStart}::date and ${today}::date
     where t.is_active
     group by t.id, t.name
     order by coalesce(sum(f.revenue), 0) desc, t.name`);
  return data.map((r) => ({ name: r.name, pos: round2(num(r.pos)), orders: round2(num(r.orders)), total: round2(num(r.pos) + num(r.orders)), deliveries: num(r.deliveries) }));
}

/** Each active vehicle this month: POS sales, value delivered, money collected; and today's sales. */
export async function vehiclePerformance(today: string) {
  const monthStart = `${today.slice(0, 7)}-01`;
  const d = (expr: string) => sql.raw(`(${expr} at time zone 'Asia/Colombo')::date`);
  const data = await rows<Record<string, string>>(sql`
    select v.registration_no as vehicle, t.name as team, v.status,
      (select coalesce(sum(s.total), 0) from sales s where s.vehicle_id = v.id and s.status = 'completed' and ${d("s.created_at")} between ${monthStart}::date and ${today}::date) as pos,
      (select coalesce(sum(x.delivered_value), 0) from deliveries x where x.vehicle_id = v.id and x.status in ('delivered', 'partially_delivered') and ${d("x.completed_at")} between ${monthStart}::date and ${today}::date) as delivered,
      (select coalesce(sum(py.amount), 0) from payments py where py.vehicle_id = v.id and py.status in ('confirmed', 'pending') and ${d("py.received_at")} between ${monthStart}::date and ${today}::date) as collected,
      (select coalesce(sum(s.total), 0) from sales s where s.vehicle_id = v.id and s.status = 'completed' and ${d("s.created_at")} = ${today}::date)
        + (select coalesce(sum(x.delivered_value), 0) from deliveries x where x.vehicle_id = v.id and x.status in ('delivered', 'partially_delivered') and ${d("x.completed_at")} = ${today}::date) as today
    from vehicles v left join teams t on t.vehicle_id = v.id
    where v.is_active
    order by v.registration_no`);
  return data
    .map((r) => ({
      vehicle: r.vehicle,
      team: r.team ?? "—",
      status: r.status,
      pos: round2(num(r.pos)),
      delivered: round2(num(r.delivered)),
      total: round2(num(r.pos) + num(r.delivered)),
      collected: round2(num(r.collected)),
      today: round2(num(r.today)),
    }))
    .sort((a, b) => b.total - a.total || a.vehicle.localeCompare(b.vehicle));
}

/** Orders still in progress by status, plus those closed this month. */
export async function ordersByStatus(today: string) {
  const monthStart = `${today.slice(0, 7)}-01`;
  const data = await rows<{ status: keyof typeof ORDER_STATUS; n: string; value: string }>(sql`
    select o.status, count(*) as n, coalesce(sum(o.total), 0) as value
      from orders o
     where o.status in ('draft', 'confirmed', 'assigned', 'out_for_delivery', 'failed')
        or ((o.updated_at at time zone 'Asia/Colombo')::date between ${monthStart}::date and ${today}::date)
     group by o.status`);
  const order: (keyof typeof ORDER_STATUS)[] = ["draft", "confirmed", "assigned", "out_for_delivery", "failed", "partially_delivered", "delivered", "closed", "cancelled"];
  return order
    .filter((s) => s in ORDER_STATUS)
    .map((status) => {
      const r = data.find((x) => x.status === status);
      return { status, label: ORDER_STATUS[status].label, count: num(r?.n), value: round2(num(r?.value)), open: ["draft", "confirmed", "assigned", "out_for_delivery", "failed"].includes(status) };
    });
}

/** Deliveries still to do today (and overdue ones), the user's team only for team members. */
export async function pendingDeliveries(user: CurrentUser, today: string, limit = 8) {
  const scope = isTeamScoped(user) ? sql`and d.team_id = ${myTeamIdSql(user)}` : sql``;
  const [list, total] = await Promise.all([
    rows<{ id: string; number: string; order_number: string; customer: string; area: string | null; team: string; status: string; delivery_date: string; total: string }>(sql`
      select d.id, d.number, o.number as order_number, coalesce(c.business_name, c.name) as customer, a.name as area, t.name as team,
             d.status, to_char(d.delivery_date, 'YYYY-MM-DD') as delivery_date, o.total
        from deliveries d
        join orders o on o.id = d.order_id
        join customers c on c.id = o.customer_id
        left join areas a on a.id = o.area_id
        join teams t on t.id = d.team_id
       where d.status in ('assigned', 'out_for_delivery') and d.delivery_date <= ${today}::date ${scope}
       order by d.delivery_date, (d.status = 'out_for_delivery') desc, d.number
       limit ${limit}`),
    rows<{ n: string }>(sql`select count(*) as n from deliveries d where d.status in ('assigned', 'out_for_delivery') and d.delivery_date <= ${today}::date ${scope}`),
  ]);
  return {
    items: list.map((r) => ({ ...r, total: num(r.total), overdue: r.delivery_date < today })),
    total: num(total[0]?.n),
  };
}

/** Confirmed payments today, this month and per day for the last 14 days (whole business, or what a collector took). */
export async function collectionsOverview(user: CurrentUser, today: string) {
  const monthStart = `${today.slice(0, 7)}-01`;
  const from = addDaysIso(today, -13);
  const start = from < monthStart ? from : monthStart;
  const mine = can(user.role, "payments.view") ? sql`` : sql`and py.collected_by_id = ${user.id}`;
  const data = await rows<{ d: string; amount: string }>(sql`
    select to_char((py.received_at at time zone 'Asia/Colombo')::date, 'YYYY-MM-DD') as d, sum(py.amount) as amount
      from payments py
     where py.status = 'confirmed' and (py.received_at at time zone 'Asia/Colombo')::date between ${start}::date and ${today}::date ${mine}
     group by 1`);
  const byDay = new Map(data.map((r) => [r.d, num(r.amount)]));
  const days: number[] = [];
  for (let d = from; d <= today; d = addDaysIso(d, 1)) days.push(round2(byDay.get(d) ?? 0));
  return {
    today: round2(byDay.get(today) ?? 0),
    yesterday: round2(byDay.get(addDaysIso(today, -1)) ?? 0),
    month: round2(data.filter((r) => r.d >= monthStart).reduce((s, r) => s + num(r.amount), 0)),
    days,
  };
}
