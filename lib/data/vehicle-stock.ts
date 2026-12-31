import "server-only";
import { and, asc, count, desc, eq, gt, inArray, lt, lte, or, sql, type SQL } from "drizzle-orm";
import type { CurrentUser, UserScope } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getDb, schema, type Database, type Transaction } from "@/lib/db";
import { col } from "@/lib/db/sql";
import { getMyTeam, isTeamScoped, myTeamIdSql } from "./delivery";
import { tripBills } from "./plan-months";

export const STOCK_DOC_PAGE_SIZE = 25;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const {
  vehicles: v,
  teams: t,
  products: p,
  warehouseStock: ws,
  vehicleStock: vs,
  vehicleStockMovements: vm,
  stockTransfers: st,
  stockTransferItems: sti,
  stockTransferDeliveries: std,
  vehicleReturns: vr,
  vehicleReturnItems: vri,
  stockDiscrepancies: sd,
  deliveries: d,
  deliveryItems: di,
  orders: o,
  customers: c,
  employees: e,
} = schema;

/**
 * Inventory and Admin see every vehicle's loadings and returns. A Team Leader sees only their
 * own team's.
 */
export function isStockTeamScoped(user: UserScope): boolean {
  return !can(user.role, "transfers.approve") && !can(user.role, "returns.manage");
}

function teamScope(user: UserScope, column: typeof st.teamId | typeof vr.teamId | typeof sd.teamId): SQL | undefined {
  return isStockTeamScoped(user) ? sql`${column} = ${myTeamIdSql(user)}` : undefined;
}

/* ------------------------------------------------------------------ */
/* Loadings                                                            */
/* ------------------------------------------------------------------ */

export async function listTransfers(f: { status?: string; page: number }, user: CurrentUser) {
  const db = await getDb();
  const where: SQL[] = [];
  const scope = teamScope(user, st.teamId);
  if (scope) where.push(scope);
  if (f.status && (schema.documentStatus.enumValues as readonly string[]).includes(f.status)) where.push(sql`${st.status} = ${f.status}`);
  const condition = where.length ? and(...where) : undefined;
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: st.id,
        number: st.number,
        status: st.status,
        loadDate: st.loadDate,
        createdAt: st.createdAt,
        requestedByName: st.requestedByName,
        decidedByName: st.decidedByName,
        teamName: t.name,
        registrationNo: v.registrationNo,
        decidedAt: st.decidedAt,
        products: sql<number>`(select count(*) from ${sti} where ${sti.transferId} = ${st.id})`.mapWith(Number),
        orders: sql<number>`(select count(*) from ${std} where ${std.transferId} = ${st.id})`.mapWith(Number),
        /** Units for the orders vs extra stock (approved extra once decided, else requested). */
        orderQty: sql<number>`(select coalesce(sum(${sti.orderQuantity}), 0) from ${sti} where ${sti.transferId} = ${st.id})`.mapWith(Number),
        extraQty: sql<number>`(select coalesce(sum(coalesce(${sti.approvedExtra}, ${sti.requestedExtra})), 0) from ${sti} where ${sti.transferId} = ${st.id})`.mapWith(Number),
      })
      .from(st)
      .innerJoin(t, eq(t.id, st.teamId))
      .innerJoin(v, eq(v.id, st.vehicleId))
      .where(condition)
      .orderBy(desc(st.createdAt))
      .limit(STOCK_DOC_PAGE_SIZE)
      .offset((f.page - 1) * STOCK_DOC_PAGE_SIZE),
    db.select({ total: count() }).from(st).where(condition),
  ]);
  return { rows, total };
}

/**
 * Loading-page summary (respecting the user's scope). `today` is the Colombo day (YYYY-MM-DD).
 * Approval time is averaged over loadings decided in the last 30 days.
 */
