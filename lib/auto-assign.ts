import "server-only";
import { and, asc, eq, gte, sql } from "drizzle-orm";
import { schema, type Database, type Transaction } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/dal";
import { assignInTransaction } from "@/lib/assign-delivery";
import { formatDate, todayIso } from "@/lib/format";
import { StockError } from "@/lib/inventory";
import { recordMonthlyCall } from "@/lib/monthly-orders";

const { orders: o, orderItems: oi, customers: c, routeVisits: rv, teams: t, vehicles: v } = schema;

/**
 * A confirmed order goes straight onto a delivery: the route's visit on its delivery date (or the next
 * one) with that day's vehicle and crew. Anything that stops it (no stock yet, no visit, no crew) leaves
 * the order confirmed for the office to assign — it never undoes the confirmation.
 */
export async function autoAssignConfirmed(tx: Transaction | Database, orderId: string, user: CurrentUser): Promise<{ assigned: boolean; note: string }> {
  const [order] = await tx.select().from(o).where(eq(o.id, orderId));
  if (!order || order.status !== "confirmed") return { assigned: false, note: "" };
  const [short] = await tx.select({ id: oi.id }).from(oi).where(and(eq(oi.orderId, orderId), sql`${oi.quantity} > ${oi.reservedQuantity}`)).limit(1);
  if (short) return { assigned: false, note: "It goes to a delivery once the missing stock arrives." };
  const [customer] = await tx.select({ routeId: c.routeId }).from(c).where(eq(c.id, order.customerId));
  const routeId = order.planRouteId ?? customer?.routeId;
  if (!routeId) return { assigned: false, note: "Not on a delivery yet: the customer has no route." };
  const from = order.deliveryDate > todayIso() ? order.deliveryDate : todayIso();
  const [visit] = await tx
    .select({ date: rv.visitDate, teamId: t.id })
    .from(rv)
    .innerJoin(v, eq(v.id, rv.vehicleId))
    .innerJoin(t, eq(t.vehicleId, v.id))
    .where(and(eq(rv.routeId, routeId), gte(rv.visitDate, from), eq(v.isActive, true), eq(t.isActive, true), sql`${v.status} <> 'maintenance'`))
    .orderBy(asc(rv.visitDate))
    .limit(1);
  if (!visit) return { assigned: false, note: "Not on a delivery yet: the route has no visit with a vehicle booked." };
  // A monthly plan's visit must stay in the order's month.
  if (order.peopleCount > 1 && visit.date.slice(0, 7) !== order.deliveryDate.slice(0, 7))
    return { assigned: false, note: "Not on a delivery yet: the route has no visit in the plan's first month." };
  try {
    // Savepoint: a failed assignment rolls back on its own and the confirmation stays.
    await tx.transaction(async (sp) => {
      if (order.peopleCount > 1) await recordMonthlyCall(sp, orderId, visit.date, "included", user, routeId);
      else await assignInTransaction(sp, [orderId], visit.teamId, visit.date, user);
    });
    return { assigned: true, note: `Added to the delivery of ${formatDate(visit.date)}.` };
  } catch (error) {
    if (!(error instanceof StockError)) throw error;
    return { assigned: false, note: `Not on a delivery yet: ${error.message}` };
  }
}
