import "server-only";
import { orderMoneyColumns,docMoney } from "@/lib/payments";
import { and, asc, count, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm";
import type { CurrentUser, UserScope } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getDb, schema, type Database, type Transaction } from "@/lib/db";
import type { DeliveryStatus, VehicleStatus } from "@/lib/db/schema";
import { ACTIVE_DELIVERY_STATUSES } from "@/lib/delivery-labels";
import { addDaysIso, todayIso } from "@/lib/format";
import { dayTeamOf } from "@/lib/day-crew";
import { normalizePhone } from "@/lib/phone";
import { likePattern } from "./search";

export const DELIVERY_PAGE_SIZE = 25;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const {
  vehicles: v,
  teams: t,
  teamMembers: tm,
  teamAreas: ta,
  deliveries: d,
  deliveryItems: di,
  orders: o,
  orderItems: oi,
  customers: c,
  areas: a,
  employees: e,
  users: u,
} = schema;

/* ------------------------------------------------------------------ */
/* Scope: who sees which team's work                                   */
/* ------------------------------------------------------------------ */

/**
 * Team Leaders and Sales Reps (they can update deliveries but not manage them) only see their
 * own team's deliveries and orders. Office, Admin and Inventory see every team.
 */
export function isTeamScoped(user: UserScope): boolean {
  return can(user.role, "delivery.update") && !can(user.role, "delivery.manage");
}

/** The id of the user's team as a sub-select (null when they are in no team). */
export function myTeamIdSql(user: UserScope): SQL {
  // Today's day crew (route day sheet) first, else the regular crew.
  return sql`coalesce(
    (select dt.id from vehicle_day_crew dc join ${t} dt on dt.vehicle_id = dc.vehicle_id
      where dc.employee_id = ${user.employeeId} and dc.work_date = (now() at time zone 'Asia/Colombo')::date limit 1),
    (select ${tm.teamId} from ${tm} where ${tm.employeeId} = ${user.employeeId}))`;
}

/** Restricts a query on `deliveries` to what the user may see. */
function deliveryScope(user: UserScope): SQL | undefined {
  return isTeamScoped(user) ? sql`${d.teamId} = ${myTeamIdSql(user)}` : undefined;
}

/** Pass `conn` when calling inside a transaction (the local database has a single connection). */
export async function getMyTeam(user: CurrentUser, conn?: Database | Transaction) {
  return teamOnDay(user.employeeId, todayIso(), conn);
}

/** The team someone works with on `date` (the cached dashboard read passes the date as its key). */
export async function teamOnDay(employeeId: string, date: string, conn?: Database | Transaction) {
  const db = conn ?? (await getDb());
  // On a day they are in a vehicle's day crew (set on the route's day sheet), they work with that vehicle's team.
  const day = await dayTeamOf(db, employeeId, date);
  if (day) return day;
  const [row] = await db
    .select({ teamId: tm.teamId, role: tm.role, teamName: t.name, isActive: t.isActive })
    .from(tm)
    .innerJoin(t, eq(t.id, tm.teamId))
    .where(eq(tm.employeeId, employeeId));
  return row ?? null;
}

/** May this user record outcomes for deliveries of `teamId`? */
export async function canWorkOnTeam(user: CurrentUser, teamId: string, conn?: Database | Transaction): Promise<boolean> {
  if (can(user.role, "delivery.manage")) return true;
  if (!can(user.role, "delivery.update")) return false;
  const mine = await getMyTeam(user, conn);
  return mine?.teamId === teamId;
}

/* ------------------------------------------------------------------ */
/* Vehicles                                                            */
/* ------------------------------------------------------------------ */

const vehicleTeam = {
  teamId: t.id,
  teamName: t.name,
  teamActive: t.isActive,
};

