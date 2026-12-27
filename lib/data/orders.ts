import { orderMoneyColumns, docMoney } from "@/lib/payments";
import { orderBalance } from "@/lib/order-amounts";
import { can } from "@/lib/auth/permissions";
import "server-only";
import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import type { CurrentUser } from "@/lib/auth/dal";
import { getDb, schema } from "@/lib/db";
import type { OrderStatus } from "@/lib/db/schema";
import { normalizePhone } from "@/lib/phone";
import { isTeamScoped, myTeamIdSql } from "./delivery";
import { likePattern } from "./search";
import { productIdForUnitCode } from "./unit-barcodes";

export const ORDER_PAGE_SIZE = 25;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const { orders: o, customers: c, areas: a, orderItems: oi, products: p, warehouseStock: ws } = schema;

/**
 * Which orders a user may see. Office/Admin/Inventory see all. Team Leaders and Sales Reps see
 * only orders that were ever given to their delivery team.
 */
export function scopeFor(user: CurrentUser): SQL | undefined {
  if (!isTeamScoped(user)) return undefined;
  const { deliveries: d } = schema;
  return sql`exists (select 1 from ${d} where ${d.orderId} = ${o.id} and ${d.teamId} = ${myTeamIdSql(user)})`;
}

export const OPEN_STATUSES: OrderStatus[] = ["draft", "confirmed", "assigned", "out_for_delivery", "failed"];

export type OrderFilters = {
  status?: string;
  q?: string;
  areaId?: string;
  from?: string;
  to?: string;
  customerId?: string;
  /** Orders on this route: their plan runs on it, else their customer is on it. */
  routeId?: string;
  mainOnly?: boolean;
  page: number;
};

function orderWhere(f: OrderFilters, user: CurrentUser): SQL | undefined {
  const where: SQL[] = [];
  const scope = scopeFor(user);
  if (scope) where.push(scope);
  if (f.mainOnly) where.push(sql`not exists (select 1 from monthly_orders child where child.child_id = ${o.id})`);
  if (f.status === "open") where.push(inArray(o.status, OPEN_STATUSES));
  else if (f.status && (schema.orderStatus.enumValues as readonly string[]).includes(f.status)) where.push(eq(o.status, f.status as OrderStatus));
  if (f.areaId && UUID_RE.test(f.areaId)) where.push(eq(o.areaId, f.areaId));
  if (f.customerId && UUID_RE.test(f.customerId)) where.push(eq(o.customerId, f.customerId));
  if (f.routeId && UUID_RE.test(f.routeId)) where.push(sql`(${o.planRouteId} = ${f.routeId} or (${o.planRouteId} is null and ${c.routeId} = ${f.routeId}))`);
  if (f.from && DATE_RE.test(f.from)) where.push(gte(o.deliveryDate, f.from));
  if (f.to && DATE_RE.test(f.to)) where.push(lte(o.deliveryDate, f.to));
  if (f.q) {
    const pattern = likePattern(f.q);
    const digits = normalizePhone(f.q);
    const conditions: SQL[] = [ilike(o.number, pattern), ilike(c.name, pattern), ilike(c.businessName, pattern)];
    if (/\d{3,}/.test(digits)) conditions.push(ilike(c.phone, likePattern(digits)), ilike(o.contactPhone, likePattern(digits)));
    where.push(or(...conditions)!);
  }
  return where.length ? and(...where) : undefined;
}

