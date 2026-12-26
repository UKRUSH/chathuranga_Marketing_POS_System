import "server-only";
import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";

/**
 * Vehicle page data (the vehicle is its delivery team's "crew"): who is on it, which route it
 * runs on which day, and its trips — one trip per day it worked.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const { teams: t, teamMembers: tm, employees: e, users: u, routes: r, routeVisits: rv, vehicles: v } = schema;

const ROLE_ORDER = sql`case ${tm.role} when 'leader' then 0 when 'sales_rep' then 1 when 'driver' then 2 else 3 end`;

/** The vehicle's crew, leader first. */
export async function vehicleCrew(vehicleId: string) {
  if (!UUID_RE.test(vehicleId)) return { team: null, members: [] };
  const db = await getDb();
  const [team] = await db.select().from(t).where(eq(t.vehicleId, vehicleId));
  if (!team) return { team: null, members: [] };
  const members = await db
    .select({ id: tm.id, employeeId: e.id, fullName: e.fullName, code: e.code, designation: e.designation, phone: e.phone, role: tm.role, joinedAt: tm.joinedAt, username: u.username })
    .from(tm)
    .innerJoin(e, eq(e.id, tm.employeeId))
    .leftJoin(u, eq(u.employeeId, e.id))
    .where(eq(tm.teamId, team.id))
    .orderBy(ROLE_ORDER, asc(e.fullName));
  return { team, members };
}

/** People who can join a crew: active staff, with the vehicle they are on now (if any). */
export async function crewCandidates() {
  const db = await getDb();
  return db
    .select({ id: e.id, fullName: e.fullName, code: e.code, designation: e.designation, plate: v.registrationNo, teamName: t.name })
    .from(e)
    .leftJoin(tm, eq(tm.employeeId, e.id))
    .leftJoin(t, eq(t.id, tm.teamId))
    .leftJoin(v, eq(v.id, t.vehicleId))
    .where(eq(e.status, "active"))
    .orderBy(asc(e.fullName));
}

/** Route days booked for this vehicle from `today` on. */
export async function vehicleRoutePlan(vehicleId: string, today: string, limit = 30) {
  if (!UUID_RE.test(vehicleId)) return [];
  const db = await getDb();
  return db
    .select({
      date: sql<string>`to_char(${rv.visitDate}, 'YYYY-MM-DD')`,
      routeId: r.id,
      code: r.code,
      name: r.name,
      stops: sql<number>`(select count(*) from ${schema.customers} c where c.route_id = ${r.id} and c.is_active)`.mapWith(Number),
    })
    .from(rv)
    .innerJoin(r, eq(r.id, rv.routeId))
    .where(and(eq(rv.vehicleId, vehicleId), gte(rv.visitDate, today)))
    .orderBy(asc(rv.visitDate))
    .limit(limit);
}

/** For the vehicles list: each vehicle's route today and its next route day. */
export async function vehicleRouteToday(vehicleIds: string[], today: string) {
  if (!vehicleIds.length) return new Map<string, { today: { code: string; name: string } | null; next: { date: string; code: string; name: string } | null }>();
  const db = await getDb();
  const rows = await db
    .select({ vehicleId: rv.vehicleId, date: sql<string>`to_char(${rv.visitDate}, 'YYYY-MM-DD')`, code: r.code, name: r.name })
    .from(rv)
    .innerJoin(r, eq(r.id, rv.routeId))
    .where(and(inArray(rv.vehicleId, vehicleIds), gte(rv.visitDate, today)))
    .orderBy(asc(rv.visitDate));
  const out = new Map<string, { today: { code: string; name: string } | null; next: { date: string; code: string; name: string } | null }>();
  for (const x of rows) {
    if (!x.vehicleId) continue;
    const cur = out.get(x.vehicleId) ?? { today: null, next: null };
    if (x.date === today && !cur.today) cur.today = { code: x.code, name: x.name };
    else if (x.date > today && !cur.next) cur.next = { date: x.date, code: x.code, name: x.name };
    out.set(x.vehicleId, cur);
  }
  return out;
}

export type TripRow = {
  date: string;
  routes: string | null;
  loads: number;
  loadedQty: number;
  deliveries: number;
  delivered: number;
  failed: number;
  deliveredValue: number;
  sales: number;
  salesValue: number;
  collected: number;
  returnStatus: string | null;
  discrepancies: number;
};

/**
 * The vehicle's trips: every day up to `today` on which it had a route, a loading, a delivery, a
 * POS sale or an end-of-day return — newest first, with that day's totals.
 */
