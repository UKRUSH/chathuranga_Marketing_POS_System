"use server";

import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { audit } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { canWorkOnTeam } from "@/lib/data/delivery";
import { routeDayTeam } from "@/lib/data/routes";
import { getDb, schema, type Transaction } from "@/lib/db";
import type { OrderStatus } from "@/lib/db/schema";
import { FAILURE_REASONS } from "@/lib/delivery-labels";
import { formatDate, formatMoney, todayIso } from "@/lib/format";
import { changeReservations, nextDocumentNumber, postMovement, StockError } from "@/lib/inventory";
import { notify } from "@/lib/notifications";
import { assertCreditLimit, createPayment, PaymentError } from "@/lib/payments";
import { postVehicleMovement } from "@/lib/vehicle-stock";
import { ASSIGNABLE_STATUSES, ORDER_STATUS } from "@/lib/order-labels";
import { formatQty, parseMoney, parseQuantity, roundQty } from "@/lib/products";
import type { FormState } from "@/lib/validation";

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });
const round2 = (n: number) => Math.round(n * 100) / 100;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Business-rule failures inside a transaction (rolled back, shown to the user). */
class DeliveryError extends Error {}

function refresh(paths: { orderIds?: string[]; deliveryId?: string; teamId?: string } = {}) {
  invalidate("deliveries", "orders", "stock", "fleet", "customers", "money", "notifications");
  revalidatePath("/deliveries", "layout");
  revalidatePath("/orders", "layout");
  revalidatePath("/teams", "layout");
  revalidatePath("/vehicles", "layout");
  revalidatePath("/inventory", "layout");
  revalidatePath("/customers", "layout");
  revalidatePath("/dashboard");
  for (const id of paths.orderIds ?? []) revalidatePath(`/orders/${id}`);
  if (paths.deliveryId) revalidatePath(`/deliveries/${paths.deliveryId}`);
  if (paths.teamId) revalidatePath(`/teams/${paths.teamId}`);
}

async function addHistory(tx: Transaction, orderId: string, from: OrderStatus, to: OrderStatus, user: CurrentUser, note: string) {
  await tx.insert(schema.orderStatusHistory).values({ orderId, fromStatus: from, toStatus: to, note, byId: user.id, byName: user.fullName });
}

function fail(error: unknown): FormState {
  if (error instanceof DeliveryError || error instanceof StockError || error instanceof PaymentError) return { status: "error", message: error.message };
  throw error;
}

/* ------------------------------------------------------------------ */
/* Assignment (office)                                                 */
/* ------------------------------------------------------------------ */

/**
 * Gives orders to a team for a delivery date. Confirmed and failed orders get a new delivery;
 * an order already assigned to another team (not yet on the road) is moved. The reserved stock
 * stays reserved throughout.
 */
