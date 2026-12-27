import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { schema, type Transaction } from "./db";
import type { CurrentUser } from "./auth/dal";
import { audit } from "./audit";
import { notify } from "./notifications";
import { nextDocumentNumber, StockError } from "./inventory";
import { todayIso, formatDate } from "./format";
import { formatQty, roundQty } from "./products";
import { ASSIGNABLE_STATUSES, ORDER_STATUS } from "./order-labels";
import type { OrderStatus } from "./db/schema";

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });
async function addHistory(tx: Transaction, orderId: string, from: OrderStatus, to: OrderStatus, user: CurrentUser, note: string) {
  await tx.insert(schema.orderStatusHistory).values({ orderId, fromStatus: from, toStatus: to, note, byId: user.id, byName: user.fullName });
}

export async function assignInTransaction(tx:Transaction, ids:string[], teamId:string, date:string, user:CurrentUser) {
  let assigned = 0;
  let skipped = 0;
  let warning = "";
  let teamName = "";
  const [team] = await tx
    .select({ team: schema.teams, vehicle: schema.vehicles })
    .from(schema.teams)
    .leftJoin(schema.vehicles, eq(schema.vehicles.id, schema.teams.vehicleId))
    .where(eq(schema.teams.id, teamId))
    .for("share", { of: schema.teams });
  if (!team) throw new StockError("This team no longer exists.");
  if (!team.team.isActive) throw new StockError(`${team.team.name} is deactivated.`);
  teamName = team.team.name;
  if (!team.vehicle) warning = ` ${teamName} has no vehicle yet.`;
  else if (team.vehicle.status === "maintenance") warning = ` Note: ${team.vehicle.registrationNo} is in maintenance — it can't start the run until it's back.`;

  // Lock in a fixed order so two people assigning overlapping orders can't deadlock.
  const orders = await tx.select().from(schema.orders).where(inArray(schema.orders.id, ids)).orderBy(asc(schema.orders.id)).for("update");
  if (orders.length !== ids.length) throw new StockError("Some orders no longer exist. Reload and try again.");

  // Bulk assignment and rescheduling must respect the same monthly route.
  const monthly = orders.filter(o=>o.peopleCount>1 || o.planRouteId);
  if(monthly.length){
    const v=schema.routeVisits;
    const [visit]=team.vehicle ? await tx.select().from(v).where(and(eq(v.vehicleId,team.vehicle.id),eq(v.visitDate,date))).for("share") : [];
    if(!visit) throw new StockError("Monthly deliveries require a scheduled route visit.");
    for(const order of monthly){
      if(order.planRouteId && order.planRouteId!==visit.routeId) throw new StockError("Monthly orders must stay on the original route.");
      if(order.deliveryDate.slice(0,7)!==date.slice(0,7)) throw new StockError("Choose a visit in the scheduled month.");
      if(!order.planRouteId) await tx.update(schema.orders).set({planRouteId:visit.routeId}).where(eq(schema.orders.id,order.id));
    }
  }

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
  if (problems.length) throw new StockError(problems.join(" "));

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
    if (!lines.length) throw new StockError(`${o.number} has nothing left to deliver.`);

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
  return {assigned,skipped,warning,teamName};
}
