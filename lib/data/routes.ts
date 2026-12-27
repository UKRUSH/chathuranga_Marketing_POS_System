import "server-only";
import { and, asc, eq, gte, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { col } from "@/lib/db/sql";
import { customerBalanceSql } from "@/lib/payments";
import { monthOf, shiftMonth } from "../route-labels";
import { extendRouteSchedules } from "../route-schedule";
import { todayIso } from "../format";
import { customerSearch } from "./customers";

/**
 * Sales routes (add-on): an ordered round of customers, on dates picked on a calendar
 * (route_visits), each day optionally with the vehicle that runs it. Dates are YYYY-MM-DD text; pass `today` from todayIso().
 * Viewing needs customers.view; changing routes or who is on them needs routes.manage.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const { routes: r, routeVisits: rv, customers: c, areas: a, employees: e, orders: o, users: u, vehicles: v } = schema;

/** The route's first visit on or after `today` ("YYYY-MM-DD"), or null. */
const nextVisitSql = (today: string) =>
  sql<string | null>`(select to_char(min(${col(rv.visitDate)}), 'YYYY-MM-DD') from ${rv} where ${col(rv.routeId)} = ${col(r.id)} and ${col(rv.visitDate)} >= ${today})`;

const splitDates = (v: unknown) => (typeof v === "string" && v ? v.split(",") : []);

const balance = customerBalanceSql(col(c.id));
const lastOrderAt = sql<Date | null>`(select max(${col(o.createdAt)}) from ${o} where ${col(o.customerId)} = ${col(c.id)} and ${col(o.status)} <> 'cancelled')`.mapWith((v) =>
  v ? new Date(v) : null,
);

/** Every route with its team, its upcoming visit dates and how many customers it visits. */
export async function listRoutes(today: string) {
  const db = await getDb();
  await extendRouteSchedules(db, todayIso());
  const schedule = schema.routeSchedules;
  const nextMonth = shiftMonth(monthOf(today), 1) + "-01";
  const onRoute = sql`${col(c.routeId)} = ${col(r.id)}`;
  return db
    .select({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      updatedAt: r.updatedAt,
      monthlyDay: sql<number | null>`(select ${col(schedule.day)} from ${schedule} where ${col(schedule.routeId)} = ${col(r.id)}
        and ${col(schedule.generatedThrough)} is not null order by ${col(schedule.month)} desc limit 1)`,
      nextMonthOverride: sql<string | null>`(select to_char(coalesce(${col(schedule.visitDate)}, ${col(schedule.month)} + (${col(schedule.day)} - 1)), 'YYYY-MM-DD') from ${schedule} where ${col(schedule.routeId)} = ${col(r.id)}
        and ${col(schedule.month)} = ${nextMonth} and not ${col(schedule.permanent)})`,
      nextVisit: nextVisitSql(today),
      /** Registration number of the vehicle booked for the next visit, if any. */
      vehicleId: r.vehicleId,
      /** Visit days from today on that have no vehicle. */
      daysWithoutVehicle: sql<number>`(select count(*) from ${rv} where ${col(rv.routeId)} = ${col(r.id)} and ${col(rv.visitDate)} >= ${today} and ${col(rv.vehicleId)} is null)`.mapWith(Number),
      nextVehicle: sql<string | null>`(select ${col(v.registrationNo)} from ${rv} left join ${v} on ${col(v.id)} = ${col(rv.vehicleId)} where ${col(rv.routeId)} = ${col(r.id)} and ${col(rv.visitDate)} >= ${today} order by ${col(rv.visitDate)} limit 1)`,
      /** Today and later, oldest first — what the edit form can change. */
      // coalesce: drizzle skips mapWith for NULL, and a route with no upcoming visits aggregates to NULL.
      upcoming: sql<string[]>`(select coalesce(string_agg(to_char(${col(rv.visitDate)}, 'YYYY-MM-DD'), ',' order by ${col(rv.visitDate)}), '') from ${rv} where ${col(rv.routeId)} = ${col(r.id)} and ${col(rv.visitDate)} >= ${today})`.mapWith(splitDates),
      customerCount: sql<number>`(select count(*) from ${c} where ${onRoute})`.mapWith(Number),
      activeCount: sql<number>`(select count(*) from ${c} where ${onRoute} and ${col(c.isActive)})`.mapWith(Number),
      wholesaleCount: sql<number>`(select count(*) from ${c} where ${onRoute} and ${col(c.type)} = 'wholesale')`.mapWith(Number),
      /** What the route's customers owe in total (only shown to roles that see money). */
      owing: sql<number>`(select coalesce(sum(greatest(${balance}, 0)), 0) from ${c} where ${onRoute})`.mapWith(Number),
    })
    .from(r)
    .orderBy(asc(r.code), asc(r.name));
}

/** The next free route number to suggest: one more than the highest RT-### in use. */
export async function nextRouteCode() {
  const db = await getDb();
  const [row] = await db
    .select({ n: sql<number>`coalesce(max((substring(${r.code} from '^RT-([0-9]+)$'))::int), 0) + 1`.mapWith(Number) })
    .from(r);
  return `RT-${String(row.n).padStart(3, "0")}`;
}

export type RouteListItem = Awaited<ReturnType<typeof listRoutes>>[number];

/** Active customers on a route vs. not on any. */
export async function routeCoverage() {
  const db = await getDb();
  const [row] = await db
    .select({
      onRoute: sql<number>`count(*) filter (where ${c.routeId} is not null)`.mapWith(Number),
      noRoute: sql<number>`count(*) filter (where ${c.routeId} is null)`.mapWith(Number),
    })
    .from(c)
    .where(eq(c.isActive, true));
  return row;
}

/** Choices for the customer form and filters. */
export async function routeOptions(today: string) {
  const db = await getDb();
  await extendRouteSchedules(db, todayIso());
  const rows = await db.select({ id: r.id, code: r.code, name: r.name, nextVisit: nextVisitSql(today) }).from(r).orderBy(asc(r.code), asc(r.name));
  return rows.map((x) => ({ id: x.id, label: `${x.code} · ${x.name}`, nextVisit: x.nextVisit }));
}

/** Every visit date of one route, oldest first. */
export async function routeVisitDates(routeId: string): Promise<string[]> {
  if (!UUID_RE.test(routeId)) return [];
  const db = await getDb();
  const rows = await db
    .select({ date: sql<string>`to_char(${rv.visitDate}, 'YYYY-MM-DD')` })
    .from(rv)
    .where(eq(rv.routeId, routeId))
    .orderBy(asc(rv.visitDate));
  return rows.map((x) => x.date);
}

/** Which routes run on each day between `from` and `to` (inclusive), for the routes calendar. */
export async function routeVisitsBetween(from: string, to: string) {
  const db = await getDb();
  await extendRouteSchedules(db, todayIso());
  return db
    .select({
      date: sql<string>`to_char(${rv.visitDate}, 'YYYY-MM-DD')`,
      routeId: r.id,
      code: r.code,
      name: r.name,
      vehicleId: rv.vehicleId,
      registrationNo: v.registrationNo,
    })
    .from(rv)
    .innerJoin(r, eq(r.id, rv.routeId))
    .leftJoin(v, eq(v.id, rv.vehicleId))
    .where(and(sql`${rv.visitDate} >= ${from}`, sql`${rv.visitDate} <= ${to}`))
    .orderBy(asc(rv.visitDate), asc(r.name));
}

/** Vehicles a route day can be given: active ones, plus any already booked (shown even if retired). */
export async function routeVehicleOptions() {
  const db = await getDb();
  return db
    .select({ id: v.id, registrationNo: v.registrationNo, type: v.type, status: v.status, isActive: v.isActive })
    .from(v)
    .where(or(eq(v.isActive, true), sql`exists (select 1 from ${rv} where ${col(rv.vehicleId)} = ${col(v.id)})`))
    .orderBy(asc(v.registrationNo));
}

export type RouteVehicleOption = Awaited<ReturnType<typeof routeVehicleOptions>>[number];

/** This route's visits from `today` on, with the vehicle booked for each. */
export async function routeVisitVehicles(routeId: string, today: string) {
  if (!UUID_RE.test(routeId)) return [];
  const db = await getDb();
  return db
    .select({ date: sql<string>`to_char(${rv.visitDate}, 'YYYY-MM-DD')`, vehicleId: rv.vehicleId })
    .from(rv)
    .where(and(eq(rv.routeId, routeId), gte(rv.visitDate, today)))
    .orderBy(asc(rv.visitDate));
}

/** Which vehicle is on which route, for the given days (to warn before double-booking). */
export async function vehicleBookings(dates: string[]) {
  if (!dates.length) return [];
  const db = await getDb();
  return db
    .select({ date: sql<string>`to_char(${rv.visitDate}, 'YYYY-MM-DD')`, vehicleId: sql<string>`${rv.vehicleId}`, routeId: r.id, code: r.code, name: r.name })
    .from(rv)
    .innerJoin(r, eq(r.id, rv.routeId))
    .where(and(inArray(rv.visitDate, dates), sql`${rv.vehicleId} is not null`));
}

export async function getRoute(id: string) {
  if (!UUID_RE.test(id)) return null;
  const db = await getDb();
  const [row] = await db
    .select({
      route: r,
      createdByName: sql<string | null>`(select ${col(e.fullName)} from ${u} join ${e} on ${col(e.id)} = ${col(u.employeeId)} where ${col(u.id)} = ${col(r.createdById)})`,
    })
    .from(r)
    .where(eq(r.id, id));
  return row ?? null;
}

/** The route's customers in visiting order. */
export async function routeStops(routeId: string) {
  const db = await getDb();
  return db
    .select({
      id: c.id,
      code: c.code,
      name: c.name,
      businessName: c.businessName,
      phone: c.phone,
      address: c.address,
      areaName: a.name,
      type: c.type,
      isActive: c.isActive,
      creditLimit: c.creditLimit,
      routeStop: c.routeStop,
      balance,
      lastOrderAt,
    })
    .from(c)
    .leftJoin(a, eq(a.id, c.areaId))
    .where(eq(c.routeId, routeId))
    .orderBy(sql`${c.routeStop} asc nulls last`, asc(c.name));
}

export type RouteStop = Awaited<ReturnType<typeof routeStops>>[number];

export type AssignableCustomer = {
  id: string;
  code: string;
  name: string;
  businessName: string | null;
  phone: string;
  address: string | null;
  areaName: string | null;
  isActive: boolean;
  routeId: string | null;
  routeName: string | null;
  routeCode: string | null;
};

/**
 * Customers that could be put on this route: everyone not already on it. With no search text,
 * active customers that are on no route yet (the usual job), grouped by area.
 */
export async function assignableCustomers(routeId: string, q: string, limit = 40): Promise<AssignableCustomer[]> {
  if (!UUID_RE.test(routeId)) return [];
  const db = await getDb();
  const other = schema.routes;
  const where: SQL[] = [or(isNull(c.routeId), ne(c.routeId, routeId))!];
  if (q) where.push(customerSearch(q));
  else where.push(isNull(c.routeId), eq(c.isActive, true));
  return db
    .select({
      id: c.id,
      code: c.code,
      name: c.name,
      businessName: c.businessName,
      phone: c.phone,
      address: c.address,
      areaName: a.name,
      isActive: c.isActive,
      routeId: c.routeId,
      routeName: other.name,
      routeCode: other.code,
    })
    .from(c)
    .leftJoin(a, eq(a.id, c.areaId))
    .leftJoin(other, eq(other.id, c.routeId))
    .where(and(...where))
    .orderBy(sql`${c.isActive} desc`, sql`${a.name} asc nulls last`, asc(c.name))
    .limit(limit);
}

/** The route a customer is on, for their profile. */
export async function customerRoute(customerId: string, today: string) {
  if (!UUID_RE.test(customerId)) return null;
  const db = await getDb();
  const [row] = await db
    .select({
      id: r.id,
      code: r.code,
      name: r.name,
      nextVisit: nextVisitSql(today),
      stop: c.routeStop,
      stops: sql<number>`(select count(*) from ${c} as rc where rc.route_id = ${r.id})`.mapWith(Number),
    })
    .from(c)
    .innerJoin(r, eq(r.id, c.routeId))
    .where(eq(c.id, customerId));
  return row ?? null;
}

export type RouteAssignDay = { date: string; vehicleId: string | null; registrationNo: string | null; teamId: string | null; teamName: string | null };
export type RouteAssignOption = { id: string; code: string; name: string; days: RouteAssignDay[] };

/**
 * Routes an order can be sent with: each route's visit days from `today` on (up to `perRoute`),
 * with the vehicle booked that day and the delivery team that vehicle belongs to.
 */
export async function routeAssignOptions(today: string, perRoute = 21): Promise<RouteAssignOption[]> {
  const db = await getDb();
  await extendRouteSchedules(db, todayIso());
  const t = schema.teams;
  const [routes, visits] = await Promise.all([
    db.select({ id: r.id, code: r.code, name: r.name }).from(r).orderBy(asc(r.code), asc(r.name)),
    db
      .select({
        routeId: rv.routeId,
        date: sql<string>`to_char(${rv.visitDate}, 'YYYY-MM-DD')`,
        vehicleId: rv.vehicleId,
        registrationNo: v.registrationNo,
        teamId: t.id,
        teamName: t.name,
      })
      .from(rv)
      .leftJoin(v, eq(v.id, rv.vehicleId))
      .leftJoin(t, and(eq(t.vehicleId, rv.vehicleId), eq(t.isActive, true)))
      .where(gte(rv.visitDate, today))
      .orderBy(asc(rv.visitDate)),
  ]);
  const byRoute = new Map<string, RouteAssignDay[]>();
  for (const x of visits) {
    const list = byRoute.get(x.routeId) ?? [];
    if (list.length < perRoute) list.push({ date: x.date, vehicleId: x.vehicleId, registrationNo: x.registrationNo, teamId: x.teamId, teamName: x.teamName });
    byRoute.set(x.routeId, list);
  }
  return routes.map((x) => ({ ...x, days: byRoute.get(x.id) ?? [] }));
}

/** The delivery team that runs a route on a day: the team of the vehicle booked for that visit. */
export async function routeDayTeam(routeId: string, date: string) {
  if (!UUID_RE.test(routeId)) return null;
  const db = await getDb();
  const t = schema.teams;
  const [row] = await db
    .select({ code: r.code, name: r.name, hasVisit: sql<boolean>`${rv.routeId} is not null`, vehicleId: rv.vehicleId, registrationNo: v.registrationNo, teamId: t.id, teamName: t.name })
    .from(r)
    .leftJoin(rv, and(eq(rv.routeId, r.id), eq(rv.visitDate, date)))
    .leftJoin(v, eq(v.id, rv.vehicleId))
    .leftJoin(t, and(eq(t.vehicleId, rv.vehicleId), eq(t.isActive, true)))
    .where(eq(r.id, routeId));
  return row ?? null;
}