export async function transferSummary(user: CurrentUser, today: string) {
  const db = await getDb();
  const recent = sql`${st.decidedAt} >= now() - interval '30 days'`;
  const [row] = await db
    .select({
      pending: sql<number>`count(*) filter (where ${st.status} = 'pending')`.mapWith(Number),
      oldestPendingAt: sql<Date | null>`min(${st.createdAt}) filter (where ${st.status} = 'pending')`.mapWith((x) => (x ? new Date(x) : null)),
      loadedToday: sql<number>`count(*) filter (where ${st.status} = 'posted' and ${st.loadDate} = ${today})`.mapWith(Number),
      forToday: sql<number>`count(*) filter (where ${st.loadDate} = ${today} and ${st.status} in ('pending','posted'))`.mapWith(Number),
      avgApprovalMinutes: sql<number | null>`avg(extract(epoch from (${st.decidedAt} - ${st.createdAt})) / 60) filter (where ${st.status} = 'posted' and ${recent})`.mapWith((x) => (x == null ? null : Number(x))),
      rejected30: sql<number>`count(*) filter (where ${st.status} = 'rejected' and ${recent})`.mapWith(Number),
      decided30: sql<number>`count(*) filter (where ${st.status} in ('posted','rejected') and ${recent})`.mapWith(Number),
    })
    .from(st)
    .where(teamScope(user, st.teamId));
  return row;
}

export async function transferStatusCounts(user: CurrentUser) {
  const db = await getDb();
  const rows = await db.select({ status: st.status, n: count() }).from(st).where(teamScope(user, st.teamId)).groupBy(st.status);
  return Object.fromEntries(rows.map((r) => [r.status, r.n])) as Record<string, number>;
}

export async function getTransfer(id: string, user: CurrentUser) {
  if (!UUID_RE.test(id)) return null;
  const db = await getDb();
  const [row] = await db
    .select({ transfer: st, team: t, vehicle: v })
    .from(st)
    .innerJoin(t, eq(t.id, st.teamId))
    .innerJoin(v, eq(v.id, st.vehicleId))
    .where(and(eq(st.id, id), teamScope(user, st.teamId)));
  if (!row) return null;
  const [items, deliveries] = await Promise.all([
    db
      .select({
        item: sti,
        name: p.name,
        sku: p.sku,
        unit: p.unit,
        onHand: sql<number>`coalesce(${ws.onHand}, 0)`.mapWith(Number),
        reserved: sql<number>`coalesce(${ws.reserved}, 0)`.mapWith(Number),
      })
      .from(sti)
      .innerJoin(p, eq(p.id, sti.productId))
      .leftJoin(ws, eq(ws.productId, sti.productId))
      .where(eq(sti.transferId, id))
      .orderBy(asc(p.name)),
    db
      .select({
        id: d.id,
        number: d.number,
        status: d.status,
        onVehicle: d.onVehicle,
        loadingId: d.loadingId,
        orderId: o.id,
        orderNumber: o.number,
        customerName: c.name,
        businessName: c.businessName,
      })
      .from(std)
      .innerJoin(d, eq(d.id, std.deliveryId))
      .innerJoin(o, eq(o.id, d.orderId))
      .innerJoin(c, eq(c.id, o.customerId))
      .where(eq(std.transferId, id))
      .orderBy(asc(o.number)),
  ]);
  return { ...row, items, deliveries };
}

/**
 * Deliveries a team can load for a date: assigned to it, due that day or earlier, not on a
 * vehicle yet and not already on another pending loading request.
 */
export function loadableDeliveriesWhere(teamId: string, date: string): SQL {
  return and(
    eq(d.teamId, teamId),
    eq(d.status, "assigned"),
    eq(d.onVehicle, false),
    lte(d.deliveryDate, date),
    sql`not exists (select 1 from ${std} join ${st} on ${st.id} = ${std.transferId} where ${std.deliveryId} = ${d.id} and ${st.status} = 'pending')`,
  )!;
}

/** What a new loading request for `teamId` would carry for its orders. */
export async function loadingPlan(teamId: string, date: string) {
  const db = await getDb();
  const [team] = await db.select({ team: t, vehicle: v }).from(t).leftJoin(v, eq(v.id, t.vehicleId)).where(eq(t.id, teamId));
  if (!team) return null;
  const deliveries = await db
    .select({ id: d.id, number: d.number, deliveryDate: d.deliveryDate, orderNumber: o.number, customerName: c.name, businessName: c.businessName })
    .from(d)
    .innerJoin(o, eq(o.id, d.orderId))
    .innerJoin(c, eq(c.id, o.customerId))
    .where(loadableDeliveriesWhere(teamId, date))
    .orderBy(asc(o.number));
  const products = deliveries.length
    ? await db
        .select({
          productId: di.productId,
          name: p.name,
          sku: p.sku,
          unit: p.unit,
          quantity: sql<number>`sum(${di.quantity})`.mapWith(Number),
        })
        .from(di)
        .innerJoin(p, eq(p.id, di.productId))
        .where(inArray(di.deliveryId, deliveries.map((x) => x.id)))
        .groupBy(di.productId, p.name, p.sku, p.unit)
        .orderBy(asc(p.name))
    : [];
  return { ...team, deliveries, products };
}