export async function assignOrders(orderIds: string[], teamId: string, date: string): Promise<FormState> {
  const auth = await authorizeAction("delivery.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  const ids = [...new Set(orderIds)].filter((id) => UUID_RE.test(id));
  if (!ids.length) return { status: "error", message: "Choose at least one order." };
  if (ids.length > 300) return { status: "error", message: "Assign at most 300 orders at a time." };
  if (!UUID_RE.test(teamId)) return { status: "error", message: "Choose a team." };
  if (!DATE_RE.test(date)) return { status: "error", message: "Choose the delivery date." };
  if (date < todayIso()) return { status: "error", message: "The delivery date can't be in the past." };

  const db = await getDb();
  let assigned = 0;
  let skipped = 0;
  let warning = "";
  let teamName = "";
  try {
    await db.transaction(async (tx) => {
      const [team] = await tx
        .select({ team: schema.teams, vehicle: schema.vehicles })
        .from(schema.teams)
        .leftJoin(schema.vehicles, eq(schema.vehicles.id, schema.teams.vehicleId))
        .where(eq(schema.teams.id, teamId))
        .for("share", { of: schema.teams });
      if (!team) throw new DeliveryError("This team no longer exists.");
      if (!team.team.isActive) throw new DeliveryError(`${team.team.name} is deactivated.`);
      teamName = team.team.name;
      if (!team.vehicle) warning = ` ${teamName} has no vehicle yet.`;
      else if (team.vehicle.status === "maintenance") warning = ` Note: ${team.vehicle.registrationNo} is in maintenance — it can't start the run until it's back.`;

      // Lock in a fixed order so two people assigning overlapping orders can't deadlock.
      const orders = await tx.select().from(schema.orders).where(inArray(schema.orders.id, ids)).orderBy(asc(schema.orders.id)).for("update");
      if (orders.length !== ids.length) throw new DeliveryError("Some orders no longer exist. Reload and try again.");

      const active = await tx
        .select()
        .from(schema.deliveries)
        .where(and(inArray(schema.deliveries.orderId, ids), inArray(schema.deliveries.status, ["assigned", "out_for_delivery"])));
      const activeByOrder = new Map(active.map((d) => [d.orderId, d]));

      // Check everything before taking any delivery numbers (sequences don't roll back).
      const problems: string[] = [];
      const loaded = await tx
        .select({ orderId: schema.deliveries.orderId, registrationNo: schema.vehicles.registrationNo })
        .from(schema.deliveries)
        .leftJoin(schema.vehicles, eq(schema.vehicles.id, schema.deliveries.vehicleId))
        .where(and(inArray(schema.deliveries.orderId, ids), eq(schema.deliveries.onVehicle, true)));
      const loadedByOrder = new Map(loaded.map((l) => [l.orderId, l.registrationNo]));
      // Orders confirmed with too little stock wait until the warehouse can fill them.
      const shortLines = await tx
        .select({ orderId: schema.orderItems.orderId, name: schema.orderItems.productName, unit: schema.orderItems.unit, short: sql<number>`${schema.orderItems.quantity} - ${schema.orderItems.reservedQuantity}`.mapWith(Number) })
        .from(schema.orderItems)
        .where(and(inArray(schema.orderItems.orderId, ids), sql`${schema.orderItems.quantity} > ${schema.orderItems.reservedQuantity}`));
      const shortByOrder = new Map<string, string[]>();
      for (const l of shortLines) shortByOrder.set(l.orderId, [...(shortByOrder.get(l.orderId) ?? []), `${l.name} ${formatQty(l.short, l.unit)}`]);
      for (const o of orders) {
        const current = activeByOrder.get(o.id);
        if (o.status === "confirmed" && shortByOrder.has(o.id)) {
          problems.push(`${o.number} is waiting for stock (${shortByOrder.get(o.id)!.join(", ")} still to fill).`);
          continue;
        }
        if (loadedByOrder.has(o.id)) {
          problems.push(`${o.number}'s goods are still on ${loadedByOrder.get(o.id) ?? "a vehicle"} — send it again after that vehicle's return is checked.`);
          continue;
        }
        if (o.status === "out_for_delivery" || current?.status === "out_for_delivery") problems.push(`${o.number} is already out for delivery.`);
        else if (o.status !== "assigned" && !ASSIGNABLE_STATUSES.includes(o.status)) problems.push(`${o.number} is ${ORDER_STATUS[o.status].label.toLowerCase()}.`);
      }
      if (problems.length) throw new DeliveryError(problems.join(" "));

      const items = await tx.select().from(schema.orderItems).where(inArray(schema.orderItems.orderId, ids));
      const newNumbers: string[] = [];
      for (const o of orders) {
        const current = activeByOrder.get(o.id);
        if (current && current.teamId === teamId && current.deliveryDate === date) {
          skipped++;
          continue;
        }
        if (current) {
          await tx
            .update(schema.deliveries)
            .set({ status: "cancelled", note: `Moved to ${teamName}`, updatedAt: new Date() })
            .where(eq(schema.deliveries.id, current.id));
        }
        const lines = items
          .filter((i) => i.orderId === o.id)
          .map((i) => ({ ...i, remaining: roundQty(i.quantity - i.deliveredQuantity) }))
          .filter((i) => i.remaining > 0);
        if (!lines.length) throw new DeliveryError(`${o.number} has nothing left to deliver.`);

        const number = await nextDocumentNumber(tx, "delivery");
        const [delivery] = await tx
          .insert(schema.deliveries)
          .values({
            number,
            orderId: o.id,
            teamId,
            vehicleId: team.vehicle?.id ?? null,
            deliveryDate: date,
            assignedById: user.id,
            assignedByName: user.fullName,
          })
          .returning({ id: schema.deliveries.id });
        await tx.insert(schema.deliveryItems).values(
          lines.map((l) => ({ deliveryId: delivery.id, orderItemId: l.id, productId: l.productId, productName: l.productName, unit: l.unit, quantity: l.remaining })),
        );

        const moved = o.deliveryDate !== date;
        await tx
          .update(schema.orders)
          .set({ status: "assigned", deliveryDate: date, updatedAt: new Date() })
          .where(eq(schema.orders.id, o.id));
        const note = [
          current ? `Moved to ${teamName}` : `Assigned to ${teamName}`,
          `(${number}${team.vehicle ? ` · ${team.vehicle.registrationNo}` : ""})`,
          moved ? `— delivery date changed from ${formatDate(o.deliveryDate)} to ${formatDate(date)}` : "",
        ]
          .filter(Boolean)
          .join(" ");
        await addHistory(tx, o.id, o.status, "assigned", user, note);
        await audit(
          {
            actor: actorOf(user),
            action: "delivery.assign",
            entityType: "delivery",
            entityId: delivery.id,
            summary: `${current ? "Moved" : "Assigned"} order ${o.number} to ${teamName} for ${formatDate(date)} (${number})`,
            metadata: { orderId: o.id, teamId, deliveryDate: date, previousDeliveryId: current?.id ?? null },
          },
          tx,
        );
        newNumbers.push(o.number);
        assigned++;
      }
      if (newNumbers.length) {
        await notify(tx, {
          type: "delivery.assigned",
          title: newNumbers.length === 1 ? `Order ${newNumbers[0]} assigned to ${teamName}` : `${newNumbers.length} orders assigned to ${teamName}`,
          body: `Deliver on ${formatDate(date)}${newNumbers.length > 1 ? ` · ${newNumbers.slice(0, 6).join(", ")}${newNumbers.length > 6 ? "…" : ""}` : ""}`,
          href: date === todayIso() ? "/deliveries/today" : `/deliveries?team=${teamId}`,
          to: { teamId },
          actor: user,
        });
      }
    });
  } catch (error) {
    return fail(error);
  }
  refresh({ orderIds: ids, teamId });
  if (!assigned) return { status: "success", message: `Already with ${teamName} for that day — nothing changed.` };
  return {
    status: "success",
    message: `${assigned} order${assigned === 1 ? "" : "s"} assigned to ${teamName} for ${formatDate(date)}.${skipped ? ` ${skipped} already there.` : ""}${warning}`,
  };
}

/** Takes an order back from its team before it leaves; it returns to Confirmed (stock still reserved). */
export async function unassignDelivery(deliveryId: string): Promise<FormState> {
  const auth = await authorizeAction("delivery.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  const db = await getDb();
  let orderId = "";
  let message = "";
  try {
    await db.transaction(async (tx) => {
      const [delivery] = await tx.select().from(schema.deliveries).where(eq(schema.deliveries.id, deliveryId)).for("update");
      if (!delivery) throw new DeliveryError("This delivery no longer exists.");
      if (delivery.status !== "assigned") {
        throw new DeliveryError(delivery.status === "out_for_delivery" ? "It's already on the vehicle — the team must record the outcome." : "Only deliveries that haven't left can be withdrawn.");
      }
      if (delivery.onVehicle) throw new DeliveryError("Its goods are already loaded on the vehicle. Take it back after the vehicle's return has been checked.");
      const [order] = await tx.select().from(schema.orders).where(eq(schema.orders.id, delivery.orderId)).for("update");
      const [team] = await tx.select({ name: schema.teams.name }).from(schema.teams).where(eq(schema.teams.id, delivery.teamId));
      orderId = order.id;
      await tx.update(schema.deliveries).set({ status: "cancelled", note: "Withdrawn by the office", updatedAt: new Date() }).where(eq(schema.deliveries.id, deliveryId));
      await tx.update(schema.orders).set({ status: "confirmed", updatedAt: new Date() }).where(eq(schema.orders.id, order.id));
      await addHistory(tx, order.id, order.status, "confirmed", user, `Taken back from ${team.name} (${delivery.number}) — stock still reserved`);
      await audit(
        { actor: actorOf(user), action: "delivery.unassign", entityType: "delivery", entityId: deliveryId, summary: `Withdrew order ${order.number} from ${team.name} (${delivery.number})` },
        tx,
      );
      message = `${order.number} taken back from ${team.name}. It's waiting for a team again.`;
    });
  } catch (error) {
    return fail(error);
  }
  refresh({ orderIds: [orderId], deliveryId });
  return { status: "success", message };
}

/* ------------------------------------------------------------------ */
/* The run (team)                                                      */
/* ------------------------------------------------------------------ */

/** Loads today's (and overdue) assigned deliveries onto the vehicle and puts it on the road. */
export async function startRun(teamId: string): Promise<FormState> {
  const auth = await authorizeAction();
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  if (!UUID_RE.test(teamId) || !(await canWorkOnTeam(user, teamId))) return { status: "error", message: "You can only start your own team's run." };
  const today = todayIso();
  const db = await getDb();
  let count = 0;
  let orderIds: string[] = [];
  try {
    await db.transaction(async (tx) => {
      const [team] = await tx.select().from(schema.teams).where(eq(schema.teams.id, teamId)).for("update");
      if (!team?.isActive) throw new DeliveryError("This team is not active.");
      let vehicleLabel = "";
      if (team.vehicleId) {
        const [vehicle] = await tx.select().from(schema.vehicles).where(eq(schema.vehicles.id, team.vehicleId)).for("update");
        if (vehicle.status === "maintenance") throw new DeliveryError(`${vehicle.registrationNo} is in maintenance. Ask the office to mark it available first.`);
        vehicleLabel = vehicle.registrationNo;
        await tx.update(schema.vehicles).set({ status: "on_trip", updatedAt: new Date() }).where(eq(schema.vehicles.id, vehicle.id));
      }
      const due = await tx
        .select()
        .from(schema.deliveries)
        .where(and(eq(schema.deliveries.teamId, teamId), eq(schema.deliveries.status, "assigned"), lte(schema.deliveries.deliveryDate, today)))
        .orderBy(asc(schema.deliveries.orderId))
        .for("update");
      if (!due.length) throw new DeliveryError("There are no assigned deliveries for today.");
      const now = new Date();
      await tx
        .update(schema.deliveries)
        .set({ status: "out_for_delivery", dispatchedAt: now, vehicleId: team.vehicleId, updatedAt: now })
        .where(inArray(schema.deliveries.id, due.map((d) => d.id)));
      orderIds = due.map((d) => d.orderId);
      const orders = await tx.select().from(schema.orders).where(inArray(schema.orders.id, orderIds)).orderBy(asc(schema.orders.id)).for("update");
      await tx.update(schema.orders).set({ status: "out_for_delivery", updatedAt: now }).where(inArray(schema.orders.id, orderIds));
      for (const o of orders) {
        const d = due.find((x) => x.orderId === o.id)!;
        await addHistory(tx, o.id, o.status, "out_for_delivery", user, `${team.name} left${vehicleLabel ? ` in ${vehicleLabel}` : ""} (${d.number})`);
      }
      await audit(
        {
          actor: actorOf(user),
          action: "delivery.dispatch",
          entityType: "team",
          entityId: teamId,
          summary: `${team.name} started its run with ${due.length} deliver${due.length === 1 ? "y" : "ies"}${vehicleLabel ? ` in ${vehicleLabel}` : ""}`,
          metadata: { deliveryIds: due.map((d) => d.id), vehicleId: team.vehicleId },
        },
        tx,
      );
      count = due.length;
    });
  } catch (error) {
    return fail(error);
  }
  refresh({ orderIds, teamId });
  return { status: "success", message: `Run started — ${count} deliver${count === 1 ? "y" : "ies"} on the road. Drive safe!` };
}

/** Back at the depot: the vehicle is available again once every delivery has an outcome. */
export async function endTrip(teamId: string): Promise<FormState> {
  const auth = await authorizeAction();
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  if (!UUID_RE.test(teamId) || !(await canWorkOnTeam(user, teamId))) return { status: "error", message: "You can only end your own team's trip." };
  const db = await getDb();
  let message = "";
  try {
    await db.transaction(async (tx) => {
      const [team] = await tx.select().from(schema.teams).where(eq(schema.teams.id, teamId)).for("update");
      if (!team) throw new DeliveryError("This team no longer exists.");
      const [{ out }] = await tx
        .select({ out: sql<number>`count(*)`.mapWith(Number) })
        .from(schema.deliveries)
        .where(and(eq(schema.deliveries.teamId, teamId), eq(schema.deliveries.status, "out_for_delivery")));
      if (out > 0) throw new DeliveryError(`${out} deliver${out === 1 ? "y is" : "ies are"} still out. Mark each one delivered or not delivered first.`);
      if (!team.vehicleId) {
        message = "Trip ended.";
        return;
      }
      const [vehicle] = await tx.select().from(schema.vehicles).where(eq(schema.vehicles.id, team.vehicleId)).for("update");
      if (vehicle.status !== "on_trip") throw new DeliveryError(`${vehicle.registrationNo} isn't on a trip.`);
      await tx.update(schema.vehicles).set({ status: "available", updatedAt: new Date() }).where(eq(schema.vehicles.id, vehicle.id));
      await audit(
        { actor: actorOf(user), action: "delivery.trip_end", entityType: "team", entityId: teamId, summary: `${team.name} ended its trip — ${vehicle.registrationNo} available` },
        tx,
      );
      message = `Trip ended — ${vehicle.registrationNo} is available.`;
    });
  } catch (error) {
    return fail(error);
  }
  refresh({ teamId });
  return { status: "success", message };
}

/* ------------------------------------------------------------------ */
/* Outcomes (team)                                                     */
/* ------------------------------------------------------------------ */

async function lockForOutcome(tx: Transaction, deliveryId: string, user: CurrentUser) {
  const [delivery] = await tx.select().from(schema.deliveries).where(eq(schema.deliveries.id, deliveryId)).for("update");
  if (!delivery) throw new DeliveryError("This delivery no longer exists.");
  if (!(await canWorkOnTeam(user, delivery.teamId, tx))) throw new DeliveryError("You can only update your own team's deliveries.");
  if (delivery.status !== "assigned" && delivery.status !== "out_for_delivery") {
    throw new DeliveryError("This delivery already has an outcome. Reload the page.");
  }
  const [order] = await tx.select().from(schema.orders).where(eq(schema.orders.id, delivery.orderId)).for("update");
  return { delivery, order };
}

/**
 * Takes delivered goods out of stock. Goods loaded onto the vehicle (Part 6) leave the vehicle's
 * stock; goods delivered without a loading leave the warehouse. Either way the order's
 * reservation for everything sent is released — what wasn't handed over becomes free stock
 * (on the vehicle it comes back with the end-of-day return).
 */
async function consumeOrderStock(
  tx: Transaction,
  lines: { productId: string; sent: number; delivered: number }[],
  ref: { orderId: string; orderNumber: string; deliveryId: string; deliveryNumber: string; customer: string; vehicleId: string | null; onVehicle: boolean },
  user: CurrentUser,
) {
  const sorted = [...lines].sort((a, b) => a.productId.localeCompare(b.productId));
  if (ref.onVehicle && ref.vehicleId) {
    for (const l of sorted) {
      await postVehicleMovement(tx, {
        vehicleId: ref.vehicleId,
        productId: l.productId,
        type: "order_delivery",
        quantity: -l.delivered,
        reservedChange: -l.sent,
        reference: { type: "delivery", id: ref.deliveryId, number: ref.deliveryNumber },
        note: `${ref.orderNumber} — ${ref.customer}`,
        actor: user,
      });
    }
    await tx.update(schema.deliveries).set({ onVehicle: false }).where(eq(schema.deliveries.id, ref.deliveryId));
    return;
  }
  await changeReservations(
    tx,
    lines.map((l) => ({ productId: l.productId, quantity: l.sent })),
    "release",
  );
  for (const l of sorted) {
    if (l.delivered <= 0) continue;
    await postMovement(tx, {
      productId: l.productId,
      type: "order_delivery",
      quantity: -l.delivered,
      consumesReservation: true,
      reference: { type: "order", id: ref.orderId, number: ref.orderNumber },
      note: `${ref.deliveryNumber} — ${ref.customer}`,
      actor: user,
    });
  }
}

export type DeliveryOutcomeInput = {
  lines: { itemId: string; delivered: string }[];
  receiverName: string;
  note: string;
  /** Money collected at the door (Part 8). Omitted = the full value in cash. */
  payment?: { method: "cash" | "card" | "cheque" | "none"; amount: string; chequeNo?: string; chequeDate?: string; bankName?: string; reference?: string };
};

/** Records what was handed over. All of it → Delivered; some of it → Partly delivered. */
export async function completeDelivery(deliveryId: string, input: DeliveryOutcomeInput): Promise<FormState> {
  const auth = await authorizeAction();
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  if (!UUID_RE.test(deliveryId)) return { status: "error", message: "Delivery not found." };
  const receiverName = String(input.receiverName ?? "").trim();
  const note = String(input.note ?? "").trim().slice(0, 500) || null;
  if (receiverName.length < 2) return { status: "error", message: "Enter the name of the person who received the goods.", fieldErrors: { receiverName: ["Who received the goods?"] } };
  if (receiverName.length > 80) return { status: "error", message: "The receiver's name is too long." };

  const db = await getDb();
  let orderId = "";
  let message = "";
  try {
    await db.transaction(async (tx) => {
      const { delivery, order } = await lockForOutcome(tx, deliveryId, user);
      orderId = order.id;
      const items = await tx
        .select({ item: schema.deliveryItems, orderItem: schema.orderItems })
        .from(schema.deliveryItems)
        .leftJoin(schema.orderItems, eq(schema.orderItems.id, schema.deliveryItems.orderItemId))
        .where(eq(schema.deliveryItems.deliveryId, deliveryId));

      const given = new Map((Array.isArray(input.lines) ? input.lines : []).map((l) => [String(l.itemId), String(l.delivered ?? "")]));
      const errors: string[] = [];
      const lines = items.map(({ item, orderItem }) => {
        const text = given.get(item.id);
        const delivered = text === undefined || text.trim() === "" ? Number.NaN : parseQuantity(text, item.unit);
        if (Number.isNaN(delivered)) errors.push(`${item.productName}: enter the quantity handed over (0 if none).`);
        else if (delivered > item.quantity) errors.push(`${item.productName}: only ${formatQty(item.quantity, item.unit)} was sent.`);
        if (!orderItem) errors.push(`${item.productName}: the order was changed. Ask the office to re-assign it.`);
        return { item, orderItem, delivered: Number.isNaN(delivered) ? 0 : delivered };
      });
      if (errors.length) throw new DeliveryError(errors.join(" "));
      const totalDelivered = lines.reduce((s, l) => s + l.delivered, 0);
      if (totalDelivered <= 0) throw new DeliveryError("Nothing was handed over — use “Not delivered” instead and give the reason.");
      const full = lines.every((l) => l.delivered === l.item.quantity);

      const [customer] = await tx.select({ name: schema.customers.name, businessName: schema.customers.businessName }).from(schema.customers).where(eq(schema.customers.id, order.customerId));
      await consumeOrderStock(
        tx,
        lines.map((l) => ({ productId: l.item.productId, sent: l.item.quantity, delivered: l.delivered })),
        {
          orderId: order.id,
          orderNumber: order.number,
          deliveryId: delivery.id,
          deliveryNumber: delivery.number,
          customer: customer.businessName ?? customer.name,
          vehicleId: delivery.vehicleId,
          onVehicle: delivery.onVehicle,
        },
        user,
      );

      // Value handed over: each line at its net price, less its share of the order discount.
      const netBeforeOrderDiscount = order.subtotal - order.lineDiscountTotal;
      const factor = netBeforeOrderDiscount > 0 ? order.total / netBeforeOrderDiscount : 1;
      let value = 0;
      for (const l of lines) {
        const oi = l.orderItem!;
        value += oi.quantity > 0 ? (l.delivered * oi.lineTotal) / oi.quantity : 0;
        await tx.update(schema.deliveryItems).set({ deliveredQuantity: l.delivered }).where(eq(schema.deliveryItems.id, l.item.id));
        await tx
          .update(schema.orderItems)
          .set({ deliveredQuantity: roundQty(oi.deliveredQuantity + l.delivered) })
          .where(eq(schema.orderItems.id, oi.id));
      }
      const deliveredValue = round2(value * factor);

      const now = new Date();
      const status = full ? "delivered" : "partially_delivered";
      await tx
        .update(schema.deliveries)
        .set({ status, receiverName, note, deliveredValue, completedAt: now, completedById: user.id, completedByName: user.fullName, updatedAt: now })
        .where(eq(schema.deliveries.id, deliveryId));
      await tx.update(schema.orders).set({ status, updatedAt: now }).where(eq(schema.orders.id, order.id));

      // ---- payment at the door ----
      const pay = input.payment ?? { method: "cash" as const, amount: "" };
      const payMethod = pay.method === "card" || pay.method === "cheque" || pay.method === "none" ? pay.method : "cash";
      const amountText = String(pay.amount ?? "").trim();
      const collected = payMethod === "none" ? 0 : amountText === "" ? deliveredValue : parseMoney(amountText);
      if (Number.isNaN(collected) || collected < 0) throw new DeliveryError("Enter the amount collected (0 if nothing).");
      if (collected > deliveredValue + 0.005) throw new DeliveryError(`Collect at most ${formatMoney(deliveredValue)} for this delivery. Older balances are collected with "Record payment".`);
      if (payMethod === "cheque" && collected > 0) {
        if (!/^\d{4,12}$/.test(String(pay.chequeNo ?? "").trim())) throw new DeliveryError("Enter the cheque number.");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(pay.chequeDate ?? ""))) throw new DeliveryError("Enter the date on the cheque.");
        if (!String(pay.bankName ?? "").trim()) throw new DeliveryError("Enter the cheque's bank.");
      }
      const onAccount = round2(deliveredValue - collected);
      // Kept on the delivery for its bill: total, paid now, remaining.
      await tx.update(schema.deliveries).set({ collectedAmount: collected }).where(eq(schema.deliveries.id, delivery.id));
      // The delivery is already marked delivered above, so its value is in the balance: count it once.
      if (onAccount > 0.005) await assertCreditLimit(tx, order.customerId, onAccount, deliveredValue);
      if (collected > 0) {
        await createPayment(tx, {
          customerId: order.customerId,
          method: payMethod === "none" ? "cash" : payMethod,
          amount: collected,
          source: "delivery",
          collector: user,
          teamId: delivery.teamId,
          vehicleId: delivery.vehicleId,
          chequeNo: payMethod === "cheque" ? String(pay.chequeNo).trim() : null,
          chequeDate: payMethod === "cheque" ? String(pay.chequeDate) : null,
          bankName: payMethod === "cheque" ? String(pay.bankName).trim().slice(0, 80) : null,
          referenceNo: payMethod === "card" ? String(pay.reference ?? "").trim().slice(0, 60) || null : null,
          notes: `Collected on delivery ${delivery.number}`,
          receivedAt: now,
          allocations: [{ orderId: order.id, amount: collected }],
        });
      }

      const short = lines.filter((l) => l.delivered < l.item.quantity).map((l) => `${l.item.productName} ${formatQty(l.delivered)}/${formatQty(l.item.quantity, l.item.unit)}`);
      await addHistory(
        tx,
        order.id,
        order.status,
        status,
        user,
        [`Received by ${receiverName} (${delivery.number})`, short.length ? `Short: ${short.join(", ")} — the rest returned to available stock` : "", note ?? ""]
          .filter(Boolean)
          .join(". "),
      );
      await audit(
        {
          actor: actorOf(user),
          action: "delivery.complete",
          entityType: "delivery",
          entityId: deliveryId,
          summary: `${full ? "Delivered" : "Partly delivered"} order ${order.number} (${delivery.number}) — ${formatMoney(deliveredValue)}, received by ${receiverName}`,
          metadata: {
            orderId: order.id,
            deliveredValue,
            lines: lines.map((l) => ({ productId: l.item.productId, sent: l.item.quantity, delivered: l.delivered })),
          },
        },
        tx,
      );
      await notify(tx, {
        type: "delivery.completed",
        title: `${order.number} ${full ? "delivered" : "partly delivered"} — ${formatMoney(deliveredValue)}`,
        body: `${customer.businessName ?? customer.name} · ${delivery.number}, received by ${receiverName}${collected > 0 ? ` · ${formatMoney(collected)} collected` : ""}`,
        href: `/deliveries/${deliveryId}`,
        to: { permission: "delivery.manage" },
        actor: user,
      });
      const paidNote = collected > 0 ? ` Collected ${formatMoney(collected)}${onAccount > 0.005 ? `, ${formatMoney(onAccount)} on account` : ""}.` : onAccount > 0.005 ? ` ${formatMoney(onAccount)} on account.` : "";
      message = full
        ? `${order.number} delivered — ${formatMoney(deliveredValue)}.${paidNote}`
        : `${order.number} partly delivered (${formatMoney(deliveredValue)}).${paidNote} ${delivery.onVehicle ? "Bring the rest back with the end-of-day return." : "Undelivered stock is available again."}`;
    });
  } catch (error) {
    return fail(error);
  }
  refresh({ orderIds: [orderId], deliveryId });
  return { status: "success", message };
}