export async function listVehicles(f: { q?: string; status?: string }) {
  const db = await getDb();
  const where: SQL[] = [];
  if (f.q) where.push(or(ilike(v.registrationNo, likePattern(f.q)), ilike(v.makeModel, likePattern(f.q)))!);
  if (f.status === "inactive") where.push(eq(v.isActive, false));
  else {
    if (f.status !== "all") where.push(eq(v.isActive, true));
    if (f.status && (schema.vehicleStatus.enumValues as readonly string[]).includes(f.status)) where.push(eq(v.status, f.status as VehicleStatus));
  }
  return db
    .select({
      vehicle: v,
      ...vehicleTeam,
      activeDeliveries: sql<number>`(select count(*) from ${d} where ${d.vehicleId} = ${v.id} and ${d.status} in ('assigned','out_for_delivery'))`.mapWith(Number),
      /** Products currently on board (vehicle stock with something on hand). */
      stockLines: sql<number>`(select count(*) from ${schema.vehicleStock} where ${schema.vehicleStock.vehicleId} = ${v.id} and ${schema.vehicleStock.onHand} > 0)`.mapWith(Number),
      /** Deliveries completed with this vehicle in the last 30 days. */
      trips30: sql<number>`(select count(*) from ${d} where ${d.vehicleId} = ${v.id} and ${d.status} in ('delivered','partially_delivered') and ${d.deliveryDate} >= (now() at time zone 'Asia/Colombo')::date - 29)`.mapWith(Number),
    })
    .from(v)
    .leftJoin(t, eq(t.vehicleId, v.id))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(v.isActive), asc(v.registrationNo));
}

export async function getVehicle(id: string) {
  if (!UUID_RE.test(id)) return null;
  const db = await getDb();
  const [row] = await db.select({ vehicle: v, ...vehicleTeam }).from(v).leftJoin(t, eq(t.vehicleId, v.id)).where(eq(v.id, id));
  if (!row) return null;
  const [stats] = await db
    .select({
      completed: sql<number>`count(*) filter (where ${d.status} in ('delivered','partially_delivered'))`.mapWith(Number),
      failed: sql<number>`count(*) filter (where ${d.status} = 'failed')`.mapWith(Number),
      active: sql<number>`count(*) filter (where ${d.status} in ('assigned','out_for_delivery'))`.mapWith(Number),
      value: sql<number>`coalesce(sum(${d.deliveredValue}), 0)`.mapWith(Number),
      lastRunAt: sql<Date | null>`max(${d.dispatchedAt})`.mapWith((x) => (x ? new Date(x) : null)),
    })
    .from(d)
    .where(eq(d.vehicleId, id));
  return { ...row, stats };
}

/** Active vehicles that are free, plus the one the team already has. */
export async function vehicleOptions(teamId?: string | null) {
  const db = await getDb();
  const rows = await db
    .select({ id: v.id, registrationNo: v.registrationNo, type: v.type, status: v.status, teamId: t.id, teamName: t.name })
    .from(v)
    .leftJoin(t, eq(t.vehicleId, v.id))
    .where(eq(v.isActive, true))
    .orderBy(asc(v.registrationNo));
  return rows.filter((r) => !r.teamId || r.teamId === teamId);
}

/* ------------------------------------------------------------------ */
/* Teams                                                               */
/* ------------------------------------------------------------------ */

const leaderName = sql<string | null>`(select ${e.fullName} from ${tm} join ${e} on ${e.id} = ${tm.employeeId} where ${tm.teamId} = ${t.id} and ${tm.role} = 'leader')`;
const memberCount = sql<number>`(select count(*) from ${tm} where ${tm.teamId} = ${t.id})`.mapWith(Number);
const areaNames = sql<string | null>`(select string_agg(${a.name}, ', ' order by ${a.name}) from ${ta} join ${a} on ${a.id} = ${ta.areaId} where ${ta.teamId} = ${t.id})`;

/** Completed / failed counts and delivered value per team since `from` (by delivery date). */
function performanceColumns(from: string) {
  const inRange = sql`${d.teamId} = ${t.id} and ${d.deliveryDate} >= ${from}`;
  return {
    completed: sql<number>`(select count(*) from ${d} where ${inRange} and ${d.status} in ('delivered','partially_delivered'))`.mapWith(Number),
    failed: sql<number>`(select count(*) from ${d} where ${inRange} and ${d.status} = 'failed')`.mapWith(Number),
    deliveredValue: sql<number>`(select coalesce(sum(${d.deliveredValue}), 0) from ${d} where ${inRange})`.mapWith(Number),
  };
}