export async function vehicleTrips(vehicleId: string, today: string, limit = 30): Promise<TripRow[]> {
  if (!UUID_RE.test(vehicleId)) return [];
  const db = await getDb();
  const res = await db.execute<Record<string, string | null>>(sql`
    with days as (
      select visit_date as d from route_visits where vehicle_id = ${vehicleId} and visit_date <= ${today}::date
      union select delivery_date from deliveries where vehicle_id = ${vehicleId} and status <> 'cancelled' and delivery_date <= ${today}::date
      union select load_date from stock_transfers where vehicle_id = ${vehicleId} and status = 'posted' and load_date <= ${today}::date
      union select (created_at at time zone 'Asia/Colombo')::date from sales where vehicle_id = ${vehicleId}
      union select return_date from vehicle_returns where vehicle_id = ${vehicleId} and status in ('pending', 'posted')
    )
    select to_char(days.d, 'YYYY-MM-DD') as date,
      (select string_agg(r.code || ' ' || r.name, ', ' order by r.code) from route_visits x join routes r on r.id = x.route_id where x.vehicle_id = ${vehicleId} and x.visit_date = days.d) as routes,
      (select count(*) from stock_transfers s where s.vehicle_id = ${vehicleId} and s.status = 'posted' and s.load_date = days.d) as loads,
      (select coalesce(sum(m.quantity), 0) from vehicle_stock_movements m where m.vehicle_id = ${vehicleId} and m.type = 'load' and (m.created_at at time zone 'Asia/Colombo')::date = days.d) as loaded_qty,
      (select count(*) from deliveries dl where dl.vehicle_id = ${vehicleId} and dl.delivery_date = days.d and dl.status <> 'cancelled') as deliveries,
      (select count(*) from deliveries dl where dl.vehicle_id = ${vehicleId} and dl.delivery_date = days.d and dl.status in ('delivered', 'partially_delivered')) as delivered,
      (select count(*) from deliveries dl where dl.vehicle_id = ${vehicleId} and dl.delivery_date = days.d and dl.status = 'failed') as failed,
      (select coalesce(sum(dl.delivered_value), 0) from deliveries dl where dl.vehicle_id = ${vehicleId} and dl.delivery_date = days.d) as delivered_value,
      (select count(*) from sales sa where sa.vehicle_id = ${vehicleId} and sa.status = 'completed' and (sa.created_at at time zone 'Asia/Colombo')::date = days.d) as sales,
      (select coalesce(sum(sa.total), 0) from sales sa where sa.vehicle_id = ${vehicleId} and sa.status = 'completed' and (sa.created_at at time zone 'Asia/Colombo')::date = days.d) as sales_value,
      (select coalesce(sum(p.amount), 0) from payments p where p.vehicle_id = ${vehicleId} and p.status in ('confirmed', 'pending') and (p.received_at at time zone 'Asia/Colombo')::date = days.d) as collected,
      (select vr.status::text from vehicle_returns vr where vr.vehicle_id = ${vehicleId} and vr.return_date = days.d and vr.status in ('pending', 'posted') order by vr.created_at desc limit 1) as return_status,
      (select count(*) from stock_discrepancies sd join vehicle_returns vr on vr.id = sd.return_id where sd.vehicle_id = ${vehicleId} and vr.return_date = days.d) as discrepancies
    from days
    order by days.d desc
    limit ${limit}`);
  const n = (x: string | null) => Number(x ?? 0);
  return res.rows.map((x) => ({
    date: String(x.date),
    routes: x.routes,
    loads: n(x.loads),
    loadedQty: n(x.loaded_qty),
    deliveries: n(x.deliveries),
    delivered: n(x.delivered),
    failed: n(x.failed),
    deliveredValue: n(x.delivered_value),
    sales: n(x.sales),
    salesValue: n(x.sales_value),
    collected: n(x.collected),
    returnStatus: x.return_status,
    discrepancies: n(x.discrepancies),
  }));
}

/** Routes a vehicle can be given for a day (all routes; the day is added to the route if needed). */
export async function routeChoices() {
  const db = await getDb();
  return db.select({ id: r.id, code: r.code, name: r.name }).from(r).orderBy(asc(r.code), asc(r.name));
}

/** The route this vehicle runs on `date` (if any) — for the daily report header. */
export async function vehicleRouteOn(vehicleId: string, date: string) {
  if (!UUID_RE.test(vehicleId)) return [];
  const db = await getDb();
  return db
    .select({ id: r.id, code: r.code, name: r.name })
    .from(rv)
    .innerJoin(r, eq(r.id, rv.routeId))
    .where(and(eq(rv.vehicleId, vehicleId), sql`${rv.visitDate} = ${date}::date`));
}


/** For the vehicles list: each vehicle's crew leader and head count. */
export async function crewSummaries() {
  const db = await getDb();
  const rows = await db
    .select({
      vehicleId: t.vehicleId,
      members: sql<number>`count(${tm.id})`.mapWith(Number),
      leader: sql<string | null>`max(case when ${tm.role} = 'leader' then ${e.fullName} end)`,
    })
    .from(t)
    .leftJoin(tm, eq(tm.teamId, t.id))
    .leftJoin(e, eq(e.id, tm.employeeId))
    .where(sql`${t.vehicleId} is not null`)
    .groupBy(t.vehicleId);
  return new Map(rows.map((x) => [x.vehicleId!, { members: x.members, leader: x.leader }]));
}
