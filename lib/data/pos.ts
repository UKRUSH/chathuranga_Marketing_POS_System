import "server-only";
import { and, asc, count, desc, eq, gt, gte, ilike, lte, or, sql, type SQL } from "drizzle-orm";
import type { CurrentUser, UserScope } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getDb, schema } from "@/lib/db";
import { addDaysIso } from "@/lib/format";
import { getMyTeam, isTeamScoped, myTeamIdSql } from "./delivery";
import { likePattern } from "./search";
import { unitRangesFor } from "./unit-barcodes";

export const SALE_PAGE_SIZE = 25;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const { sales: s, saleItems: si, products: p, vehicleStock: vs, vehicles: v, teams: t, discountApprovals: da } = schema;
const colomboDay = (column: typeof s.createdAt) => sql`(${column} at time zone 'Asia/Colombo')::date`;

/* ------------------------------------------------------------------ */
/* Which vehicle the POS sells from                                    */
/* ------------------------------------------------------------------ */

/**
 * A team member sells from their team's vehicle. Someone who isn't in a team but may manage
 * deliveries (Admin) can pick any team's vehicle.
 */
export async function posVehicle(user: CurrentUser, wantedVehicleId?: string) {
  const db = await getDb();
  const mine = await getMyTeam(user);
  const rows = await db
    .select({ teamId: t.id, teamName: t.name, teamActive: t.isActive, vehicleId: v.id, registrationNo: v.registrationNo, vehicleActive: v.isActive })
    .from(t)
    .innerJoin(v, eq(v.id, t.vehicleId))
    .where(eq(t.isActive, true))
    .orderBy(asc(t.name));
  if (mine) {
    const own = rows.find((r) => r.teamId === mine.teamId) ?? null;
    return { current: own, choices: own ? [own] : [], reason: own ? null : mine.isActive ? "Your team has no vehicle." : "Your team is deactivated." };
  }
  if (!can(user.role, "delivery.manage")) return { current: null, choices: [], reason: "You're not in a delivery team. Ask the office to add you to one." };
  const current = rows.find((r) => r.vehicleId === wantedVehicleId) ?? rows[0] ?? null;
  return { current, choices: rows, reason: current ? null : "No team has a vehicle yet." };
}

/** The products on the vehicle that can be sold now (free = on board − held for orders). */
export async function posProducts(vehicleId: string) {
  const db = await getDb();
  const rows = await db
    .select({
      id: p.id,
      name: p.name,
      sku: p.sku,
      barcode: p.barcode,
      unit: p.unit,
      sellingPrice: p.sellingPrice,
      minSellingPrice: p.minSellingPrice,
      isActive: p.isActive,
      free: sql<number>`${vs.onHand} - ${vs.reserved}`.mapWith(Number),
      coverFileId: sql<string | null>`(select ${schema.productImages.fileId} from ${schema.productImages} where ${schema.productImages.productId} = ${p.id} order by ${schema.productImages.sortOrder} limit 1)`,
    })
    .from(vs)
    .innerJoin(p, eq(p.id, vs.productId))
    .where(and(eq(vs.vehicleId, vehicleId), gt(sql`${vs.onHand} - ${vs.reserved}`, 0), eq(p.isActive, true)))
    .orderBy(asc(p.name));
  // Unit barcode blocks travel with the till, so scanning a unit's own label finds its product.
  const ranges = await unitRangesFor(rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, unitRanges: ranges.get(r.id) ?? [] }));
}

export type PosProduct = Awaited<ReturnType<typeof posProducts>>[number];

/* ------------------------------------------------------------------ */
/* Sales                                                               */
/* ------------------------------------------------------------------ */

/**
 * Office and Admin see every sale. A team leader sees the team's sales; a sales rep sees the
 * sales they made.
 */
export function saleScope(user: UserScope): SQL | undefined {
  if (!isTeamScoped(user)) return undefined;
  if (can(user.role, "discounts.authorize")) return sql`${s.teamId} = ${myTeamIdSql(user)}`;
  return eq(s.sellerId, user.id);
}

export type SaleFilters = { q?: string; status?: string; from?: string; to?: string; teamId?: string; customerId?: string; page: number; pageSize?: number };

function saleWhere(f: SaleFilters, user: CurrentUser) {
  const where: SQL[] = [];
  const scope = saleScope(user);
  if (scope) where.push(scope);
  if (f.status === "completed" || f.status === "voided") where.push(eq(s.status, f.status));
  if (f.from && DATE_RE.test(f.from)) where.push(gte(colomboDay(s.createdAt), sql`${f.from}::date`));
  if (f.to && DATE_RE.test(f.to)) where.push(lte(colomboDay(s.createdAt), sql`${f.to}::date`));
  if (f.teamId && UUID_RE.test(f.teamId)) where.push(eq(s.teamId, f.teamId));
  if (f.customerId && UUID_RE.test(f.customerId)) where.push(eq(s.customerId, f.customerId));
  if (f.q) where.push(or(ilike(s.number, likePattern(f.q)), ilike(s.customerName, likePattern(f.q)), ilike(s.sellerName, likePattern(f.q)), ilike(s.customerPhone, likePattern(f.q.replace(/\D/g, ""))))!);
  return where.length ? and(...where) : undefined;
}