export async function listTeams(user: CurrentUser, opts: { today: string; status?: string }) {
  const db = await getDb();
  const where: SQL[] = [];
  if (isTeamScoped(user)) where.push(sql`${t.id} = ${myTeamIdSql(user)}`);
  if (opts.status === "inactive") where.push(eq(t.isActive, false));
  else if (opts.status !== "all") where.push(eq(t.isActive, true));
  return db
    .select({
      team: t,
      leaderName,
      memberCount,
      areaNames,
      vehicleId: v.id,
      registrationNo: v.registrationNo,
      vehicleStatus: v.status,
      vehicleType: v.type,
      insuranceExpiry: v.insuranceExpiry,
      licenceExpiry: v.licenceExpiry,
      today: sql<number>`(select count(*) from ${d} where ${d.teamId} = ${t.id} and ${d.deliveryDate} = ${opts.today} and ${d.status} <> 'cancelled')`.mapWith(Number),
      todayDone: sql<number>`(select count(*) from ${d} where ${d.teamId} = ${t.id} and ${d.deliveryDate} = ${opts.today} and ${d.status} in ('delivered','partially_delivered'))`.mapWith(Number),
      todayFailed: sql<number>`(select count(*) from ${d} where ${d.teamId} = ${t.id} and ${d.deliveryDate} = ${opts.today} and ${d.status} = 'failed')`.mapWith(Number),
      todayOnRoad: sql<number>`(select count(*) from ${d} where ${d.teamId} = ${t.id} and ${d.deliveryDate} = ${opts.today} and ${d.status} = 'out_for_delivery')`.mapWith(Number),
      todayOpen: sql<number>`(select count(*) from ${d} where ${d.teamId} = ${t.id} and ${d.deliveryDate} <= ${opts.today} and ${d.status} in ('assigned','out_for_delivery'))`.mapWith(Number),
      ...performanceColumns(addDaysIso(opts.today, -29)),
    })
    .from(t)
    .leftJoin(v, eq(v.id, t.vehicleId))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(t.isActive), asc(t.name));
}

export async function getTeam(id: string, user: CurrentUser, today: string) {
  if (!UUID_RE.test(id)) return null;
  const db = await getDb();
  const scope = isTeamScoped(user) ? sql`${t.id} = ${myTeamIdSql(user)}` : undefined;
  const from = addDaysIso(today, -29);
  const [row] = await db
    .select({ team: t, vehicle: v, ...performanceColumns(from) })
    .from(t)
    .leftJoin(v, eq(v.id, t.vehicleId))
    .where(and(eq(t.id, id), scope));
  if (!row) return null;

  const [members, areas, memberStats] = await Promise.all([
    db
      .select({
        employeeId: e.id,
        fullName: e.fullName,
        code: e.code,
        phone: e.phone,
        designation: e.designation,
        status: e.status,
        role: tm.role,
        joinedAt: tm.joinedAt,
        userRole: u.role,
        userActive: u.isActive,
        userId: u.id,
      })
      .from(tm)
      .innerJoin(e, eq(e.id, tm.employeeId))
      .leftJoin(u, eq(u.employeeId, e.id))
      .where(eq(tm.teamId, id))
      .orderBy(sql`${tm.role} = 'leader' desc`, asc(e.fullName)),
    db.select({ id: a.id, name: a.name, isActive: a.isActive }).from(ta).innerJoin(a, eq(a.id, ta.areaId)).where(eq(ta.teamId, id)).orderBy(asc(a.name)),
    // Base employee performance: outcomes each person recorded for this team (last 30 days).
    db
      .select({
        userId: d.completedById,
        completed: sql<number>`count(*) filter (where ${d.status} in ('delivered','partially_delivered'))`.mapWith(Number),
        failed: sql<number>`count(*) filter (where ${d.status} = 'failed')`.mapWith(Number),
        value: sql<number>`coalesce(sum(${d.deliveredValue}), 0)`.mapWith(Number),
      })
      .from(d)
      .where(and(eq(d.teamId, id), gte(d.deliveryDate, from), sql`${d.completedById} is not null`))
      .groupBy(d.completedById),
  ]);
  return { ...row, members, areas, memberStats };
}

