import "server-only";
import { and, asc, count, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { col } from "@/lib/db/sql";
import { customerBalanceSql, customerBilledSql, customerPaidSql } from "@/lib/payments";
import { normalizePhone } from "@/lib/phone";
import { likePattern } from "./search";

export const CUSTOMER_PAGE_SIZE = 25;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const { customers: c, areas: a, orders: o, deliveries: d, routes: rt, users: u, employees: e } = schema;

/** The customer ID the next new customer will get (the sequence's next value, not reserved). */
export async function nextCustomerCodePreview() {
  const db = await getDb();
  const res = await db.execute<{ n: string }>(sql`select (case when is_called then last_value + 1 else last_value end)::text as n from customer_code_seq`);
  return `CUS-${(res.rows[0]?.n ?? "1").padStart(5, "0")}`;
}

/* ---------------- Areas ---------------- */

export async function listAreas() {
  const db = await getDb();
  return db
    .select({
      id: a.id,
      name: a.name,
      description: a.description,
      isActive: a.isActive,
      customerCount: sql<number>`(select count(*) from ${c} where ${col(c.areaId)} = ${col(a.id)})`.mapWith(Number),
    })
    .from(a)
    .orderBy(asc(a.name));
}

export async function areaOptions(includeId?: string | null) {
  const all = await listAreas();
  return all.filter((x) => x.isActive || x.id === includeId).map((x) => ({ id: x.id, label: x.name }));
}

/* ---------------- Customers ---------------- */

/** Matches name, shop, code, or phone (however the phone was typed). */
export function customerSearch(q: string): SQL {
  const pattern = likePattern(q);
  const digits = normalizePhone(q);
  const conditions: SQL[] = [ilike(c.name, pattern), ilike(c.businessName, pattern), ilike(c.code, pattern), ilike(c.nic, pattern)];
  if (/\d{3,}/.test(digits)) conditions.push(ilike(c.phone, likePattern(digits)), ilike(c.phone2, likePattern(digits)));
  return or(...conditions)!;
}

const orderCount = sql<number>`(select count(*) from ${o} where ${o.customerId} = ${c.id} and ${o.status} <> 'cancelled')`.mapWith(Number);
const lastOrderAt = sql<Date | null>`(select max(${o.createdAt}) from ${o} where ${o.customerId} = ${c.id})`.mapWith((v) => (v ? new Date(v) : null));

export const CUSTOMER_SORTS = {
  name: "Name A–Z",
  recent: "Ordered recently",
  orders: "Most orders",
  balance: "Highest balance",
  newest: "Newest first",
} as const;
export type CustomerSort = keyof typeof CUSTOMER_SORTS;

const balance = customerBalanceSql(col(c.id));
const billed = customerBilledSql(col(c.id));
const paid = customerPaidSql(col(c.id));

export async function listCustomers(f: { q?: string; areaId?: string; routeId?: string; type?: string; status?: string; owing?: boolean; packageStatus?: string; sort?: string; page: number }) {
  const db = await getDb();
  const where: SQL[] = [];
  if (f.q) where.push(customerSearch(f.q));
  if (f.areaId === "none") where.push(sql`${c.areaId} is null`);
  else if (f.areaId && UUID_RE.test(f.areaId)) where.push(eq(c.areaId, f.areaId));
  if (f.routeId === "none") where.push(sql`${c.routeId} is null`);
  else if (f.routeId && UUID_RE.test(f.routeId)) where.push(eq(c.routeId, f.routeId));
  if (f.type === "retail" || f.type === "wholesale") where.push(eq(c.type, f.type));
  if (f.status === "inactive") where.push(eq(c.isActive, false));
  else if (f.status !== "all") where.push(eq(c.isActive, true));
  if (f.owing) where.push(sql`${balance} > 0.005`);
  const base = schema.inventoryPackages;
  const links = schema.inventoryPackageCustomers;
  const p = db.select({customerId:base.customerId,pendingAt:base.pendingAt}).from(base)
    .unionAll(db.select({customerId:links.customerId,pendingAt:links.pendingAt}).from(links)
      .innerJoin(base,eq(base.id,links.packageId))).as("assignments");
  const packages = db.select({
    customerId: p.customerId,
    drafts: sql<number>`count(*) filter (where ${p.pendingAt} is null)`.mapWith(Number).as("draft_packages"),
    pending: count(p.pendingAt).as("pending_packages"),
  }).from(p).groupBy(p.customerId).as("package_counts");
  if (f.packageStatus === "any") where.push(sql`${packages.customerId} is not null`);
  if (f.packageStatus === "none") where.push(sql`${packages.customerId} is null`);
  if (f.packageStatus === "draft") where.push(sql`${packages.drafts} > 0`);
  if (f.packageStatus === "pending") where.push(sql`${packages.pending} > 0`);
  const condition = and(...where);

  const order =
    f.sort === "recent"
      ? [sql`${lastOrderAt} desc nulls last`, asc(c.name)]
      : f.sort === "orders"
        ? [desc(orderCount), asc(c.name)]
        : f.sort === "balance"
          ? [desc(balance), asc(c.name)]
          : f.sort === "newest"
            ? [desc(c.createdAt), asc(c.name)]
            : [asc(c.name)];

  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: c.id,
        code: c.code,
        name: c.name,
        businessName: c.businessName,
        phone: c.phone,
        type: c.type,
        isActive: c.isActive,
        areaName: a.name,
        routeId: c.routeId,
        routeName: rt.name,
        routeCode: rt.code,
        creditLimit: c.creditLimit,
        createdAt: c.createdAt,
        balance,
        billed,
        paid,
        orderCount,
        lastOrderAt,
        draftPackages: packages.drafts,
        pendingPackages: packages.pending,
      })
      .from(c)
      .leftJoin(a, eq(a.id, c.areaId))
      .leftJoin(rt, eq(rt.id, c.routeId))
      .leftJoin(packages, eq(packages.customerId,c.id))
      .where(condition)
      .orderBy(...order)
      .limit(CUSTOMER_PAGE_SIZE)
      .offset((f.page - 1) * CUSTOMER_PAGE_SIZE),
    db.select({ total: count() }).from(c).leftJoin(packages,eq(packages.customerId,c.id)).where(condition),
  ]);
  return { rows, total };
}