export async function listOrders(f: OrderFilters, user: CurrentUser) {
  const db = await getDb();
  const where = orderWhere(f, user);
  const sm = schema.samples;
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: o.id,
        number: o.number,
        sample: { number: sm.number, status: sm.status },
        status: o.status,
        deliveryDate: o.deliveryDate,
        total: o.total, peopleCount:o.peopleCount, money:orderMoneyColumns(),
        createdAt: o.createdAt,
        customerId: c.id,
        customerName: c.name,
        businessName: c.businessName,
        phone: c.phone,
        areaName: a.name,
        items: sql<number>`(select count(*) from ${oi} where ${oi.orderId} = ${o.id})`.mapWith(Number),
        /** Lines of a confirmed order still waiting for stock. */
        shortLines: sql<number>`(case when ${o.status} = 'confirmed' then (select count(*) from ${oi} where ${oi.orderId} = ${o.id} and ${oi.quantity} > ${oi.reservedQuantity}) else 0 end)`.mapWith(Number),
        /** Delivery team of the latest delivery attempt, if the order was ever assigned. */
        teamName: sql<string | null>`(
          select ${schema.teams.name} from ${schema.deliveries}
          join ${schema.teams} on ${schema.teams.id} = ${schema.deliveries.teamId}
          where ${schema.deliveries.orderId} = ${o.id}
          order by ${schema.deliveries.assignedAt} desc limit 1
        )`,
      })
      .from(o)
      .innerJoin(c, eq(c.id, o.customerId))
      .leftJoin(a, eq(a.id, o.areaId))
      .leftJoin(sm, and(eq(sm.orderId, o.id), eq(sm.customerId, o.customerId), isNull(sm.deletedAt)))
      .where(where)
      .orderBy(desc(o.createdAt))
      .limit(ORDER_PAGE_SIZE)
      .offset((f.page - 1) * ORDER_PAGE_SIZE),
    db.select({ total: count() }).from(o).innerJoin(c, eq(c.id, o.customerId)).where(where),
  ]);
  return { rows:rows.map(({money,...row})=>({...row,remaining:balanceFor(user,row,money)})), total };
}

function balanceFor(user:CurrentUser,order:{total:number;status:string},money:Parameters<typeof docMoney>[0]) {
  if (order.status==="cancelled" || !(can(user.role,"payments.view") || can(user.role,"payments.collect"))) return undefined;
  return orderBalance(order.total,money.returned,docMoney(money).paid);
}

/**
 * Orders-page summary (respecting the user's scope): open orders due today / overdue by
 * delivery date (Colombo day `today`), drafts to confirm, confirmed orders waiting for a team, open value.
 */
export async function orderSummary(user: CurrentUser, today: string) {
  const db = await getDb();
  const open = sql`${o.status} in ('draft','confirmed','assigned','out_for_delivery','failed')`;
  const [row] = await db
    .select({
      dueToday: sql<number>`count(*) filter (where ${open} and ${o.deliveryDate} = ${today})`.mapWith(Number),
      overdue: sql<number>`count(*) filter (where ${open} and ${o.deliveryDate} < ${today})`.mapWith(Number),
      toConfirm: sql<number>`count(*) filter (where ${o.status} = 'draft')`.mapWith(Number),
      toAssign: sql<number>`count(*) filter (where ${o.status} = 'confirmed')`.mapWith(Number),
      openValue: sql<number>`coalesce(sum(${o.total}) filter (where ${open}), 0)`.mapWith(Number),
      openCount: sql<number>`count(*) filter (where ${open})`.mapWith(Number),
    })
    .from(o)
    .where(scopeFor(user));
  return row;
}

/** Counts per status for the list tabs (respecting the user's scope). */
export async function orderStatusCounts(user: CurrentUser): Promise<Record<string, number>> {
  const db = await getDb();
  const rows = await db.select({ status: o.status, n: count() }).from(o).where(scopeFor(user)).groupBy(o.status);
  const result: Record<string, number> = {};
  for (const r of rows) result[r.status] = r.n;
  result.open = OPEN_STATUSES.reduce((sum, s) => sum + (result[s] ?? 0), 0);
  return result;
}