/** Everything the team form needs: employees (with their current team), vehicles, areas. */
export async function teamFormOptions(teamId?: string | null) {
  const db = await getDb();
  const [employees, vehicles, areas] = await Promise.all([
    db
      .select({
        id: e.id,
        fullName: e.fullName,
        code: e.code,
        designation: e.designation,
        status: e.status,
        userRole: u.role,
        teamId: tm.teamId,
        teamName: t.name,
      })
      .from(e)
      .leftJoin(u, eq(u.employeeId, e.id))
      .leftJoin(tm, eq(tm.employeeId, e.id))
      .leftJoin(t, eq(t.id, tm.teamId))
      .where(or(eq(e.status, "active"), teamId ? eq(tm.teamId, teamId) : undefined))
      .orderBy(asc(e.fullName)),
    vehicleOptions(teamId),
    db.select({ id: a.id, name: a.name, isActive: a.isActive }).from(a).orderBy(asc(a.name)),
  ]);
  return { employees: employees.map((x) => ({ ...x, otherTeam: x.teamId && x.teamId !== teamId ? x.teamName : null })), vehicles, areas };
}

/** Active teams for assignment pickers, with the areas they cover. */
export async function teamOptions() {
  const db = await getDb();
  const [teams, coverage] = await Promise.all([
    db
      .select({ id: t.id, name: t.name, leaderName, registrationNo: v.registrationNo, vehicleStatus: v.status })
      .from(t)
      .leftJoin(v, eq(v.id, t.vehicleId))
      .where(eq(t.isActive, true))
      .orderBy(asc(t.name)),
    db.select({ teamId: ta.teamId, areaId: ta.areaId }).from(ta),
  ]);
  return teams.map((x) => ({ ...x, areaIds: coverage.filter((cv) => cv.teamId === x.id).map((cv) => cv.areaId) }));
}

export type TeamOption = Awaited<ReturnType<typeof teamOptions>>[number];

/* ------------------------------------------------------------------ */
/* Deliveries                                                          */
/* ------------------------------------------------------------------ */

export type DeliveryFilters = { status?: string; q?: string; teamId?: string; vehicleId?: string; from?: string; to?: string; page: number; pageSize?: number };

function deliveryWhere(f: DeliveryFilters, user: CurrentUser): SQL | undefined {
  const where: SQL[] = [];
  const scope = deliveryScope(user);
  if (scope) where.push(scope);
  if (f.status === "active") where.push(inArray(d.status, ACTIVE_DELIVERY_STATUSES));
  else if (f.status && (schema.deliveryStatus.enumValues as readonly string[]).includes(f.status)) where.push(eq(d.status, f.status as DeliveryStatus));
  if (f.teamId && UUID_RE.test(f.teamId)) where.push(eq(d.teamId, f.teamId));
  if (f.vehicleId && UUID_RE.test(f.vehicleId)) where.push(eq(d.vehicleId, f.vehicleId));
  if (f.from && DATE_RE.test(f.from)) where.push(gte(d.deliveryDate, f.from));
  if (f.to && DATE_RE.test(f.to)) where.push(lte(d.deliveryDate, f.to));
  if (f.q) {
    const pattern = likePattern(f.q);
    const digits = normalizePhone(f.q);
    const conditions: SQL[] = [ilike(d.number, pattern), ilike(o.number, pattern), ilike(c.name, pattern), ilike(c.businessName, pattern)];
    if (/\d{3,}/.test(digits)) conditions.push(ilike(o.contactPhone, likePattern(digits)));
    where.push(or(...conditions)!);
  }
  return where.length ? and(...where) : undefined;
}

const deliveryRowColumns = {
  id: d.id,
  number: d.number,
  status: d.status,
  deliveryDate: d.deliveryDate,
  deliveredValue: d.deliveredValue,
  collectedAmount: d.collectedAmount,
  completedAt: d.completedAt,
  failureReason: d.failureReason,
  orderId: o.id,
  orderNumber: o.number,
  orderTotal: o.total,
  deliveryAddress: o.deliveryAddress,
  contactPhone: o.contactPhone,
  customerName: c.name,
  businessName: c.businessName,
  areaName: a.name,
  teamId: t.id,
  teamName: t.name,
  items: sql<number>`(select count(*) from ${di} where ${di.deliveryId} = ${d.id})`.mapWith(Number),
};

