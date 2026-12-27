import "server-only";
import { and, asc, desc, eq, gt, gte, inArray, isNull, isNotNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema, type Transaction } from "@/lib/db";
import { customers, inquiries, type InquiryLine } from "@/lib/db/schema";
import type { CurrentUser } from "@/lib/auth/dal";
import { nextOrderNumber } from "@/lib/order-number";
import { postMovement, reserveOrderLines, StockError } from "@/lib/inventory";
import { assignInTransaction } from "@/lib/assign-delivery";
import { todayIso } from "@/lib/format";

const input = z.object({
  customerId: z.string().uuid(),
  subject: z.string().trim().min(1).max(120),
  details: z.string().trim().min(1).max(3000),
});

export async function recordInquiry(tx: Transaction, values: unknown, createdBy: string) {
  const parsed = input.safeParse(values);
  if (!parsed.success) return null;
  const [customer] = await tx.select({ id: customers.id }).from(customers)
    .where(and(eq(customers.id, parsed.data.customerId), eq(customers.isActive, true))).for("share");
  if (!customer) return null;
  const [row] = await tx.insert(inquiries).values({ ...parsed.data, createdBy }).returning();
  return row;
}

export async function setResolved(tx: Transaction, id: string, resolved: boolean) {
  if (!z.string().uuid().safeParse(id).success || typeof resolved !== "boolean") return null;
  const [row] = await tx.update(inquiries).set({ resolvedAt: resolved ? new Date() : null })
    .where(and(eq(inquiries.id, id), resolved ? isNull(inquiries.resolvedAt) : isNotNull(inquiries.resolvedAt)))
    .returning({ id: inquiries.id });
  return row;
}

/* ------------------------------------------------------------------ */
/* Damaged products: replace (new one on the next visit) or repair     */
/* ------------------------------------------------------------------ */


const { orders: o, orderItems: oi, routes: r, routeVisits: rv, teams: tt, vehicles: vv } = schema;

/**
 * The route a team visits this customer on: the customer's own route, else the route their latest
 * (monthly) order runs on, else the route of their latest delivery.
 */
export async function customerRouteId(db: Awaited<ReturnType<typeof getDb>> | Transaction, customerId: string) {
  const [own] = await db.select({ id: customers.routeId }).from(customers).where(eq(customers.id, customerId));
  if (own?.id) return own.id;
  const [plan] = await db.select({ id: o.planRouteId }).from(o)
    .where(and(eq(o.customerId, customerId), isNotNull(o.planRouteId), sql`${o.status} <> 'cancelled'`))
    .orderBy(desc(o.createdAt)).limit(1);
  if (plan?.id) return plan.id;
  const [visit] = await db.select({ id: rv.routeId }).from(schema.deliveries)
    .innerJoin(o, eq(o.id, schema.deliveries.orderId))
    .innerJoin(rv, and(eq(rv.vehicleId, schema.deliveries.vehicleId), eq(rv.visitDate, schema.deliveries.deliveryDate)))
    .where(and(eq(o.customerId, customerId), sql`${schema.deliveries.status} <> 'cancelled'`))
    .orderBy(desc(schema.deliveries.assignedAt)).limit(1);
  return visit?.id ?? null;
}

