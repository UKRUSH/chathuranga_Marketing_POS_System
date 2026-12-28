import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb, schema, type Database, type Transaction } from "@/lib/db";
import type { PackageLine } from "@/lib/db/schema";
import { nextOrderNumber } from "@/lib/order-number";
import { orderBalance } from "@/lib/order-amounts";
import { docMoney, lockedDue, orderMoneyColumns } from "@/lib/payments";
import { packageLocked, packageVersion } from "@/lib/inventory-packages";
import { reserveOrderLines, StockError } from "@/lib/inventory";
import { move } from "@/lib/samples";
import { todayIso } from "@/lib/format";
import { scheduleDate } from "@/lib/order-month";
import { monthOf, scheduledVisit } from "@/lib/route-labels";
import { routeRules } from "@/lib/route-schedule";

/*
 * Free package for a plan order: one that came with a sample, or any plan of FREE_AFTER_MONTHS months or more.
 * It is shown on the order from the start, and can be given once FREE_AFTER_MONTHS months of the plan have
 * passed (from the 7th plan month on) and the order is fully paid (nothing outstanding, no unverified payments):
 *  - a sample the customer still holds can be kept as the free package, or returned for a new package;
 *  - a sample used for a month earns a new package;
 *  - a plan without a sample earns a new package.
 * A new package must be worth at least the base package (the sample, or else the order's own monthly
 * package); the customer pays only the difference. It goes out in any month from the unlock month on,
 * on that month's route visit. The free order points back to the plan (orders.free_for_order_id).
 */

export const FREE_AFTER_MONTHS = 6;
/** How many upcoming months are offered for sending the free package. */
const SEND_MONTHS = 12;

type Actor = { id: string; fullName: string };
const round2 = (n: number) => Math.round(n * 100) / 100;
const { orders: o, samples: sm, monthlyOrders: m, products: p, inventoryPackages: pkg } = schema;

type Order = typeof o.$inferSelect;

/**
 * The month the free package unlocks, and the dates it can be sent on: the route visit of each month
 * from the unlock month on that is still ahead (today or later).
 */
async function sendDates(db: Database | Transaction, order: Order) {
  const start = order.planStart ?? order.deliveryDate;
  const unlockMonth = monthOf(scheduleDate(start, FREE_AFTER_MONTHS));
  const [customer] = await db.select({ routeId: schema.customers.routeId }).from(schema.customers).where(eq(schema.customers.id, order.customerId));
  const rules = await routeRules(db, order.planRouteId ?? customer?.routeId ?? null);
  const today = todayIso();
  const dates: string[] = [];
  for (let k = FREE_AFTER_MONTHS; dates.length < SEND_MONTHS && k < FREE_AFTER_MONTHS + 1200; k++) {
    const slot = scheduleDate(start, k);
    if (monthOf(slot) < monthOf(today)) continue;
    const date = scheduledVisit(slot, rules, start);
    if (date >= today) dates.push(date);
  }
  return { unlockMonth, unlocked: monthOf(today) >= unlockMonth, dates };
}

/** Lines priced at today's selling prices. */
async function price(db: Database | Transaction, lines: PackageLine[], lock = false) {
  if (!lines.length) throw new StockError("The package has no products.");
  const query = db.select().from(p).where(inArray(p.id, lines.map((l) => l.productId))).orderBy(p.id);
  const rows = await (lock ? query.for("share") : query);
  const items = lines.map((l) => {
    const product = rows.find((r) => r.id === l.productId);
    if (!product || product.unit !== l.unit || !(l.quantity > 0)) throw new StockError("Check the product and unit for " + l.name + ".");
    return { product, line: l, lineTotal: round2(l.quantity * product.sellingPrice) };
  });
  return { items, total: round2(items.reduce((s, i) => s + i.lineTotal, 0)) };
}

export type FreePackageState = Awaited<ReturnType<typeof freePackageState>>;

type Sample = typeof sm.$inferSelect;

/** Whether this order earns a free package, and what it is measured against. Null when it doesn't. */
async function eligibility(db: Database | Transaction, order: Order, sample: Sample | undefined) {
  if (order.status === "cancelled" || order.status === "draft" || order.freeForOrderId) return null;
  const [child] = await db.select({ id: m.parentId }).from(m).where(eq(m.childId, order.id));
  if (child) return null;
  if (sample) return sample.status === "issued" || sample.status === "used" || sample.status === "free" || sample.freeOrderId ? { sample } : null;
  return order.peopleCount >= FREE_AFTER_MONTHS ? { sample: null } : null;
}