/** Nothing could be delivered. The order keeps its reserved stock so the office can send it again or cancel it. */
export async function failDelivery(deliveryId: string, reason: string, noteInput: string): Promise<FormState> {
  const auth = await authorizeAction();
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  if (!UUID_RE.test(deliveryId)) return { status: "error", message: "Delivery not found." };
  if (!(reason in FAILURE_REASONS)) return { status: "error", message: "Choose why it couldn't be delivered." };
  const note = String(noteInput ?? "").trim().slice(0, 500) || null;
  if (reason === "other" && !note) return { status: "error", message: "Describe what happened." };

  const db = await getDb();
  let orderId = "";
  let message = "";
  try {
    await db.transaction(async (tx) => {
      const { delivery, order } = await lockForOutcome(tx, deliveryId, user);
      orderId = order.id;
      const now = new Date();
      await tx
        .update(schema.deliveries)
        .set({ status: "failed", failureReason: reason, note, completedAt: now, completedById: user.id, completedByName: user.fullName, updatedAt: now })
        .where(eq(schema.deliveries.id, deliveryId));
      await tx.update(schema.orders).set({ status: "failed", updatedAt: now }).where(eq(schema.orders.id, order.id));
      await addHistory(tx, order.id, order.status, "failed", user, `${FAILURE_REASONS[reason]}${note ? ` — ${note}` : ""} (${delivery.number}). ${delivery.onVehicle ? "Goods stay on the vehicle, reserved for this order, until the end-of-day return." : "Stock stays reserved."}`);
      await audit(
        {
          actor: actorOf(user),
          action: "delivery.fail",
          entityType: "delivery",
          entityId: deliveryId,
          summary: `Could not deliver order ${order.number} (${delivery.number}): ${FAILURE_REASONS[reason]}`,
          metadata: { orderId: order.id, reason, note },
        },
        tx,
      );
      await notify(tx, {
        type: "delivery.failed",
        title: `${order.number} could not be delivered`,
        body: `${FAILURE_REASONS[reason]}${note ? ` — ${note}` : ""} (${delivery.number}). Re-schedule or cancel the order.`,
        href: `/orders/${order.id}`,
        to: { permission: "delivery.manage" },
        actor: user,
      });
      message = delivery.onVehicle
        ? `${order.number} marked not delivered. Bring the goods back with the end-of-day return.`
        : `${order.number} marked not delivered. The office will re-schedule it.`;
    });
  } catch (error) {
    return fail(error);
  }
  refresh({ orderIds: [orderId], deliveryId });
  return { status: "success", message };
}