export async function listDeliveries(f: DeliveryFilters, user: CurrentUser) {
  const db = await getDb();
  const where = deliveryWhere(f, user);
  const base = () =>
    db
      .select(deliveryRowColumns)
      .from(d)
      .innerJoin(o, eq(o.id, d.orderId))
      .innerJoin(c, eq(c.id, o.customerId))
      .innerJoin(t, eq(t.id, d.teamId))
      .leftJoin(a, eq(a.id, o.areaId));
  const [rows, [{ total }]] = await Promise.all([
    base()
      .where(where)
      .orderBy(desc(d.deliveryDate), desc(d.createdAt))
      .limit(f.pageSize ?? DELIVERY_PAGE_SIZE)
      .offset((f.page - 1) * (f.pageSize ?? DELIVERY_PAGE_SIZE)),
    db.select({ total: count() }).from(d).innerJoin(o, eq(o.id, d.orderId)).innerJoin(c, eq(c.id, o.customerId)).where(where),
  ]);
  return { rows, total };
}

export type DeliveryRow = Awaited<ReturnType<typeof listDeliveries>>["rows"][number];

export async function deliveryStatusCounts(user: CurrentUser): Promise<Record<string, number>> {
  const db = await getDb();
  const rows = await db.select({ status: d.status, n: count() }).from(d).where(deliveryScope(user)).groupBy(d.status);
  const result: Record<string, number> = {};
  for (const r of rows) result[r.status] = r.n;
  result.active = ACTIVE_DELIVERY_STATUSES.reduce((s, k) => s + (result[k] ?? 0), 0);
  return result;
}

/**
 * Deliveries-page summary (respecting the user's scope). `today` is the Colombo day (YYYY-MM-DD).
 * "Done" = delivered or partly delivered; the success rate covers the last 30 days.
 */
export async function deliverySummary(user: CurrentUser, today: string) {
  const db = await getDb();
  const done = sql`${d.status} in ('delivered','partially_delivered')`;
  const active = sql`${d.status} in ('assigned','out_for_delivery')`;
  const since = addDaysIso(today, -29);
  const [row] = await db
    .select({
      active: sql<number>`count(*) filter (where ${active})`.mapWith(Number),
      onTheRoad: sql<number>`count(*) filter (where ${d.status} = 'out_for_delivery')`.mapWith(Number),
      overdue: sql<number>`count(*) filter (where ${active} and ${d.deliveryDate} < ${today})`.mapWith(Number),
      todayTotal: sql<number>`count(*) filter (where ${d.deliveryDate} = ${today} and ${d.status} <> 'cancelled')`.mapWith(Number),
      todayDone: sql<number>`count(*) filter (where ${d.deliveryDate} = ${today} and ${done})`.mapWith(Number),
      todayValue: sql<number>`coalesce(sum(${d.deliveredValue}) filter (where ${d.deliveryDate} = ${today} and ${done}), 0)`.mapWith(Number),
      monthDone: sql<number>`count(*) filter (where ${d.deliveryDate} >= ${since} and ${done})`.mapWith(Number),
      monthFailed: sql<number>`count(*) filter (where ${d.deliveryDate} >= ${since} and ${d.status} = 'failed')`.mapWith(Number),
    })
    .from(d)
    .where(deliveryScope(user));
  return row;
}

/** Today's run per team: how many deliveries, done, failed, on the road, and value handed over. */
export async function teamProgressToday(user: CurrentUser, today: string) {
  const db = await getDb();
  return db
    .select({
      teamId: t.id,
      teamName: t.name,
      total: count(),
      done: sql<number>`count(*) filter (where ${d.status} in ('delivered','partially_delivered'))`.mapWith(Number),
      failed: sql<number>`count(*) filter (where ${d.status} = 'failed')`.mapWith(Number),
      onTheRoad: sql<number>`count(*) filter (where ${d.status} = 'out_for_delivery')`.mapWith(Number),
      value: sql<number>`coalesce(sum(${d.deliveredValue}), 0)`.mapWith(Number),
    })
    .from(d)
    .innerJoin(t, eq(t.id, d.teamId))
    .where(and(eq(d.deliveryDate, today), sql`${d.status} <> 'cancelled'`, deliveryScope(user)))
    .groupBy(t.id, t.name)
    .orderBy(asc(t.name));
}

