import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { dayCrew } from "@/lib/day-crew";
import { roundQty } from "@/lib/products";
import { docMoney, orderMoneyColumns } from "@/lib/payments";

const { routes: r, routeVisits: rv, customers: c, orders: o, orderItems: oi, deliveries: d, deliveryItems: di, vehicles: v, samples: sm, products: p } = schema;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

type Line = { productId: string; name: string; sku: string | null; unit: string; quantity: number };

/** Adds up lines per product, largest first by name. */
function totals(lines: Line[]) {
  const map = new Map<string, Line & { drops: number }>();
  for (const l of lines) {
    const key = l.productId + "|" + l.unit;
    const row = map.get(key) ?? { ...l, quantity: 0, drops: 0 };
    row.quantity = roundQty(row.quantity + l.quantity);
    row.drops++;
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Everything for one day of a route: the vehicle and its crew, what to load (deliveries for the
 * route that day), orders still waiting to be assigned, and samples issued to its customers that day.
 */
export async function routeDay(routeId: string, date: string) {
  if (!UUID_RE.test(routeId) || !DATE_RE.test(date)) return null;
  const db = await getDb();
  const [route] = await db.select().from(r).where(eq(r.id, routeId));
  if (!route) return null;
  const [visit] = await db
    .select({ vehicleId: rv.vehicleId, registrationNo: v.registrationNo, status: v.status, isActive: v.isActive, type: v.type })
    .from(rv)
    .leftJoin(v, eq(v.id, rv.vehicleId))
    .where(and(eq(rv.routeId, routeId), eq(rv.visitDate, date)));
  const crew = visit?.vehicleId ? await dayCrew(visit.vehicleId, date) : { custom: false, members: [] };

  // An order is on this route if its plan runs on it, else if its customer is on it,
  // or if its delivery went out on this route's visit.
  const onRoute = sql`(${o.planRouteId} = ${routeId} or (${o.planRouteId} is null and ${c.routeId} = ${routeId})
    or exists (select 1 from ${rv} x where x.route_id = ${routeId} and x.vehicle_id = ${d.vehicleId} and x.visit_date = ${d.deliveryDate}))`;
  const trips = await db
    .select({
      id: d.id, number: d.number, status: d.status, onVehicle: d.onVehicle, vehicleId: d.vehicleId, failureReason: d.failureReason, note: d.note,
      orderId: o.id, orderNumber: o.number, total: o.total, address: o.deliveryAddress, phone: o.contactPhone, packageName: o.shipmentPackage,
      customer: c.name, shop: c.businessName, code: c.code, stop: c.routeStop, months: o.peopleCount, notes: o.notes,
      collected: d.collectedAmount, deliveredValue: d.deliveredValue,
      // The plan this delivery belongs to: a monthly sub-order bills its original order.
      planId: sql<string>`coalesce((select m.parent_id from monthly_orders m where m.child_id = ${o.id}), ${o.id})`,
    })
    .from(d)
    .innerJoin(o, eq(o.id, d.orderId))
    .innerJoin(c, eq(c.id, o.customerId))
    .where(and(eq(d.deliveryDate, date), sql`${d.status} <> 'cancelled'`, onRoute))
    .orderBy(sql`${c.routeStop} asc nulls last`, asc(c.name));
  const tripItems = trips.length
    ? await db
        .select({ deliveryId: di.deliveryId, productId: di.productId, name: di.productName, unit: di.unit, quantity: di.quantity, delivered: di.deliveredQuantity, sku: p.sku })
        .from(di)
        .leftJoin(p, eq(p.id, di.productId))
        .where(inArray(di.deliveryId, trips.map((t) => t.id)))
        .orderBy(asc(di.productName))
    : [];

  // Confirmed for this day on this route but not on a delivery yet.
  const waiting = await db
    .select({ orderId: o.id, number: o.number, customer: c.name, shop: c.businessName, stop: c.routeStop })
    .from(o)
    .innerJoin(c, eq(c.id, o.customerId))
    .where(and(eq(o.deliveryDate, date), eq(o.status, "confirmed"),
      sql`(${o.planRouteId} = ${routeId} or (${o.planRouteId} is null and ${c.routeId} = ${routeId}))`))
    .orderBy(sql`${c.routeStop} asc nulls last`);
  const waitingItems = waiting.length
    ? await db.select({ orderId: oi.orderId, productId: oi.productId, name: oi.productName, sku: oi.sku, unit: oi.unit, quantity: sql<number>`${oi.quantity} - ${oi.deliveredQuantity}`.mapWith(Number) })
        .from(oi).where(inArray(oi.orderId, waiting.map((w) => w.orderId)))
    : [];

  // Samples issued that day to customers on this route (or issued as part of it).
  const issued = await db
    .select({ id: sm.id, number: sm.number, status: sm.status, packageName: sm.packageName, lines: sm.lines, customer: sm.customer, issuer: sm.issuer, issuedAt: sm.issuedAt, deliveredAt: sm.deliveredAt })
    .from(sm)
    .leftJoin(c, eq(c.id, sm.customerId))
    .where(and(isNull(sm.deletedAt),
      sql`(${sm.issuedAt} at time zone 'Asia/Colombo')::date = ${date}::date`,
      // On the route: the customer's route, the route saved with the sample, or (customers with no route) their plan's route.
      sql`(${c.routeId} = ${routeId} or ${sm.customer}->>'routeCode' = ${route.code}
        or (${c.routeId} is null and exists (select 1 from orders po where po.customer_id = ${sm.customerId} and po.plan_route_id = ${routeId} and po.status <> 'cancelled')))`))
    .orderBy(asc(sm.number));
  const skus = issued.length
    ? await db.select({ id: p.id, sku: p.sku }).from(p).where(inArray(p.id, [...new Set(issued.flatMap((s) => s.lines.map((l) => l.productId)))]))
    : [];
  const sampleLines: Line[] = issued.flatMap((s) => s.lines.map((l) => ({ productId: l.productId, name: l.name, unit: l.unit, quantity: l.quantity, sku: skus.find((x) => x.id === l.productId)?.sku ?? null })));

  // Money per plan (order or monthly plan): total, paid, unverified.
  const planIds = [...new Set(trips.map((t) => t.planId))];
  const plans = planIds.length
    ? await db.select({ id: o.id, number: o.number, total: o.total, months: o.peopleCount, ...orderMoneyColumns() }).from(o).where(inArray(o.id, planIds))
    : [];
  const deliveries = trips.map((t) => {
    const plan = plans.find((x) => x.id === t.planId);
    const money = plan ? docMoney(plan) : null;
    const remaining = plan && money ? Math.max(0, Math.round((plan.total - money.returned - money.paid - money.pending) * 100) / 100) : 0;
    const monthly = plan && plan.months > 1;
    // What the crew collects: one month's share for a monthly plan, else what is left on the order.
    const instalment = monthly ? Math.round((plan.total / plan.months) * 100) / 100 : remaining;
    return {
      ...t,
      items: tripItems.filter((i) => i.deliveryId === t.id),
      payment: {
        planNumber: plan?.number ?? t.orderNumber,
        monthly: !!monthly,
        months: plan?.months ?? 1,
        planTotal: plan?.total ?? t.total,
        paid: money?.paid ?? 0,
        pending: money?.pending ?? 0,
        remaining,
        toCollect: Math.min(remaining, instalment),
      },
      packageLabel: t.packageName ?? (monthly ? "Original package" : null),
    };
  });
  const products = totals(tripItems);
  const samples = totals(sampleLines);
  // Combined load: deliveries + samples, per product.
  const combined = totals([...tripItems, ...sampleLines]).map((row) => ({
    ...row,
    orders: products.find((x) => x.productId === row.productId && x.unit === row.unit)?.quantity ?? 0,
    samples: samples.find((x) => x.productId === row.productId && x.unit === row.unit)?.quantity ?? 0,
  }));
  return {
    route,
    date,
    vehicle: visit?.vehicleId ? { id: visit.vehicleId, registrationNo: visit.registrationNo!, status: visit.status!, isActive: !!visit.isActive, type: visit.type } : null,
    visit: !!visit,
    crew: crew.members,
    customCrew: crew.custom,
    deliveries,
    products,
    waiting: waiting.map((w) => ({ ...w, items: waitingItems.filter((i) => i.orderId === w.orderId && i.quantity > 0) })),
    samples: issued,
    sampleProducts: samples,
    combined,
    loaded: deliveries.filter((x) => x.onVehicle).length,
    toCollect: Math.round(deliveries.filter((x) => x.status !== "delivered" && x.status !== "failed").reduce((sum, x) => sum + x.payment.toCollect, 0) * 100) / 100,
    collected: Math.round(deliveries.reduce((sum, x) => sum + (x.collected ?? 0), 0) * 100) / 100,
  };
}

export type RouteDay = NonNullable<Awaited<ReturnType<typeof routeDay>>>;

/**
 * What should come back to the warehouse after the trip, kept apart: the delivery products not
 * handed over (failed, short or never finished deliveries) and the samples not delivered.
 */
export function routeDayReturns(day: RouteDay) {
  type Back = { productId: string; name: string; sku: string | null; unit: string; loaded: number; delivered: number; back: number };
  const byProduct = new Map<string, Back>();
  const add = (l: { productId: string; name: string; sku: string | null; unit: string }, loaded: number, delivered: number) => {
    const key = l.productId + "|" + l.unit;
    const row = byProduct.get(key) ?? { productId: l.productId, name: l.name, sku: l.sku, unit: l.unit, loaded: 0, delivered: 0, back: 0 };
    row.loaded = roundQty(row.loaded + loaded);
    row.delivered = roundQty(row.delivered + delivered);
    row.back = roundQty(row.loaded - row.delivered);
    byProduct.set(key, row);
  };
  const finished = (status: string) => status === "delivered" || status === "partially_delivered" || status === "failed";
  const drops = day.deliveries.map((x) => {
    // A delivery not finished yet: nothing handed over so far.
    const lines = x.items.map((i) => ({ ...i, handed: finished(x.status) ? i.delivered : 0 }));
    for (const l of lines) add(l, l.quantity, l.handed);
    return { ...x, missing: lines.filter((l) => l.quantity - l.handed > 0.0005).map((l) => ({ name: l.name, unit: l.unit, quantity: roundQty(l.quantity - l.handed) })) };
  });
  const products = [...byProduct.values()].sort((a, b) => a.name.localeCompare(b.name));
  return {
    products,
    /** Delivery products to count back (samples are checked on their own). */
    toReturn: products.filter((x) => x.back > 0.0005),
    drops: drops.filter((x) => x.missing.length),
    /** Samples not handed to the customer: still out, or already returned to inventory. */
    samples: day.samples.filter((s) => !s.deliveredAt && (s.status === "issued" || s.status === "returned")),
    open: drops.filter((x) => !finished(x.status)).length,
  };
}

/** What the store recorded at the unload of a route day (see `route_unload_checks`). */
export async function unloadChecks(routeId: string, date: string) {
  if (!UUID_RE.test(routeId) || !DATE_RE.test(date)) return { products: new Map<string, UnloadProductCheck>(), samples: new Map<string, UnloadSampleCheck>() };
  const db = await getDb();
  const u = schema.routeUnloadChecks;
  const rows = await db.select().from(u).where(and(eq(u.routeId, routeId), eq(u.visitDate, date)));
  const products = new Map<string, UnloadProductCheck>();
  const samples = new Map<string, UnloadSampleCheck>();
  for (const r of rows) {
    const by = { name: r.checkedByName, at: r.checkedAt };
    if (r.kind === "product" && r.productId) products.set(r.productId + "|" + r.unit, { counted: r.counted, expected: r.expected, by });
    if (r.kind === "sample" && r.sampleId && r.sampleResult) samples.set(r.sampleId, { result: r.sampleResult, by });
  }
  return { products, samples };
}
export type UnloadProductCheck = { counted: number; expected: number; by: { name: string; at: Date } };
export type UnloadSampleCheck = { result: "returned" | "missing"; by: { name: string; at: Date } };

/**
 * The unload check put together: each delivery product with what was counted (and how many are
 * missing), each sample returned / missing / not checked yet, and the list of what is missing.
 */
export function unloadResult(back: ReturnType<typeof routeDayReturns>, checks: Awaited<ReturnType<typeof unloadChecks>>) {
  const products = back.toReturn.map((x) => {
    const check = checks.products.get(x.productId + "|" + x.unit) ?? null;
    const missing = check ? roundQty(Math.max(0, x.back - check.counted)) : 0;
    const extra = check ? roundQty(Math.max(0, check.counted - x.back)) : 0;
    return { ...x, check, missing, extra };
  });
  const samples = back.samples.map((s) => {
    const check = checks.samples.get(s.id) ?? null;
    // Returned from anywhere (here or the Samples page) counts as back in inventory.
    const state = s.status === "returned" ? ("returned" as const) : check?.result === "missing" ? ("missing" as const) : ("pending" as const);
    return { ...s, check, state };
  });
  const missing = [
    ...products.filter((x) => x.missing > 0).map((x) => ({ kind: "product" as const, key: x.productId + x.unit, name: x.name, sku: x.sku, unit: x.unit, quantity: x.missing, from: "Deliveries" })),
    ...samples.filter((s) => s.state === "missing").flatMap((s) => s.lines.map((l) => ({ kind: "sample" as const, key: s.id + l.productId, name: l.name, sku: null, unit: l.unit, quantity: l.quantity, from: `Sample SMP-${s.number}` }))),
  ];
  return {
    products,
    samples,
    missing,
    productsChecked: products.length > 0 && products.every((x) => x.check),
    samplesChecked: samples.every((s) => s.state !== "pending"),
  };
}