/** The value a new free package must reach: the sample, or the order's own monthly package. */
async function baseValue(db: Database | Transaction, orderId: string, sample: Sample | null) {
  if (sample) return (await price(db, sample.lines)).total;
  const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
  return (await price(db, items.map((i) => ({ productId: i.productId, quantity: i.quantity, unit: i.unit, name: i.productName })))).total;
}

export async function freePackageState(orderId: string) {
  const db = await getDb();
  const [row] = await db.select({ order: o, money: orderMoneyColumns() }).from(o).where(eq(o.id, orderId));
  if (!row) return null;
  const [found] = await db.select().from(sm).where(and(eq(sm.orderId, orderId), isNull(sm.deletedAt)));
  const fit = await eligibility(db, row.order, found);
  if (!fit) return null;
  const { sample } = fit;
  const freeOrders = await db.select({ id: o.id, number: o.number, total: o.total, status: o.status, packageName: o.shipmentPackage }).from(o)
    .where(sample?.freeOrderId ? sql`${o.id} = ${sample.freeOrderId} or ${o.freeForOrderId} = ${orderId}` : eq(o.freeForOrderId, orderId));
  const freeOrder = freeOrders[0] ?? null;
  const base = { sample: sample ? { id: sample.id, number: sample.number, status: sample.status, packageName: sample.packageName } : null, freeOrder };
  if (freeOrder || sample?.status === "free") return { ...base, stage: "done" as const };

  const money = docMoney(row.money);
  const outstanding = orderBalance(row.order.total, money.returned, money.paid);
  const timing = await sendDates(db, row.order);
  // Shown from the start so staff know a free package is due; it can be given once both conditions are met.
  const conditions = { sixMonths: timing.unlocked, unlockMonth: timing.unlockMonth, paid: outstanding <= 0 && money.pending <= 0, outstanding, pending: money.pending };
  const stage = conditions.sixMonths && conditions.paid ? ("ready" as const) : ("waiting" as const);

  let value: number;
  try {
    value = await baseValue(db, orderId, sample);
  } catch (e) {
    if (e instanceof StockError) return { ...base, stage: "blocked" as const, message: e.message, conditions };
    throw e;
  }
  const options = await db.select({ id: pkg.id, number: pkg.number, name: pkg.name, version: packageVersion, lines: pkg.lines }).from(pkg).where(sql`not ${packageLocked}`);
  const ids = [...new Set(options.flatMap((x) => x.lines.map((l) => l.productId)))];
  const products = ids.length ? await db.select({ id: p.id, price: p.sellingPrice, unit: p.unit, active: p.isActive }).from(p).where(inArray(p.id, ids)) : [];
  const packages = options
    .map((x) => {
      let total = 0;
      let available = x.lines.length > 0;
      for (const l of x.lines) {
        const prod = products.find((r) => r.id === l.productId);
        if (!prod?.active || prod.unit !== l.unit) available = false;
        else total += l.quantity * prod.price;
      }
      total = round2(total);
      return { id: x.id, version: x.version, name: "PKG-" + x.number + " / " + x.name, total, available, difference: round2(Math.max(0, total - value)) };
    })
    .filter((x) => x.available)
    .sort((a, b) => a.total - b.total);
  return { ...base, stage, conditions, baseValue: value, baseName: sample ? "SMP-" + sample.number + " / " + sample.packageName : row.order.shipmentPackage ?? "Monthly package", packages, dates: timing.dates };
}

/** Checked again inside the transaction, with the order and sample locked. */
async function lockReady(tx: Transaction, orderId: string) {
  const [order] = await tx.select().from(o).where(eq(o.id, orderId)).for("update");
  if (!order || order.status === "cancelled") throw new StockError("This order no longer exists.");
  const [found] = await tx.select().from(sm).where(and(eq(sm.orderId, orderId), isNull(sm.deletedAt))).for("update");
  const fit = await eligibility(tx, order, found);
  if (!fit) throw new StockError(found ? "SMP-" + found.number + " was returned. No free package is due." : "This order has no free package.");
  const { sample } = fit;
  const [given] = await tx.select({ id: o.id }).from(o).where(eq(o.freeForOrderId, orderId));
  if (given || sample?.freeOrderId || sample?.status === "free") throw new StockError("The free package for this order was already given.");
  const timing = await sendDates(tx, order);
  if (!timing.unlocked) throw new StockError(`The free package is available after ${FREE_AFTER_MONTHS} months, from ${timing.unlockMonth}.`);
  const money = await lockedDue(tx, { orderId });
  if (money.pending > 0 || orderBalance(order.total, money.returned, money.paid) > 0) throw new StockError("The order must be fully paid, with no unverified payments.");
  return { order, sample, dates: timing.dates };
}