/** Customer-list summary tiles: who is active, new, owing, and without an area. */
export async function customerOverview() {
  const db = await getDb();
  const [row] = await db
    .select({
      active: sql<number>`count(*) filter (where ${c.isActive})`.mapWith(Number),
      inactive: sql<number>`count(*) filter (where not ${c.isActive})`.mapWith(Number),
      wholesale: sql<number>`count(*) filter (where ${c.isActive} and ${c.type} = 'wholesale')`.mapWith(Number),
      newThisMonth: sql<number>`count(*) filter (where ${c.createdAt} >= now() - interval '30 days')`.mapWith(Number),
      noArea: sql<number>`count(*) filter (where ${c.isActive} and ${c.areaId} is null)`.mapWith(Number),
      orderedThisMonth: sql<number>`count(*) filter (where ${c.isActive} and exists (select 1 from ${o} where ${col(o.customerId)} = ${col(c.id)} and ${col(o.status)} <> 'cancelled' and ${col(o.createdAt)} >= now() - interval '30 days'))`.mapWith(Number),
      owing: sql<number>`count(*) filter (where ${balance} > 0.005)`.mapWith(Number),
      receivable: sql<number>`coalesce(sum(greatest(${balance}, 0)), 0)`.mapWith(Number),
    })
    .from(c);
  return row;
}

export async function getCustomer(id: string) {
  if (!UUID_RE.test(id)) return null;
  const db = await getDb();
  const [row] = await db
    .select({
      customer: c,
      areaName: a.name,
      createdByName: sql<string | null>`(select ${col(e.fullName)} from ${u} join ${e} on ${col(e.id)} = ${col(u.employeeId)} where ${col(u.id)} = ${col(c.createdById)})`,
    })
    .from(c)
    .leftJoin(a, eq(a.id, c.areaId))
    .where(eq(c.id, id));
  if (!row) return null;

  const [stats] = await db
    .select({
      orders: sql<number>`count(*) filter (where ${o.status} <> 'cancelled')`.mapWith(Number),
      open: sql<number>`count(*) filter (where ${o.status} in ('draft','confirmed','assigned','out_for_delivery','failed'))`.mapWith(Number),
      delivered: sql<number>`count(*) filter (where ${o.status} in ('delivered','partially_delivered','closed'))`.mapWith(Number),
      // What was actually handed over (a partly delivered order counts only its delivered part).
      lifetimeValue: sql<number>`coalesce((select sum(${d.deliveredValue}) from ${d} where ${d.orderId} in (select ${o.id} from ${o} where ${o.customerId} = ${id})), 0)`.mapWith(Number),
      openValue: sql<number>`coalesce(sum(${o.total}) filter (where ${o.status} in ('confirmed','assigned','out_for_delivery','failed')), 0)`.mapWith(Number),
      firstOrderAt: sql<Date | null>`min(${o.createdAt})`.mapWith((v) => (v ? new Date(v) : null)),
    })
    .from(o)
    .where(and(eq(o.customerId, id),sql`not exists (select 1 from monthly_orders child where child.child_id = ${col(o.id)})`));

  return { ...row, stats };
}