/* ------------------------------------------------------------------ */
/* Vehicle stock                                                       */
/* ------------------------------------------------------------------ */

export async function vehicleStockRows(vehicleId: string) {
  const db = await getDb();
  return db
    .select({
      productId: p.id,
      name: p.name,
      sku: p.sku,
      unit: p.unit,
      onHand: vs.onHand,
      reserved: vs.reserved,
      avgCost: sql<number>`coalesce(nullif(${ws.avgCost}, 0), ${p.costPrice})`.mapWith(Number),
      sellingPrice: p.sellingPrice,
      lastMovementAt: vs.lastMovementAt,
    })
    .from(vs)
    .innerJoin(p, eq(p.id, vs.productId))
    .leftJoin(ws, eq(ws.productId, vs.productId))
    .where(and(eq(vs.vehicleId, vehicleId), or(gt(vs.onHand, 0), gt(vs.reserved, 0))))
    .orderBy(asc(p.name));
}

export async function vehicleMovements(vehicleId: string, page: number) {
  const db = await getDb();
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({ movement: vm, name: p.name, sku: p.sku, unit: p.unit })
      .from(vm)
      .innerJoin(p, eq(p.id, vm.productId))
      .where(eq(vm.vehicleId, vehicleId))
      .orderBy(desc(vm.createdAt), desc(vm.id))
      .limit(STOCK_DOC_PAGE_SIZE)
      .offset((page - 1) * STOCK_DOC_PAGE_SIZE),
    db.select({ total: count() }).from(vm).where(eq(vm.vehicleId, vehicleId)),
  ]);
  return { rows, total };
}

/** True when anything is still on the vehicle. */
/** Pass `conn` inside a transaction (the local database has a single connection). */
export async function vehicleHasStock(vehicleId: string, conn?: Database | Transaction) {
  const db = conn ?? (await getDb());
  const [row] = await db.select({ n: count() }).from(vs).where(and(eq(vs.vehicleId, vehicleId), gt(vs.onHand, 0)));
  return row.n > 0;
}

/**
 * Office, Inventory and Admin can look at any vehicle's stock; team leaders and reps only at
 * their own team's vehicle.
 */
export async function canSeeVehicle(user: CurrentUser, vehicleId: string): Promise<boolean> {
  const viewer = can(user.role, "delivery.view") || can(user.role, "transfers.approve") || can(user.role, "returns.manage");
  if (!viewer && !can(user.role, "delivery.update")) return false;
  if (!isTeamScoped(user)) return viewer;
  const mine = await getMyTeam(user);
  if (!mine) return false;
  const db = await getDb();
  const [row] = await db.select({ vehicleId: t.vehicleId }).from(t).where(eq(t.id, mine.teamId));
  return row?.vehicleId === vehicleId;
}

/* ------------------------------------------------------------------ */
/* Returns                                                             */
/* ------------------------------------------------------------------ */