export async function getDelivery(id: string, user: CurrentUser) {
  if (!UUID_RE.test(id)) return null;
  const db = await getDb();
  const [row] = await db
    .select({ delivery: d, order: o, customer: c, areaName: a.name, team: t, vehicle: v })
    .from(d)
    .innerJoin(o, eq(o.id, d.orderId))
    .innerJoin(c, eq(c.id, o.customerId))
    .innerJoin(t, eq(t.id, d.teamId))
    .leftJoin(a, eq(a.id, o.areaId))
    .leftJoin(v, eq(v.id, d.vehicleId))
    .where(and(eq(d.id, id), deliveryScope(user)));
  if (!row) return null;
  const items = await db
    .select({
      item: di,
      sku: schema.products.sku,
      unitPrice: oi.unitPrice,
      orderQuantity: oi.quantity,
      lineTotal: oi.lineTotal,
    })
    .from(di)
    .innerJoin(schema.products, eq(schema.products.id, di.productId))
    .leftJoin(oi, eq(oi.id, di.orderItemId))
    .where(eq(di.deliveryId, id))
    .orderBy(asc(di.productName));
  const m=schema.monthlyOrders;
  const [parent]=await db.select({number:o.number,total:o.total,months:o.peopleCount,...orderMoneyColumns()})
    .from(m).innerJoin(o,eq(m.parentId,o.id)).where(and(eq(m.childId,row.order.id),eq(o.customerId,row.order.customerId)));
  const plan=parent && row.order.total===0 ? {number:parent.number,total:parent.total,months:parent.months,due:Math.max(0,docMoney(parent).due)} : null;
  // Paid ahead on this order (a monthly plan paid before delivery): comes off what the rep collects.
  const [own] = plan ? [] : await db.select(orderMoneyColumns()).from(o).where(eq(o.id, row.order.id));
  const paidAhead = own ? Math.max(0, Math.round(-docMoney(own).due * 100) / 100) : 0;
  // Later shipments carry no separate charge. Show the original agreement on every trip.
  const orderTotal = plan?.total ?? row.order.total;
  const months = plan?.months ?? row.order.peopleCount;
  const pricing = { orderTotal, months, packagePrice: Math.round(orderTotal * 100 / months) / 100 };
  return { ...row, items, plan, paidAhead, pricing };
}

/** Every delivery attempt for an order (newest first). Scope is applied by the order query. */
export async function orderDeliveries(orderId: string) {
  const db = await getDb();
  return db
    .select({
      id: d.id,
      number: d.number,
      status: d.status,
      deliveryDate: d.deliveryDate,
      teamId: t.id,
      teamName: t.name,
      registrationNo: v.registrationNo,
      receiverName: d.receiverName,
      failureReason: d.failureReason,
      note: d.note,
      completedAt: d.completedAt,
      completedByName: d.completedByName,
      deliveredValue: d.deliveredValue,
      assignedByName: d.assignedByName,
      assignedAt: d.assignedAt,
      onVehicle: d.onVehicle,
    })
    .from(d)
    .innerJoin(t, eq(t.id, d.teamId))
    .leftJoin(v, eq(v.id, d.vehicleId))
    .where(eq(d.orderId, orderId))
    .orderBy(desc(d.createdAt));
}

/** Confirmed (and previously failed) orders waiting for a team, due on or before `date`. */
export async function assignableOrders(f: { date: string; areaId?: string }) {
  const db = await getDb();
  const where: SQL[] = [inArray(o.status, ["confirmed", "failed"]), lte(o.deliveryDate, f.date)];
  if (f.areaId === "none") where.push(sql`${o.areaId} is null`);
  else if (f.areaId && UUID_RE.test(f.areaId)) where.push(eq(o.areaId, f.areaId));
  return db
    .select({
      id: o.id,
      number: o.number,
      status: o.status,
      deliveryDate: o.deliveryDate,
      total: o.total,
      deliveryAddress: o.deliveryAddress,
      areaId: o.areaId,
      areaName: a.name,
      customerName: c.name,
      businessName: c.businessName,
      phone: o.contactPhone,
      items: sql<number>`(select count(*) from ${oi} where ${oi.orderId} = ${o.id})`.mapWith(Number),
      /** Lines still waiting for stock (a confirmed order can't be assigned until this is 0). */
      shortLines: sql<number>`(case when ${o.status} = 'confirmed' then (select count(*) from ${oi} where ${oi.orderId} = ${o.id} and ${oi.quantity} > ${oi.reservedQuantity}) else 0 end)`.mapWith(Number),
      lastFailure: sql<string | null>`(select ${d.failureReason} from ${d} where ${d.orderId} = ${o.id} and ${d.status} = 'failed' order by ${d.completedAt} desc limit 1)`,
    })
    .from(o)
    .innerJoin(c, eq(c.id, o.customerId))
    .leftJoin(a, eq(a.id, o.areaId))
    .where(and(...where))
    .orderBy(asc(a.name), asc(o.deliveryDate), asc(o.number))
    .limit(300);
}