/** The customer's route and their orders with delivered products, for the inquiry form. */
export async function customerServiceContext(customerId: string) {
  if (!z.string().uuid().safeParse(customerId).success) return null;
  const db = await getDb();
  const [found] = await db.select({ id: customers.id }).from(customers).where(and(eq(customers.id, customerId), eq(customers.isActive, true)));
  if (!found) return null;
  const routeId = await customerRouteId(db, customerId);
  const [route] = routeId ? await db.select({ code: r.code, name: r.name }).from(r).where(eq(r.id, routeId)) : [];
  const customer = { routeId: route ? routeId : null, routeCode: route?.code, routeName: route?.name };
  const orders = await db
    .select({ id: o.id, number: o.number, date: o.deliveryDate, status: o.status, package: o.shipmentPackage })
    .from(o)
    .where(and(eq(o.customerId, customerId), sql`exists (select 1 from order_items x where x.order_id = ${o.id} and x.delivered_quantity > 0)`))
    .orderBy(desc(o.deliveryDate), desc(o.createdAt))
    .limit(30);
  const items = orders.length
    ? await db
        .select({ id: oi.id, orderId: oi.orderId, productId: oi.productId, name: oi.productName, sku: oi.sku, unit: oi.unit, delivered: oi.deliveredQuantity })
        .from(oi)
        .where(and(inArray(oi.orderId, orders.map((x) => x.id)), gt(oi.deliveredQuantity, 0)))
        .orderBy(asc(oi.productName))
    : [];
  const next = customer.routeId ? await nextVisit(db, customer.routeId) : null;
  return {
    route: customer.routeId ? { id: customer.routeId, code: customer.routeCode!, name: customer.routeName!, next: next?.date ?? null } : null,
    orders: orders.map((x) => ({ ...x, items: items.filter((i) => i.orderId === x.id) })),
  };
}

/** The route's next visit (today or later) that has a vehicle with an active crew. */
async function nextVisit(db: Awaited<ReturnType<typeof getDb>> | Transaction, routeId: string) {
  const [visit] = await db
    .select({ date: rv.visitDate, teamId: tt.id })
    .from(rv)
    .innerJoin(vv, eq(vv.id, rv.vehicleId))
    .innerJoin(tt, eq(tt.vehicleId, vv.id))
    .where(and(eq(rv.routeId, routeId), gte(rv.visitDate, todayIso()), eq(tt.isActive, true), eq(vv.isActive, true)))
    .orderBy(asc(rv.visitDate))
    .limit(1);
  return visit ?? null;
}

const serviceInput = z.object({
  customerId: z.string().uuid(),
  orderId: z.string().uuid(),
  action: z.enum(["replace", "repair"]),
  details: z.string().trim().max(3000).optional().default(""),
  lines: z.array(z.object({ orderItemId: z.string().uuid(), quantity: z.number().positive() })).min(1).max(50),
});

/**
 * A damaged product the customer has. Replace: a no-charge replacement order, booked on the route's next
 * visit, where the team also collects the old one. Repair: the team collects it, the office repairs it,
 * and it goes back on a visit from the next month.
 */
export async function recordServiceInquiry(tx: Transaction, values: unknown, actor: CurrentUser) {
  const parsed = serviceInput.safeParse(values);
  if (!parsed.success) throw new StockError("Choose the order, the damaged products and what to do.");
  const input = parsed.data;
  const [customer] = await tx.select().from(customers).where(and(eq(customers.id, input.customerId), eq(customers.isActive, true))).for("share");
  if (!customer) throw new StockError("Choose an active registered customer.");
  const routeId = await customerRouteId(tx, customer.id);
  if (!routeId) throw new StockError("Put this customer on a route first, so a team can visit them.");
  const [order] = await tx.select().from(o).where(eq(o.id, input.orderId));
  if (!order || order.customerId !== customer.id) throw new StockError("Choose one of this customer's orders.");
  const items = await tx.select().from(oi).where(and(eq(oi.orderId, order.id), inArray(oi.id, input.lines.map((l) => l.orderItemId))));
  if (new Set(input.lines.map((l) => l.orderItemId)).size !== input.lines.length) throw new StockError("Each product only once.");
  const lines: InquiryLine[] = input.lines.map((l) => {
    const item = items.find((i) => i.id === l.orderItemId);
    if (!item) throw new StockError("That product is not on the order.");
    if (l.quantity > item.deliveredQuantity + 0.0005) throw new StockError(`${item.productName}: only ${item.deliveredQuantity} ${item.unit} was delivered.`);
    return { orderItemId: item.id, productId: item.productId, name: item.productName, unit: item.unit, quantity: l.quantity };
  });
  const names = lines.map((l) => `${l.name} × ${l.quantity}`).join(", ");
  const [row] = await tx
    .insert(inquiries)
    .values({
      customerId: customer.id,
      orderId: order.id,
      routeId,
      action: input.action,
      stage: input.action === "replace" ? "deliver_new" : "collect",
      lines,
      subject: `${input.action === "replace" ? "Replace" : "Repair"} damaged: ${names}`.slice(0, 120),
      details: input.details || `Damaged product from ${order.number}.`,
      createdBy: actor.id,
    })
    .returning();
  let note = "";
  if (input.action === "replace") {
    const replacement = await createReplacement(tx, row.id, order, routeId, lines, actor);
    note = replacement.note;
  } else {
    const next = await nextVisit(tx, routeId);
    note = next ? `The team collects it on the next visit (${next.date}).` : "No visit is booked on the route yet — the team collects it on the next one.";
  }
  return { row, note };
}