export async function listReturns(f: { status?: string; page: number }, user: CurrentUser) {
  const db = await getDb();
  const where: SQL[] = [];
  const scope = teamScope(user, vr.teamId);
  if (scope) where.push(scope);
  if (f.status && (schema.documentStatus.enumValues as readonly string[]).includes(f.status)) where.push(sql`${vr.status} = ${f.status}`);
  const condition = where.length ? and(...where) : undefined;
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: vr.id,
        number: vr.number,
        status: vr.status,
        returnDate: vr.returnDate,
        createdAt: vr.createdAt,
        declaredByName: vr.declaredByName,
        checkedByName: vr.checkedByName,
        teamName: t.name,
        registrationNo: v.registrationNo,
        checkedAt: vr.checkedAt,
        products: sql<number>`(select count(*) from ${vri} where ${vri.returnId} = ${vr.id})`.mapWith(Number),
        discrepancies: sql<number>`(select count(*) from ${sd} where ${sd.returnId} = ${vr.id})`.mapWith(Number),
        /** Units the team said it brought back (sellable + damaged). */
        declaredQty: sql<number>`(select coalesce(sum(${vri.declaredQuantity} + ${vri.declaredDamaged}), 0) from ${vri} where ${vri.returnId} = ${vr.id})`.mapWith(Number),
        /** Units Inventory counted (null until checked). */
        countedQty: sql<number | null>`(select sum(coalesce(${vri.countedQuantity}, 0) + coalesce(${vri.countedDamaged}, 0)) from ${vri} where ${vri.returnId} = ${vr.id} and ${vri.countedQuantity} is not null)`.mapWith((x) => (x == null ? null : Number(x))),
        damagedQty: sql<number>`(select coalesce(sum(coalesce(${vri.countedDamaged}, ${vri.declaredDamaged})), 0) from ${vri} where ${vri.returnId} = ${vr.id})`.mapWith(Number),
        /** Net value of differences found (negative = missing). */
        discrepancyValue: sql<number>`(select coalesce(sum(${sd.value}), 0) from ${sd} where ${sd.returnId} = ${vr.id})`.mapWith(Number),
      })
      .from(vr)
      .innerJoin(t, eq(t.id, vr.teamId))
      .innerJoin(v, eq(v.id, vr.vehicleId))
      .where(condition)
      .orderBy(desc(vr.createdAt))
      .limit(STOCK_DOC_PAGE_SIZE)
      .offset((f.page - 1) * STOCK_DOC_PAGE_SIZE),
    db.select({ total: count() }).from(vr).where(condition),
  ]);
  return { rows, total };
}

/**
 * Returns-page summary (respecting the user's scope). `today` is the Colombo day (YYYY-MM-DD).
 * Accuracy = share of returns checked in the last 30 days that had no discrepancy.
 */
export async function returnSummary(user: CurrentUser, today: string) {
  const db = await getDb();
  const recent = sql`${vr.checkedAt} >= now() - interval '30 days'`;
  const clean = sql`not exists (select 1 from ${sd} where ${col(sd.returnId)} = ${col(vr.id)})`;
  const scope = teamScope(user, vr.teamId);
  const [[row], [disc]] = await Promise.all([
    db
      .select({
        pending: sql<number>`count(*) filter (where ${vr.status} = 'pending')`.mapWith(Number),
        oldestPendingAt: sql<Date | null>`min(${vr.createdAt}) filter (where ${vr.status} = 'pending')`.mapWith((x) => (x ? new Date(x) : null)),
        checkedToday: sql<number>`count(*) filter (where ${vr.status} = 'posted' and ${vr.returnDate} = ${today})`.mapWith(Number),
        checked30: sql<number>`count(*) filter (where ${vr.status} = 'posted' and ${recent})`.mapWith(Number),
        clean30: sql<number>`count(*) filter (where ${vr.status} = 'posted' and ${recent} and ${clean})`.mapWith(Number),
      })
      .from(vr)
      .where(scope),
    db
      .select({
        open: sql<number>`count(*) filter (where ${sd.resolvedAt} is null)`.mapWith(Number),
        openShortValue: sql<number>`coalesce(-sum(${sd.value}) filter (where ${sd.resolvedAt} is null and ${sd.quantity} < 0), 0)`.mapWith(Number),
      })
      .from(sd)
      .where(teamScope(user, sd.teamId)),
  ]);
  return { ...row, openDiscrepancies: disc.open, openShortValue: disc.openShortValue };
}

/** Discrepancies-page summary: open shortages / surpluses, oldest open, and last 30 days' outcomes. */
export async function discrepancySummary(user: CurrentUser) {
  const db = await getDb();
  const open = sql`${sd.resolvedAt} is null`;
  const recent = sql`${sd.resolvedAt} >= now() - interval '30 days'`;
  const [row] = await db
    .select({
      openShort: sql<number>`count(*) filter (where ${open} and ${sd.quantity} < 0)`.mapWith(Number),
      openShortValue: sql<number>`coalesce(-sum(${sd.value}) filter (where ${open} and ${sd.quantity} < 0), 0)`.mapWith(Number),
      openSurplus: sql<number>`count(*) filter (where ${open} and ${sd.quantity} > 0)`.mapWith(Number),
      openSurplusValue: sql<number>`coalesce(sum(${sd.value}) filter (where ${open} and ${sd.quantity} > 0), 0)`.mapWith(Number),
      oldestOpenAt: sql<Date | null>`min(${sd.createdAt}) filter (where ${open})`.mapWith((x) => (x ? new Date(x) : null)),
      resolved30: sql<number>`count(*) filter (where ${recent})`.mapWith(Number),
      writtenOff30: sql<number>`coalesce(-sum(${sd.value}) filter (where ${recent} and ${sd.resolution} = 'write_off'), 0)`.mapWith(Number),
      charged30: sql<number>`coalesce(-sum(${sd.value}) filter (where ${recent} and ${sd.resolution} = 'charge_employee'), 0)`.mapWith(Number),
      found30: sql<number>`coalesce(-sum(${sd.value}) filter (where ${recent} and ${sd.resolution} = 'found_later'), 0)`.mapWith(Number),
      resolvedTotal: sql<number>`count(*) filter (where ${sd.resolvedAt} is not null)`.mapWith(Number),
    })
    .from(sd)
    .where(teamScope(user, sd.teamId));
  return row;
}