export async function listSales(f: SaleFilters, user: CurrentUser) {
  const db = await getDb();
  const where = saleWhere(f, user);
  const size = f.pageSize ?? SALE_PAGE_SIZE;
  const [rows, [totals]] = await Promise.all([
    db
      .select({
        id: s.id,
        number: s.number,
        status: s.status,
        createdAt: s.createdAt,
        total: s.total,
        discountPercent: s.discountPercent,
        paymentMethod: s.paymentMethod,
        customerName: s.customerName,
        customerId: s.customerId,
        sellerName: s.sellerName,
        teamName: t.name,
        registrationNo: v.registrationNo,
        items: sql<number>`(select count(*) from ${si} where ${si.saleId} = ${s.id})`.mapWith(Number),
      })
      .from(s)
      .innerJoin(t, eq(t.id, s.teamId))
      .innerJoin(v, eq(v.id, s.vehicleId))
      .where(where)
      .orderBy(desc(s.createdAt))
      .limit(size)
      .offset((f.page - 1) * size),
    db
      .select({
        total: count(),
        value: sql<number>`coalesce(sum(${s.total}) filter (where ${s.status} = 'completed'), 0)`.mapWith(Number),
        completed: sql<number>`count(*) filter (where ${s.status} = 'completed')`.mapWith(Number),
      })
      .from(s)
      .where(where),
  ]);
  return { rows, total: totals.total, value: totals.value, completed: totals.completed };
}

export type SaleRow = Awaited<ReturnType<typeof listSales>>["rows"][number];

/**
 * Sales-page dashboard for the filtered period (same filters and scope as listSales):
 * payment split, cost (for profit), a timeline (by hour for one day, else by day) and top sellers.
 * Only completed sales count.
 */
export async function salesBreakdown(f: Omit<SaleFilters, "page" | "pageSize">, user: CurrentUser) {
  const db = await getDb();
  const done = and(saleWhere({ ...f, status: "completed", page: 1 }, user));
  const oneDay = !!f.from && f.from === f.to;
  const bucket = oneDay ? sql<number>`extract(hour from ${s.createdAt} at time zone 'Asia/Colombo')::int` : sql<string>`to_char(${colomboDay(s.createdAt)}, 'YYYY-MM-DD')`;
  const [[totals], timeline, sellers] = await Promise.all([
    db
      .select({
        cash: sql<number>`coalesce(sum(${s.total}) filter (where ${s.paymentMethod} = 'cash'), 0)`.mapWith(Number),
        card: sql<number>`coalesce(sum(${s.total}) filter (where ${s.paymentMethod} = 'card'), 0)`.mapWith(Number),
        credit: sql<number>`coalesce(sum(${s.total}) filter (where ${s.paymentMethod} = 'credit'), 0)`.mapWith(Number),
        cost: sql<number>`coalesce(sum(${s.costTotal}), 0)`.mapWith(Number),
        /** Off the list price (same basis as discountPercent): total × pct ÷ (100 − pct). */
        discounts: sql<number>`coalesce(sum(case when ${s.discountPercent} > 0 and ${s.discountPercent} < 100 then ${s.total} * ${s.discountPercent} / (100 - ${s.discountPercent}) else 0 end), 0)`.mapWith((x) => Math.round(Number(x) * 100) / 100),
        customers: sql<number>`count(distinct ${s.customerId})`.mapWith(Number),
        walkIns: sql<number>`count(*) filter (where ${s.customerId} is null)`.mapWith(Number),
      })
      .from(s)
      .where(done),
    db
      .select({ bucket, count: count(), value: sql<number>`coalesce(sum(${s.total}), 0)`.mapWith(Number) })
      .from(s)
      .where(done)
      .groupBy(bucket)
      .orderBy(bucket),
    db
      .select({ sellerName: s.sellerName, count: count(), value: sql<number>`coalesce(sum(${s.total}), 0)`.mapWith(Number) })
      .from(s)
      .where(done)
      .groupBy(s.sellerName)
      .orderBy(desc(sql`coalesce(sum(${s.total}), 0)`))
      .limit(5),
  ]);
  return { ...totals, oneDay, timeline: timeline.map((r) => ({ bucket: String(r.bucket), count: r.count, value: r.value })), sellers };
}