async function createReplacement(tx: Transaction, inquiryId: string, order: typeof o.$inferSelect, routeId: string, lines: InquiryLine[], actor: CurrentUser) {
  const products = await tx.select().from(schema.products).where(inArray(schema.products.id, lines.map((l) => l.productId))).for("share");
  for (const l of lines) {
    const p = products.find((x) => x.id === l.productId);
    if (!p?.isActive || p.unit !== l.unit) throw new StockError(`${l.name} is no longer sold. Choose repair, or replace it from a new order.`);
  }
  const notes = `Replacement for damaged products on ${order.number} — collect the old product`;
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
      shipmentPackage: "Replacement",
      notes,
      subtotal: 0,
      lineDiscountTotal: 0,
      orderDiscount: 0,
      total: 0,
      createdById: actor.id,
      createdByName: actor.fullName,
    })
    .returning();
  await tx.insert(oi).values(
    lines.map((l) => {
      const p = products.find((x) => x.id === l.productId)!;
      return { orderId: created.id, productId: p.id, productName: p.name, sku: p.sku, unit: l.unit, quantity: l.quantity, unitPrice: 0, discount: 0, lineTotal: 0 };
    }),
  );
  await tx.insert(schema.orderStatusHistory).values({ orderId: created.id, fromStatus: null, toStatus: "confirmed", byId: actor.id, byName: actor.fullName, note: notes });
  await tx.update(inquiries).set({ replacementOrderId: created.id }).where(eq(inquiries.id, inquiryId));
  const shortages = await reserveOrderLines(tx, created.id);
  if (shortages.length) return { order: created, note: `${created.number} is waiting for stock; assign it to the route when stock arrives.` };
  const visit = await nextVisit(tx, routeId);
  if (!visit) return { order: created, note: `${created.number} created. No visit is booked on the route yet — assign it from the order.` };
  try {
    await assignInTransaction(tx, [created.id], visit.teamId, visit.date, actor);
    return { order: created, note: `${created.number} is on the route visit of ${visit.date}.` };
  } catch (error) {
    if (!(error instanceof StockError)) throw error;
    return { order: created, note: `${created.number} created. Assign it from the order: ${error.message}` };
  }
}

/** The replacement was handed over and the team took the old product: it now has to come back to the warehouse. */
export async function replacementDelivered(tx: Transaction, orderId: string, actor: { id: string; fullName: string }) {
  const [row] = await tx.select().from(inquiries).where(and(eq(inquiries.replacementOrderId, orderId), eq(inquiries.stage, "deliver_new"))).for("update");
  if (!row) return null;
  await tx.update(inquiries).set({ stage: "return_old", collectedAt: new Date(), collectedBy: actor.fullName }).where(eq(inquiries.id, row.id));
  return row;
}

export type Step = "collected" | "repaired" | "returned" | "warehouse";
const from: Record<Step, "collect" | "repairing" | "return" | "return_old"> = { collected: "collect", repaired: "repairing", returned: "return", warehouse: "return_old" };

/**
 * One step of the service work.
 * Repair: brought back from the customer (team) → fixed (office) → given to the customer on the next visit (team).
 * Replace: the old product was returned to the warehouse by the team → damaged stock.
 */