export async function returnStatusCounts(user: CurrentUser) {
  const db = await getDb();
  const rows = await db.select({ status: vr.status, n: count() }).from(vr).where(teamScope(user, vr.teamId)).groupBy(vr.status);
  return Object.fromEntries(rows.map((r) => [r.status, r.n])) as Record<string, number>;
}

export async function getReturn(id: string, user: CurrentUser) {
  if (!UUID_RE.test(id)) return null;
  const db = await getDb();
  const [row] = await db
    .select({ ret: vr, team: t, vehicle: v })
    .from(vr)
    .innerJoin(t, eq(t.id, vr.teamId))
    .innerJoin(v, eq(v.id, vr.vehicleId))
    .where(and(eq(vr.id, id), teamScope(user, vr.teamId)));
  if (!row) return null;
  const [items, discrepancies, stillOut] = await Promise.all([
    db
      .select({
        item: vri,
        name: p.name,
        sku: p.sku,
        unit: p.unit,
        // Live balance while pending; the stored snapshot once posted.
        onVehicle: sql<number>`coalesce(${vs.onHand}, 0)`.mapWith(Number),
        reservedOnVehicle: sql<number>`coalesce(${vs.reserved}, 0)`.mapWith(Number),
      })
      .from(vri)
      .innerJoin(p, eq(p.id, vri.productId))
      .leftJoin(vs, and(eq(vs.productId, vri.productId), eq(vs.vehicleId, row.ret.vehicleId)))
      .where(eq(vri.returnId, id))
      .orderBy(asc(p.name)),
    db
      .select({ discrepancy: sd, name: p.name, unit: p.unit, responsibleName: e.fullName })
      .from(sd)
      .innerJoin(p, eq(p.id, sd.productId))
      .leftJoin(e, eq(e.id, sd.responsibleEmployeeId))
      .where(eq(sd.returnId, id))
      .orderBy(asc(p.name)),
    db
      .select({ n: count() })
      .from(d)
      .where(and(eq(d.vehicleId, row.ret.vehicleId), eq(d.status, "out_for_delivery"))),
  ]);
  return { ...row, items, discrepancies, deliveriesOut: stillOut[0].n };
}

/** People who could be responsible for a discrepancy: the team's members. */
export async function teamPeople(teamId: string) {
  const db = await getDb();
  return db
    .select({ id: e.id, fullName: e.fullName, role: schema.teamMembers.role })
    .from(schema.teamMembers)
    .innerJoin(e, eq(e.id, schema.teamMembers.employeeId))
    .where(eq(schema.teamMembers.teamId, teamId))
    .orderBy(sql`${schema.teamMembers.role} = 'leader' desc`, asc(e.fullName));
}

/** Active teams' vehicles (for Inventory starting a return). */
export async function teamVehicles() {
  const db = await getDb();
  return db
    .select({ vehicleId: v.id, teamId: t.id, teamName: t.name, registrationNo: v.registrationNo })
    .from(t)
    .innerJoin(v, eq(v.id, t.vehicleId))
    .where(eq(t.isActive, true))
    .orderBy(asc(t.name));
}

/** Why a vehicle can't be returned right now: an open return, or deliveries still out. */
export async function returnBlockers(vehicleId: string) {
  const db = await getDb();
  const [[open], [out]] = await Promise.all([
    db.select({ id: vr.id, number: vr.number }).from(vr).where(and(eq(vr.vehicleId, vehicleId), eq(vr.status, "pending"))),
    db.select({ n: count() }).from(d).where(and(eq(d.vehicleId, vehicleId), eq(d.status, "out_for_delivery"))),
  ]);
  return { openReturn: open ?? null, deliveriesOut: out.n };
}