/**
 * Sends one order with a route on one of its visit days. The delivery goes to the team whose
 * vehicle is booked for that route day — the rest is exactly `assignOrders` (stock, vehicle and
 * status checks included).
 */
export async function assignOrderToRoute(orderId: string, routeId: string, date: string): Promise<FormState> {
  const auth = await authorizeAction("delivery.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  if (!UUID_RE.test(orderId) || !UUID_RE.test(routeId)) return { status: "error", message: "Choose a route." };
  if (!DATE_RE.test(date)) return { status: "error", message: "Choose the delivery date." };
  const day = await routeDayTeam(routeId, date);
  if (!day) return { status: "error", message: "This route no longer exists." };
  const route = `${day.code} ${day.name}`;
  if (!day.hasVisit) return { status: "error", message: `${route} doesn't run on ${formatDate(date)}. Pick one of its visit days.` };
  if (!day.vehicleId) return { status: "error", message: `${route} has no vehicle on ${formatDate(date)}. Pick the vehicle for that day on the Routes page first.` };
  if (!day.teamId) return { status: "error", message: `${day.registrationNo} (on ${route} that day) has no crew. Add its crew on the vehicle's page first.` };
  const result = await assignOrders([orderId], day.teamId, date);
  if (result.status === "error") return result;
  return { status: "success", message: `Sent with ${route} on ${formatDate(date)} — ${day.teamName}, ${day.registrationNo}.${result.message?.includes("Note:") ? ` ${result.message.slice(result.message.indexOf("Note:"))}` : ""}` };
}