/** The customer keeps the sample they still hold as the free package. */
export async function keepSampleFree(tx: Transaction, orderId: string, actor: Actor) {
  const { order, sample } = await lockReady(tx, orderId);
  if (!sample) throw new StockError("This order has no sample. Send a package instead.");
  if (sample.status !== "issued") throw new StockError("SMP-" + sample.number + " was used for a month. Send a new package instead.");
  const [row] = await tx.update(sm).set({ status: "free", completedAt: new Date(), completedBy: actor.id, handler: actor.fullName }).where(eq(sm.id, sample.id)).returning();
  await tx.insert(schema.orderStatusHistory).values({ orderId, fromStatus: order.status, toStatus: order.status, byId: actor.id, byName: actor.fullName, note: "Free package: customer keeps sample SMP-" + sample.number });
  return row;
}

/**
 * Send a new package as the free package. A sample still with the customer comes back to stock first.
 * The package must be worth at least the base package; the new order charges only the difference.
 */
export async function sendFreePackage(tx: Transaction, orderId: string, choice: { id: string; version: string; difference: number; date: string }, actor: Actor) {
  const { order, sample, dates } = await lockReady(tx, orderId);
  if (!dates.includes(choice.date)) throw new StockError("The route date changed. Refresh the order and choose the month again.");
  const [pack] = await tx.select().from(pkg).where(and(eq(pkg.id, choice.id), eq(packageVersion, choice.version), sql`not ${packageLocked}`)).for("share");
  if (!pack) throw new StockError("Package changed or unavailable. Refresh the order.");
  const value = await baseValue(tx, orderId, sample);
  const priced = await price(tx, pack.lines, true);
  if (priced.items.some((i) => !i.product.isActive)) throw new StockError("The package has an inactive product.");
  if (priced.total + 0.005 < value) throw new StockError(`Choose a package worth at least ${sample ? "the sample" : "the order's package"} (${value.toFixed(2)}).`);
  const difference = round2(priced.total - value);
  if (Math.abs(difference - choice.difference) > 0.005) throw new StockError("Prices changed. Refresh the order and check the amount again.");

  if (sample?.status === "issued") await move(tx, sample, actor, 1);
  const from = sample ? ` (SMP-${sample.number}${sample.status === "issued" ? " returned" : " used"})` : "";
  const note = `Free package for ${order.number}${from} — ${pack.name}, send ${choice.date}${difference > 0 ? `, customer pays the difference` : ""}`;
  const [created] = await tx
    .insert(o)
    .values({
      number: await nextOrderNumber(tx),
      customerId: order.customerId,
      freeForOrderId: order.id,
      status: "confirmed",
      confirmedAt: new Date(),
      deliveryDate: choice.date,
      deliveryAddress: order.deliveryAddress,
      areaId: order.areaId,
      contactPhone: order.contactPhone,
      shipmentPackage: pack.name,
      notes: note,
      subtotal: priced.total,
      lineDiscountTotal: 0,
      orderDiscount: value,
      total: difference,
      createdById: actor.id,
      createdByName: actor.fullName,
    })
    .returning();
  await tx.insert(schema.orderItems).values(
    priced.items.map((i) => ({ orderId: created.id, productId: i.product.id, productName: i.product.name, sku: i.product.sku, unit: i.line.unit, quantity: i.line.quantity, unitPrice: i.product.sellingPrice, discount: 0, lineTotal: i.lineTotal })),
  );
  const shortages = await reserveOrderLines(tx, created.id);
  await tx.insert(schema.orderStatusHistory).values({ orderId: created.id, fromStatus: null, toStatus: "confirmed", byId: actor.id, byName: actor.fullName, note });
  await tx.insert(schema.orderStatusHistory).values({ orderId, fromStatus: order.status, toStatus: order.status, byId: actor.id, byName: actor.fullName, note: "Free package sent as " + created.number });
  if (sample)
    await tx
      .update(sm)
      .set({ freeOrderId: created.id, ...(sample.status === "issued" ? { status: "returned" as const, completedAt: new Date(), completedBy: actor.id, handler: actor.fullName } : {}) })
      .where(eq(sm.id, sample.id));
  return { order: created, difference, shortages };
}