/* ------------------------------------------------------------------ */
/* Discrepancies                                                       */
/* ------------------------------------------------------------------ */

export async function listDiscrepancies(f: { status?: string; page: number }, user: CurrentUser) {
  const db = await getDb();
  const where: SQL[] = [];
  const scope = teamScope(user, sd.teamId);
  if (scope) where.push(scope);
  if (f.status === "resolved") where.push(sql`${sd.resolvedAt} is not null`);
  else if (f.status !== "all") where.push(sql`${sd.resolvedAt} is null`);
  const condition = where.length ? and(...where) : undefined;
  const [rows, [{ total }], [totals]] = await Promise.all([
    db
      .select({
        discrepancy: sd,
        name: p.name,
        sku: p.sku,
        unit: p.unit,
        teamName: t.name,
        registrationNo: v.registrationNo,
        returnNumber: vr.number,
        responsibleName: e.fullName,
      })
      .from(sd)
      .innerJoin(p, eq(p.id, sd.productId))
      .innerJoin(t, eq(t.id, sd.teamId))
      .innerJoin(v, eq(v.id, sd.vehicleId))
      .innerJoin(vr, eq(vr.id, sd.returnId))
      .leftJoin(e, eq(e.id, sd.responsibleEmployeeId))
      .where(condition)
      .orderBy(desc(sd.createdAt))
      .limit(STOCK_DOC_PAGE_SIZE)
      .offset((f.page - 1) * STOCK_DOC_PAGE_SIZE),
    db.select({ total: count() }).from(sd).where(condition),
    db
      .select({
        open: sql<number>`count(*) filter (where ${sd.resolvedAt} is null)`.mapWith(Number),
        openShortValue: sql<number>`coalesce(-sum(${sd.value}) filter (where ${sd.resolvedAt} is null and ${sd.quantity} < 0), 0)`.mapWith(Number),
      })
      .from(sd)
      .where(teamScope(user, sd.teamId)),
  ]);
  return { rows, total, totals };
}

/* ------------------------------------------------------------------ */
/* Daily vehicle report                                                */
/* ------------------------------------------------------------------ */

const onDay = (column: typeof vm.createdAt | typeof d.completedAt, date: string) => sql`(${column} at time zone 'Asia/Colombo')::date = ${date}::date`;