export async function getOrder(id: string, user: CurrentUser) {
  if (!UUID_RE.test(id)) return null;
  const db = await getDb();
  const sm = schema.samples;
  const [row] = await db
    .select({ order: o,
      sample: { id:sm.id, number:sm.number, status:sm.status, packageName:sm.packageName, issuedAt:sm.issuedAt,
        usedMonth:sql<string|null>`(select to_char(mo.month,'YYYY-MM-DD') from monthly_orders mo where mo.sample_id=${sm.id})` },
      monthlyChild: sql<boolean>`exists (select 1 from ${schema.monthlyOrders} where ${schema.monthlyOrders.childId}=${o.id})`, money:orderMoneyColumns(), customer: c, areaName: a.name })
    .from(o)
    .innerJoin(c, eq(c.id, o.customerId))
    .leftJoin(sm, and(eq(sm.orderId,o.id), eq(sm.customerId,o.customerId), isNull(sm.deletedAt)))
    .leftJoin(a, eq(a.id, o.areaId))
    .where(and(eq(o.id, id), scopeFor(user)));
  if (!row) return null;

  const [items, history] = await Promise.all([
    db
      .select({
        item: oi,
        sellingPrice: p.sellingPrice,
        minSellingPrice: p.minSellingPrice,
        barcode: p.barcode,
        isActive: p.isActive,
        onHand: sql<number>`coalesce(${ws.onHand}, 0)`.mapWith(Number),
        reserved: sql<number>`coalesce(${ws.reserved}, 0)`.mapWith(Number),
      })
      .from(oi)
      .innerJoin(p, eq(p.id, oi.productId))
      .leftJoin(ws, eq(ws.productId, oi.productId))
      .where(eq(oi.orderId, id))
      .orderBy(asc(oi.productName)),
    db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, id)).orderBy(asc(schema.orderStatusHistory.createdAt), asc(schema.orderStatusHistory.id)),
  ]);
  return { ...row, remaining:balanceFor(user,row.order,row.money), items, history };
}

export type OrderProduct = {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  unit: string;
  sellingPrice: number;
  minSellingPrice: number | null;
  available: number;
};

const orderProductColumns = {
  id: p.id,
  name: p.name,
  sku: p.sku,
  barcode: p.barcode,
  unit: p.unit,
  sellingPrice: p.sellingPrice,
  minSellingPrice: p.minSellingPrice,
  available: sql<number>`coalesce(${ws.onHand}, 0) - coalesce(${ws.reserved}, 0)`.mapWith(Number),
};

export async function orderProductsByIds(ids: string[]): Promise<OrderProduct[]> {
  const db = await getDb();
  return db.select(orderProductColumns).from(p).leftJoin(ws, eq(ws.productId, p.id))
    .where(and(eq(p.isActive, true), inArray(p.id, ids)));
}

export async function searchOrderProducts(q: string): Promise<OrderProduct[]> {
  const db = await getDb();
  const pattern = likePattern(q.trim());
  return db
    .select(orderProductColumns)
    .from(p)
    .leftJoin(ws, eq(ws.productId, p.id))
    .where(and(eq(p.isActive, true), or(ilike(p.name, pattern), ilike(p.sku, pattern), ilike(p.barcode, pattern))))
    .orderBy(asc(p.name))
    .limit(12);
}