/**
 * Every product the customer has received, from all their completed deliveries (monthly
 * sub-orders included): in how many completed orders it came, how much was delivered, and when last.
 */
export async function customerProducts(customerId: string) {
  const db = await getDb();
  const { deliveryItems: di, products: p } = schema;
  const rows = await db
    .select({
      productId: di.productId,
      name: sql<string>`max(${di.productName})`,
      sku: sql<string | null>`max(${p.sku})`,
      unit: di.unit,
      orders: sql<number>`count(distinct ${d.orderId})`.mapWith(Number),
      quantity: sql<number>`sum(${di.deliveredQuantity})`.mapWith(Number),
      lastAt: sql<Date | null>`max(${d.completedAt})`.mapWith((v) => (v ? new Date(v) : null)),
    })
    .from(di)
    .innerJoin(d, eq(d.id, di.deliveryId))
    .innerJoin(o, eq(o.id, d.orderId))
    .leftJoin(p, eq(p.id, di.productId))
    .where(and(eq(o.customerId, customerId), sql`${d.status} in ('delivered','partially_delivered')`, sql`${di.deliveredQuantity} > 0`))
    .groupBy(di.productId, di.unit)
    .orderBy(sql`count(distinct ${d.orderId}) desc`, sql`max(${di.productName})`);
  // Completed orders across all products (an order with several products counts once).
  const [all] = await db
    .select({ orders: sql<number>`count(distinct ${d.orderId})`.mapWith(Number) })
    .from(d)
    .innerJoin(o, eq(o.id, d.orderId))
    .where(and(eq(o.customerId, customerId), sql`${d.status} in ('delivered','partially_delivered')`));
  return { rows, orders: all?.orders ?? 0 };
}

export type CustomerPick = {
  routeId?: string | null;
  id: string;
  code: string;
  name: string;
  businessName: string | null;
  phone: string;
  address: string | null;
  areaId: string | null;
  areaName: string | null;
  type: "retail" | "wholesale";
  isActive: boolean;
};

const pickColumns = {
  routeId: c.routeId,
  id: c.id,
  code: c.code,
  name: c.name,
  businessName: c.businessName,
  phone: c.phone,
  address: c.address,
  areaId: c.areaId,
  areaName: a.name,
  type: c.type,
  isActive: c.isActive,
};

export async function searchCustomersQuick(q: string): Promise<CustomerPick[]> {
  const db = await getDb();
  return db.select(pickColumns).from(c).leftJoin(a, eq(a.id, c.areaId)).where(customerSearch(q)).orderBy(desc(c.isActive), asc(c.name)).limit(8);
}

export async function customerPick(id: string): Promise<CustomerPick | null> {
  if (!UUID_RE.test(id)) return null;
  const db = await getDb();
  const [row] = await db.select(pickColumns).from(c).leftJoin(a, eq(a.id, c.areaId)).where(eq(c.id, id));
  return row ?? null;
}

export async function customerStats() {
  const db = await getDb();
  const [row] = await db
    .select({ total: count(), active: sql<number>`count(*) filter (where ${c.isActive})`.mapWith(Number) })
    .from(c);
  return row;
}

/** The customer's delivery bills, newest first: total, paid when handed over, remaining. */
export async function customerDeliveryBills(customerId: string, limit = 10) {
  if (!UUID_RE.test(customerId)) return [];
  const db = await getDb();
  return db
    .select({
      id: d.id,
      number: d.number,
      orderNumber: o.number,
      status: d.status,
      completedAt: d.completedAt,
      total: d.deliveredValue,
      paid: d.collectedAmount,
      vehicle: schema.vehicles.registrationNo,
    })
    .from(d)
    .innerJoin(o, eq(o.id, d.orderId))
    .leftJoin(schema.vehicles, eq(schema.vehicles.id, d.vehicleId))
    .where(and(eq(o.customerId, customerId), sql`${d.status} in ('delivered','partially_delivered')`))
    .orderBy(desc(d.completedAt))
    .limit(limit);
}

/** Billed and paid to date (billed − paid = balance). */
export async function customerTotals(customerId: string) {
  if (!UUID_RE.test(customerId)) return { billed: 0, paid: 0 };
  const db = await getDb();
  const res = await db.execute<{ billed: string; paid: string }>(sql`select ${customerBilledSql(customerId)} as billed, ${customerPaidSql(customerId)} as paid`);
  const row = res.rows[0];
  return { billed: Math.round(Number(row?.billed ?? 0) * 100) / 100, paid: Math.round(Number(row?.paid ?? 0) * 100) / 100 };
}