export type AssignableOrder = Awaited<ReturnType<typeof assignableOrders>>[number];

/**
 * A team's run for a day: its open deliveries due that day or earlier (overdue ones stay on the
 * list until they are completed) plus everything it finished that day.
 */
export async function teamRun(teamId: string, date: string) {
  const db = await getDb();
  const [team] = await db
    .select({ team: t, vehicle: v, leaderName })
    .from(t)
    .leftJoin(v, eq(v.id, t.vehicleId))
    .where(eq(t.id, teamId));
  if (!team) return null;
  const rows = await db
    .select({
      ...deliveryRowColumns,
      receiverName: d.receiverName,
      onVehicle: d.onVehicle,
      customerPhone: c.phone,
      orderNotes: o.notes,
      units: sql<number>`(select coalesce(sum(${di.quantity}), 0) from ${di} where ${di.deliveryId} = ${d.id})`.mapWith(Number),
    })
    .from(d)
    .innerJoin(o, eq(o.id, d.orderId))
    .innerJoin(c, eq(c.id, o.customerId))
    .innerJoin(t, eq(t.id, d.teamId))
    .leftJoin(a, eq(a.id, o.areaId))
    .where(
      and(
        eq(d.teamId, teamId),
        or(
          and(inArray(d.status, ACTIVE_DELIVERY_STATUSES), lte(d.deliveryDate, date)),
          and(inArray(d.status, ["delivered", "partially_delivered", "failed"]), sql`(${d.completedAt} at time zone 'Asia/Colombo')::date = ${date}::date`),
        ),
      ),
    )
    .orderBy(sql`case ${d.status} when 'out_for_delivery' then 0 when 'assigned' then 1 else 2 end`, asc(a.name), asc(o.number));
  return { ...team, deliveries: rows };
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */

export async function deliveryDashboardStats(today: string, user: UserScope) {
  const db = await getDb();
  const scope = deliveryScope(user);
  const soon = addDaysIso(today, 30);
  const [[deliveries], [vehicles]] = await Promise.all([
    db
      .select({
        assigned: sql<number>`count(*) filter (where ${d.status} = 'assigned' and ${d.deliveryDate} <= ${today})`.mapWith(Number),
        out: sql<number>`count(*) filter (where ${d.status} = 'out_for_delivery')`.mapWith(Number),
        delivered: sql<number>`count(*) filter (where ${d.status} in ('delivered','partially_delivered') and (${d.completedAt} at time zone 'Asia/Colombo')::date = ${today}::date)`.mapWith(Number),
        failed: sql<number>`count(*) filter (where ${d.status} = 'failed' and (${d.completedAt} at time zone 'Asia/Colombo')::date = ${today}::date)`.mapWith(Number),
        value: sql<number>`coalesce(sum(${d.deliveredValue}) filter (where (${d.completedAt} at time zone 'Asia/Colombo')::date = ${today}::date), 0)`.mapWith(Number),
      })
      .from(d)
      .where(scope),
    db
      .select({
        available: sql<number>`count(*) filter (where ${v.status} = 'available')`.mapWith(Number),
        onTrip: sql<number>`count(*) filter (where ${v.status} = 'on_trip')`.mapWith(Number),
        maintenance: sql<number>`count(*) filter (where ${v.status} = 'maintenance')`.mapWith(Number),
        expiring: sql<number>`count(*) filter (where ${v.insuranceExpiry} <= ${soon} or ${v.licenceExpiry} <= ${soon})`.mapWith(Number),
      })
      .from(v)
      .where(eq(v.isActive, true)),
  ]);
  return { deliveries, vehicles };
}

/** Orders still waiting for a team (for the office). */
export async function unassignedOrderCount(today: string) {
  const db = await getDb();
  const [row] = await db
    .select({ n: count() })
    .from(o)
    .where(and(inArray(o.status, ["confirmed", "failed"]), lte(o.deliveryDate, today)));
  return row.n;
}