export async function dailyVehicleReport(vehicleId: string, date: string) {
  const db = await getDb();
  const [vehicle] = await db.select({ vehicle: v, teamName: t.name }).from(v).leftJoin(t, eq(t.vehicleId, v.id)).where(eq(v.id, vehicleId));
  if (!vehicle) return null;
  const typeSum = (type: string) => sql<number>`coalesce(sum(${vm.quantity}) filter (where ${vm.type} = ${type}), 0)`.mapWith(Number);
  const [lines, opening, deliveries, discrepancies, documents] = await Promise.all([
    db
      .select({
        productId: vm.productId,
        name: p.name,
        sku: p.sku,
        unit: p.unit,
        sellingPrice: p.sellingPrice,
        loaded: typeSum("load"),
        delivered: typeSum("order_delivery"),
        sold: sql<number>`coalesce(sum(${vm.quantity}) filter (where ${vm.type} in ('sale','sale_void')), 0)`.mapWith(Number),
        returned: typeSum("return"),
        damaged: typeSum("damaged_return"),
        discrepancy: typeSum("discrepancy"),
      })
      .from(vm)
      .innerJoin(p, eq(p.id, vm.productId))
      .where(and(eq(vm.vehicleId, vehicleId), onDay(vm.createdAt, date)))
      .groupBy(vm.productId, p.name, p.sku, p.unit, p.sellingPrice),
    // Balance before the day started: the last ledger row before midnight, per product.
    db
      .select({
        productId: vm.productId,
        name: p.name,
        sku: p.sku,
        unit: p.unit,
        sellingPrice: p.sellingPrice,
        balance: sql<number>`(array_agg(${vm.balanceAfter} order by ${vm.createdAt} desc, ${vm.id} desc))[1]`.mapWith(Number),
      })
      .from(vm)
      .innerJoin(p, eq(p.id, vm.productId))
      .where(and(eq(vm.vehicleId, vehicleId), lt(sql`(${vm.createdAt} at time zone 'Asia/Colombo')::date`, sql`${date}::date`)))
      .groupBy(vm.productId, p.name, p.sku, p.unit, p.sellingPrice),
    db
      .select({
        id: d.id,
        number: d.number,
        status: d.status,
        orderId: d.orderId,
        deliveryDate: d.deliveryDate,
        orderNumber: o.number,
        customerName: c.name,
        businessName: c.businessName,
        deliveredValue: d.deliveredValue,
        collectedAmount: d.collectedAmount,
        planRemaining: d.planRemaining,
        receiverName: d.receiverName,
        failureReason: d.failureReason,
      })
      .from(d)
      .innerJoin(o, eq(o.id, d.orderId))
      .innerJoin(c, eq(c.id, o.customerId))
      .where(and(eq(d.vehicleId, vehicleId), inArray(d.status, ["delivered", "partially_delivered", "failed"]), onDay(d.completedAt, date)))
      .orderBy(asc(d.completedAt)),
    db
      .select({ discrepancy: sd, name: p.name, unit: p.unit, responsibleName: e.fullName })
      .from(sd)
      .innerJoin(p, eq(p.id, sd.productId))
      .leftJoin(e, eq(e.id, sd.responsibleEmployeeId))
      .where(and(eq(sd.vehicleId, vehicleId), sql`(${sd.createdAt} at time zone 'Asia/Colombo')::date = ${date}::date`)),
    Promise.all([
      db
        .select({ id: st.id, number: st.number, status: st.status })
        .from(st)
        .where(and(eq(st.vehicleId, vehicleId), eq(st.status, "posted"), sql`(${st.decidedAt} at time zone 'Asia/Colombo')::date = ${date}::date`)),
      db
        .select({ id: vr.id, number: vr.number, status: vr.status })
        .from(vr)
        .where(and(eq(vr.vehicleId, vehicleId), eq(vr.status, "posted"), sql`(${vr.checkedAt} at time zone 'Asia/Colombo')::date = ${date}::date`)),
    ]),
  ]);

  const byProduct = new Map<string, { productId: string; name: string; sku: string; unit: string; sellingPrice: number; opening: number; loaded: number; delivered: number; sold: number; returned: number; damaged: number; discrepancy: number }>();
  for (const row of opening) {
    if (row.balance === 0) continue;
    byProduct.set(row.productId, { ...row, opening: row.balance, loaded: 0, delivered: 0, sold: 0, returned: 0, damaged: 0, discrepancy: 0 });
  }
  for (const row of lines) {
    const existing = byProduct.get(row.productId);
    byProduct.set(row.productId, { ...row, opening: existing?.opening ?? 0 });
  }
  const products = [...byProduct.values()]
    .map((r) => ({ ...r, closing: Math.round((r.opening + r.loaded + r.delivered + r.sold + r.returned + r.damaged + r.discrepancy) * 1000) / 1000 }))
    .sort((a, b) => a.name.localeCompare(b.name));
  // What each delivery billed on this trip (a monthly plan bills only that month's installment).
  const bills = await tripBills(deliveries.filter((x) => x.status !== "failed"));
  const billed = deliveries.map((x) => {
    const b = bills.get(x.id);
    return { ...x, billValue: b?.bill ?? 0, remaining: b?.remaining ?? 0, plan: b?.plan ?? null };
  });
  return { ...vehicle, products, deliveries: billed, discrepancies, loadings: documents[0], returns: documents[1] };
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */

export async function vehicleStockSummary(user: UserScope) {
  const db = await getDb();
  const [[loadings], [returns], [discrepancies]] = await Promise.all([
    db.select({ n: count() }).from(st).where(and(eq(st.status, "pending"), teamScope(user, st.teamId))),
    db.select({ n: count() }).from(vr).where(and(eq(vr.status, "pending"), teamScope(user, vr.teamId))),
    db
      .select({ n: count(), value: sql<number>`coalesce(-sum(${sd.value}) filter (where ${sd.quantity} < 0), 0)`.mapWith(Number) })
      .from(sd)
      .where(and(sql`${sd.resolvedAt} is null`, teamScope(user, sd.teamId))),
  ]);
  return { pendingLoadings: loadings.n, pendingReturns: returns.n, openDiscrepancies: discrepancies.n, openShortValue: discrepancies.value };
}