export async function getSale(id: string, user: CurrentUser) {
  if (!UUID_RE.test(id)) return null;
  const db = await getDb();
  const [row] = await db
    .select({ sale: s, teamName: t.name, registrationNo: v.registrationNo })
    .from(s)
    .innerJoin(t, eq(t.id, s.teamId))
    .innerJoin(v, eq(v.id, s.vehicleId))
    .where(and(eq(s.id, id), saleScope(user)));
  if (!row) return null;
  const [items, approvals] = await Promise.all([
    db.select().from(si).where(eq(si.saleId, id)).orderBy(asc(si.productName)),
    db.select().from(da).where(eq(da.saleId, id)),
  ]);
  return { ...row, items, approval: approvals[0] ?? null };
}

/** For the customer's receipt link — no sign-in, so only receipt fields are returned. */
export async function getSaleByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const db = await getDb();
  const [sale] = await db
    .select({
      id: s.id,
      number: s.number,
      status: s.status,
      createdAt: s.createdAt,
      customerName: s.customerName,
      sellerName: s.sellerName,
      paymentMethod: s.paymentMethod,
      subtotal: s.subtotal,
      lineDiscountTotal: s.lineDiscountTotal,
      saleDiscount: s.saleDiscount,
      total: s.total,
      cashReceived: s.cashReceived,
      changeGiven: s.changeGiven,
      paidAtSale: s.paidAtSale,
      registrationNo: v.registrationNo,
    })
    .from(s)
    .innerJoin(v, eq(v.id, s.vehicleId))
    .where(eq(s.publicToken, token));
  if (!sale) return null;
  const items = await db
    .select({ id: si.id, productName: si.productName, unit: si.unit, quantity: si.quantity, unitPrice: si.unitPrice, discount: si.discount, lineTotal: si.lineTotal })
    .from(si)
    .where(eq(si.saleId, sale.id))
    .orderBy(asc(si.productName));
  return { ...sale, items };
}

export type ReceiptData = NonNullable<Awaited<ReturnType<typeof getSaleByToken>>>;

/* ------------------------------------------------------------------ */
/* Summaries                                                           */
/* ------------------------------------------------------------------ */

export async function salesSummary(today: string, user: UserScope) {
  const db = await getDb();
  const monthStart = `${today.slice(0, 7)}-01`;
  const [row] = await db
    .select({
      todayCount: sql<number>`count(*) filter (where ${colomboDay(s.createdAt)} = ${today}::date and ${s.status} = 'completed')`.mapWith(Number),
      todayValue: sql<number>`coalesce(sum(${s.total}) filter (where ${colomboDay(s.createdAt)} = ${today}::date and ${s.status} = 'completed'), 0)`.mapWith(Number),
      monthValue: sql<number>`coalesce(sum(${s.total}) filter (where ${colomboDay(s.createdAt)} >= ${monthStart}::date and ${s.status} = 'completed'), 0)`.mapWith(Number),
      todayVoided: sql<number>`count(*) filter (where ${colomboDay(s.createdAt)} = ${today}::date and ${s.status} = 'voided')`.mapWith(Number),
    })
    .from(s)
    .where(saleScope(user));
  return row;
}

/** Sales value per seller for a team over the last 30 days (team page). */
export async function teamSalesBySeller(teamId: string, today: string) {
  const db = await getDb();
  return db
    .select({
      sellerId: s.sellerId,
      count: sql<number>`count(*)`.mapWith(Number),
      value: sql<number>`coalesce(sum(${s.total}), 0)`.mapWith(Number),
    })
    .from(s)
    .where(and(eq(s.teamId, teamId), eq(s.status, "completed"), gte(colomboDay(s.createdAt), sql`${addDaysIso(today, -29)}::date`)))
    .groupBy(s.sellerId);
}

/** POS sales from one vehicle on one day (daily vehicle report). */
export async function vehicleDaySales(vehicleId: string, date: string) {
  const db = await getDb();
  const [row] = await db
    .select({
      count: sql<number>`count(*) filter (where ${s.status} = 'completed')`.mapWith(Number),
      value: sql<number>`coalesce(sum(${s.total}) filter (where ${s.status} = 'completed'), 0)`.mapWith(Number),
      cash: sql<number>`coalesce(sum(${s.total}) filter (where ${s.status} = 'completed' and ${s.paymentMethod} = 'cash'), 0)`.mapWith(Number),
      credit: sql<number>`coalesce(sum(${s.total}) filter (where ${s.status} = 'completed' and ${s.paymentMethod} = 'credit'), 0)`.mapWith(Number),
      /** Paid at the till (the rest went on the customer's account). */
      paid: sql<number>`coalesce(sum(${s.paidAtSale}) filter (where ${s.status} = 'completed'), 0)`.mapWith(Number),
      voided: sql<number>`count(*) filter (where ${s.status} = 'voided')`.mapWith(Number),
    })
    .from(s)
    .where(and(eq(s.vehicleId, vehicleId), sql`${colomboDay(s.createdAt)} = ${date}::date`));
  return row;
}
