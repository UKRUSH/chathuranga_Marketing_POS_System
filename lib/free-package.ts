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

/*
 * Free package at the end of an order that came with a sample.
 * Once nothing is outstanding on the order (fully paid, no unverified payments):
 *  - a sample the customer still holds can be kept as the free package, or returned for a new package;
 *  - a sample used for a month earns a new package.
 * A new package must be worth at least the sample; the customer pays only the difference.
 */

type Actor = { id: string; fullName: string };
const round2 = (n: number) => Math.round(n * 100) / 100;
const { orders: o, samples: sm, monthlyOrders: m, products: p, inventoryPackages: pkg } = schema;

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

export async function freePackageState(orderId: string) {
  const db = await getDb();
  const [row] = await db.select({ order: o, money: orderMoneyColumns() }).from(o).where(eq(o.id, orderId));
  if (!row) return null;
  const [child] = await db.select({ id: m.parentId }).from(m).where(eq(m.childId, orderId));
  if (child) return null;
  const [sample] = await db.select().from(sm).where(and(eq(sm.orderId, orderId), isNull(sm.deletedAt)));
  if (!sample) return null;
  const freeOrder = sample.freeOrderId
    ? (await db.select({ id: o.id, number: o.number, total: o.total, status: o.status, packageName: o.shipmentPackage }).from(o).where(eq(o.id, sample.freeOrderId)))[0] ?? null
    : null;
  const base = { sample: { id: sample.id, number: sample.number, status: sample.status, packageName: sample.packageName }, freeOrder };
  if (freeOrder || sample.status === "free") return { ...base, stage: "done" as const };
  if (sample.status !== "issued" && sample.status !== "used") return null;

  const money = docMoney(row.money);
  const outstanding = orderBalance(row.order.total, money.returned, money.paid);
  const ready = outstanding === 0 && money.pending === 0 && row.order.status !== "cancelled";
  if (!ready) return { ...base, stage: "waiting" as const, outstanding, pending: money.pending };

  const sampleValue = (await price(db, sample.lines)).total;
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
      return { id: x.id, version: x.version, name: "PKG-" + x.number + " / " + x.name, total, available, difference: round2(Math.max(0, total - sampleValue)) };
    })
    .filter((x) => x.available)
    .sort((a, b) => a.total - b.total);
  return { ...base, stage: "ready" as const, sampleValue, packages };
}

/** Checked again inside the transaction, with the order and sample locked. */
async function lockReady(tx: Transaction, orderId: string) {
  const [order] = await tx.select().from(o).where(eq(o.id, orderId)).for("update");
  if (!order || order.status === "cancelled") throw new StockError("This order no longer exists.");
  const [child] = await tx.select({ id: m.parentId }).from(m).where(eq(m.childId, orderId));
  if (child) throw new StockError("Use the original order.");
  const [sample] = await tx.select().from(sm).where(and(eq(sm.orderId, orderId), isNull(sm.deletedAt))).for("update");
  if (!sample) throw new StockError("This order has no sample.");
  if (sample.freeOrderId || sample.status === "free") throw new StockError("The free package for this order was already given.");
  if (sample.status !== "issued" && sample.status !== "used") throw new StockError("SMP-" + sample.number + " was returned. No free package is due.");
  const money = await lockedDue(tx, { orderId });
  if (money.pending > 0 || orderBalance(order.total, money.returned, money.paid) > 0) throw new StockError("The outstanding must be zero with no unverified payments.");
  return { order, sample };
}

/** The customer keeps the sample they still hold as the free package. */
export async function keepSampleFree(tx: Transaction, orderId: string, actor: Actor) {
  const { order, sample } = await lockReady(tx, orderId);
  if (sample.status !== "issued") throw new StockError("SMP-" + sample.number + " was used for a month. Send a new package instead.");
  const [row] = await tx.update(sm).set({ status: "free", completedAt: new Date(), completedBy: actor.id, handler: actor.fullName }).where(eq(sm.id, sample.id)).returning();
  await tx.insert(schema.orderStatusHistory).values({ orderId, fromStatus: order.status, toStatus: order.status, byId: actor.id, byName: actor.fullName, note: "Free package: customer keeps sample SMP-" + sample.number });
  return row;
}

/**
 * Send a new package as the free package. A sample still with the customer comes back to stock first.
 * The package must be worth at least the sample; the new order charges only the difference.
 */
export async function sendFreePackage(tx: Transaction, orderId: string, choice: { id: string; version: string; difference: number }, actor: Actor) {
  const { order, sample } = await lockReady(tx, orderId);
  const [pack] = await tx.select().from(pkg).where(and(eq(pkg.id, choice.id), eq(packageVersion, choice.version), sql`not ${packageLocked}`)).for("share");
  if (!pack) throw new StockError("Package changed or unavailable. Refresh the order.");
  const sampleValue = (await price(tx, sample.lines)).total;
  const priced = await price(tx, pack.lines, true);
  if (priced.items.some((i) => !i.product.isActive)) throw new StockError("The package has an inactive product.");
  if (priced.total + 0.005 < sampleValue) throw new StockError(`Choose a package worth at least the sample (${sampleValue.toFixed(2)}).`);
  const difference = round2(priced.total - sampleValue);
  if (Math.abs(difference - choice.difference) > 0.005) throw new StockError("Prices changed. Refresh the order and check the amount again.");

  if (sample.status === "issued") await move(tx, sample, actor, 1);
  const note = `Free package for ${order.number} (SMP-${sample.number}${sample.status === "issued" ? " returned" : " used"}) — ${pack.name}${difference > 0 ? `, customer pays the difference` : ""}`;
  const [created] = await tx
    .insert(o)
    .values({
      number: await nextOrderNumber(tx),
      customerId: order.customerId,
      status: "confirmed",
      confirmedAt: new Date(),
      deliveryDate: todayIso(),
      deliveryAddress: order.deliveryAddress,
      areaId: order.areaId,
      contactPhone: order.contactPhone,
      shipmentPackage: pack.name,
      notes: note,
      subtotal: priced.total,
      lineDiscountTotal: 0,
      orderDiscount: sampleValue,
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
  await tx
    .update(sm)
    .set({ freeOrderId: created.id, ...(sample.status === "issued" ? { status: "returned" as const, completedAt: new Date(), completedBy: actor.id, handler: actor.fullName } : {}) })
    .where(eq(sm.id, sample.id));
  return { order: created, difference, shortages };
}