export async function orderProductByCode(code: string): Promise<OrderProduct | null> {
  const db = await getDb();
  const trimmed = code.trim();
  const unitProductId = await productIdForUnitCode(trimmed);
  const [row] = await db
    .select(orderProductColumns)
    .from(p)
    .leftJoin(ws, eq(ws.productId, p.id))
    .where(
      and(
        eq(p.isActive, true),
        or(eq(p.barcode, trimmed), sql`upper(${p.sku}) = upper(${trimmed})`, unitProductId ? eq(p.id, unitProductId) : undefined),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function orderDashboardStats(today: string) {
  const db = await getDb();
  const monthStart = `${today.slice(0, 7)}-01`;
  const [row] = await db
    .select({
      today: sql<number>`count(*) filter (where (${o.createdAt} at time zone 'Asia/Colombo')::date = ${today}::date and ${o.status} <> 'cancelled')`.mapWith(Number),
      awaitingTeam: sql<number>`count(*) filter (where ${o.status} = 'confirmed')`.mapWith(Number),
      dueToday: sql<number>`count(*) filter (where ${o.deliveryDate} = ${today} and ${o.status} in ('confirmed','assigned','out_for_delivery'))`.mapWith(Number),
      drafts: sql<number>`count(*) filter (where ${o.status} = 'draft')`.mapWith(Number),
      monthValue: sql<number>`coalesce(sum(${o.total}) filter (where (${o.createdAt} at time zone 'Asia/Colombo')::date >= ${monthStart}::date and ${o.status} not in ('draft','cancelled')), 0)`.mapWith(Number),
    })
    .from(o);
  return row;
}

// Include the original route saved when the sample was issued.
export async function routeOrders(route: {id:string; code:string}, user:CurrentUser) {
  const db = await getDb();
  const sm = schema.samples;
  const m = schema.monthlyOrders;
  const show = can(user.role,"samples.manage");
  const belongs = or(eq(c.routeId,route.id), show ? sql`${sm.customer}->>'routeCode' = ${route.code}` : undefined);
  const assigned=sql`exists (select 1 from deliveries del join route_visits visit
    on visit.vehicle_id=del.vehicle_id and visit.visit_date=del.delivery_date
    where del.order_id=${o.id} and del.status<>'cancelled' and visit.route_id=${route.id})`;
  const rows = can(user.role,"orders.view") ? await db.select({
    id:o.id, number:o.number, date:o.deliveryDate, status:o.status, total:o.total,
    months:o.peopleCount, start:o.planStart, customerId:o.customerId, parentId:m.parentId, month:m.month,
    skippedBefore:sql<number>`(select count(*) from monthly_orders s where s.parent_id=coalesce(${m.parentId},${o.id})
      and s.child_id is null and s.sample_id is null and s.month < date_trunc('month',coalesce(${m.month},${o.deliveryDate})))`.mapWith(Number),
    money:orderMoneyColumns(), customer:c.name, shop:c.businessName,
    sampleId:sm.id, sample:sm.number, packageName:sm.packageName, issued:sm.issuedAt,
  }).from(o).innerJoin(c,eq(c.id,o.customerId))
    .leftJoin(m,eq(m.childId,o.id))
    .leftJoin(sm,and(eq(sm.orderId,o.id),isNull(sm.deletedAt),show ? undefined : sql`false`))
    .where(and(or(eq(o.planRouteId,route.id),and(isNull(o.planRouteId),or(belongs,assigned))),scopeFor(user))).orderBy(desc(o.deliveryDate),asc(c.routeStop),desc(o.createdAt)) : [];
  const unlinked = show ? await db.select({
    id:sm.id, number:sm.number, packageName:sm.packageName, customer:c.name, shop:c.businessName,
    date:sql<string>`to_char(${sm.issuedAt} at time zone 'Asia/Colombo','YYYY-MM-DD')`,
  }).from(sm).innerJoin(c,eq(c.id,sm.customerId))
    .where(and(belongs,isNull(sm.deletedAt),isNull(sm.orderId),eq(sm.status,"issued")))
    .orderBy(desc(sm.issuedAt)) : [];
  // Included shipments carry no separate charge. Resolve their plan even when
  // the initial delivery falls outside the route or date being viewed.
  const ids = [...new Set(rows.flatMap(r=>r.parentId && r.total===0 ? [r.parentId] : []))];
  const parents = ids.length ? await db.select({
    id:o.id, customerId:o.customerId, months:o.peopleCount, start:o.planStart, date:o.deliveryDate,
    total:o.total, status:o.status, money:orderMoneyColumns(),
  }).from(o).where(inArray(o.id,ids)) : [];
  const plans = new Map(parents.map(p=>[p.id,p]));
  const orders = rows.map(row=>{
    const parent = row.parentId && row.total===0 ? plans.get(row.parentId) : undefined;
    const plan = parent && parent.customerId===row.customerId ? parent : row;
    const [year,month] = (row.month ?? row.date).split("-").map(Number);
    const [startYear,startMonth] = (plan.start ?? plan.date).split("-").map(Number);
    const index = (year-startYear)*12 + month-startMonth + 1 - row.skippedBefore;
    return {
      id:row.id, number:row.number, date:row.date, status:row.status, customer:row.customer, shop:row.shop,
      sampleId:row.sampleId, sample:row.sample, packageName:row.packageName, issued:row.issued,
      months:plan.months, monthIndex:plan.months>1 && index>=1 && index<=plan.months ? index : null,
      total:plan.total, remaining:row.status==="cancelled" ? undefined : balanceFor(user,plan,plan.money),
    };
  });
  return {orders,unlinked};
}