export async function repairStep(tx: Transaction, id: string, step: Step, actor: { id?: string; fullName: string }) {
  if (!z.string().uuid().safeParse(id).success) throw new StockError("This inquiry no longer exists.");
  const [row] = await tx.select().from(inquiries).where(eq(inquiries.id, id)).for("update");
  if (!row || row.action !== (step === "warehouse" ? "replace" : "repair")) throw new StockError(step === "warehouse" ? "This inquiry is not a replacement." : "This inquiry is not a repair.");
  if (row.stage !== from[step]) throw new StockError("This was already moved on. Refresh the page.");
  if (step === "warehouse") {
    if (!actor.id) throw new StockError("Sign in again.");
    for (const l of row.lines ?? [])
      await postMovement(tx, { productId: l.productId, type: "customer_return", quantity: 0, damagedQuantity: l.quantity, actor: { id: actor.id, fullName: actor.fullName }, reference: { type: "inquiry", id: row.id, number: "Inquiry" }, note: "Damaged product returned by the delivery team (replaced)" });
    const now = new Date();
    await tx.update(inquiries).set({ stage: "done", returnedAt: now, returnedBy: actor.fullName, resolvedAt: now }).where(eq(inquiries.id, id));
    return row;
  }
  const now = new Date();
  if (step === "collected") {
    await tx.update(inquiries).set({ stage: "repairing", collectedAt: now, collectedBy: actor.fullName }).where(eq(inquiries.id, id));
  } else if (step === "repaired") {
    await tx.update(inquiries).set({ stage: "return", repairedAt: now, repairedBy: actor.fullName }).where(eq(inquiries.id, id));
  } else {
    await tx.update(inquiries).set({ stage: "done", returnedAt: now, returnedBy: actor.fullName, resolvedAt: now }).where(eq(inquiries.id, id));
  }
  return row;
}

/** Service work for a team's visit: every route its vehicle visits that day. */
export async function serviceTasks(vehicleId: string, date: string) {
  const db = await getDb();
  const visits = await db.select({ routeId: rv.routeId }).from(rv).where(and(eq(rv.vehicleId, vehicleId), eq(rv.visitDate, date)));
  const rows = await db
    .select({ inquiry: inquiries, customer: customers.name, shop: customers.businessName, phone: customers.phone, address: customers.address, stop: customers.routeStop, orderNumber: o.number, route: r.code })
    .from(inquiries)
    .innerJoin(customers, eq(customers.id, inquiries.customerId))
    .leftJoin(o, eq(o.id, inquiries.orderId))
    .leftJoin(r, eq(r.id, inquiries.routeId))
    .where(or(
      visits.length ? and(inArray(inquiries.routeId, visits.map((v) => v.routeId)), inArray(inquiries.stage, ["deliver_new", "collect", "repairing", "return"])) : sql`false`,
      // The old product of a replacement rides with the team that delivered it until it is back at the warehouse.
      and(eq(inquiries.stage, "return_old"), sql`exists (select 1 from deliveries x where x.order_id = ${inquiries.replacementOrderId} and x.vehicle_id = ${vehicleId} and x.status in ('delivered','partially_delivered'))`),
    ))
    .orderBy(asc(customers.routeStop), asc(inquiries.createdAt));
  const replacements = rows.flatMap((x) => (x.inquiry.replacementOrderId ? [x.inquiry.replacementOrderId] : []));
  const trips = replacements.length
    ? await db.select({ id: schema.deliveries.id, orderId: schema.deliveries.orderId, number: schema.deliveries.number, status: schema.deliveries.status, date: schema.deliveries.deliveryDate, vehicleId: schema.deliveries.vehicleId })
        .from(schema.deliveries).where(and(inArray(schema.deliveries.orderId, replacements), sql`${schema.deliveries.status} <> 'cancelled'`))
    : [];
  return rows.map((x) => ({
    ...x,
    trip: trips.findLast((t) => t.orderId === x.inquiry.replacementOrderId) ?? null,
    // A repair waits at the office until it is fixed; everything else is for this visit.
    dueNow: x.inquiry.stage !== "repairing",
  }));
}
