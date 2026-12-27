import "server-only";
import { and, eq, gte, inArray, lt, ne, sql } from "drizzle-orm";
import { schema, type Database, type Transaction } from "@/lib/db";
import { lockRoute, vehicleBusyDates, vehicleForNewDays } from "./routes";
import { isIsoDate, monthOf, shiftMonth, visitOnDay, scheduledVisit } from "./route-labels";

const { routeVisits: v, routeSchedules: s, orders: o, deliveries: d, customers: c } = schema;
export class ScheduleError extends Error {}

export async function routeRules(db: Database | Transaction, routeId: string | null) {
  return routeId ? db.select().from(s).where(eq(s.routeId, routeId)) : [];
}

async function addVisits(tx: Transaction, route: { id: string; vehicleId: string | null }, dates: string[]) {
  if (!dates.length) return;
  const vehicles = await vehicleForNewDays(tx, route, dates);
  await tx.insert(v).values(dates.map(visitDate => ({
    routeId: route.id, visitDate, vehicleId: vehicles.get(visitDate) ?? null,
  }))).onConflictDoNothing({ target: [v.routeId, v.visitDate] });
}

// Keep a rolling year of actual visits for dispatch. The cursor prevents a
// manually removed date from being recreated on the next calendar read.
export async function extendRouteSchedules(db: Database, today: string) {
  const through = shiftMonth(monthOf(today), 12) + "-01";
  const pending = await db.select({ id: s.routeId }).from(s).where(lt(s.generatedThrough, through));
  for (const { id } of pending) {
    await db.transaction(async tx => {
      const route = await lockRoute(tx, id);
      if (!route) return;
      const rules = await routeRules(tx, id);
      const active = rules.find(r => r.generatedThrough && r.generatedThrough < through);
      if (!active?.generatedThrough) return;
      const dates: string[] = [];
      for (let i = 0; i <= 12; i++) {
        const first = shiftMonth(monthOf(today), i) + "-01";
        const date = scheduledVisit(first, rules);
        if (first > active.generatedThrough && date >= today) dates.push(date);
      }
      await addVisits(tx, route, dates);
      await tx.update(s).set({ generatedThrough: through }).where(and(eq(s.routeId, id), eq(s.month, active.month), eq(s.permanent, true)));
    });
  }
}

export async function changeRouteSchedule(tx: Transaction, id: string, today: string, from: string | null, date: string, permanent: boolean) {
  const route = await lockRoute(tx, id);
  if (!route) throw new ScheduleError("Route no longer exists.");
  if (!isIsoDate(date) || date < today || (from !== null && (!isIsoDate(from) || from < today)))
    throw new ScheduleError("Choose today or a future date.");
  const month = monthOf(date);
  const first = month + "-01";
  const day = Number(date.slice(8));
  const visits = await tx.select().from(v).where(and(eq(v.routeId, id), gte(v.visitDate, today))).for("update");
  if (from && !visits.some(x => x.visitDate === from))
    throw new ScheduleError("The scheduled visit changed. Refresh the calendar and try again.");
  if (from !== date && visits.some(x => x.visitDate === date))
    throw new ScheduleError("This route already runs on " + date + ".");
  if (from === date && !permanent) throw new ScheduleError("Choose a different date.");

  const rules = await routeRules(tx, id);
  const exception = rules.find(rule => !rule.permanent && (rule.visitDate ?? visitOnDay(monthOf(rule.month), rule.day)) === from);
  const source = exception?.month ?? (from ? monthOf(from) + "-01" : first);
  const previous = rules.filter(rule => rule.permanent && rule.month <= source).sort((a,b) => b.month.localeCompare(a.month))[0];
  const originalDay = exception?.originalDay ?? previous?.day ?? (from ? Number(from.slice(8)) : null);
  const moves = new Map<string, string>();
  for (const visit of visits) {
    const old = visit.visitDate;
    const m = monthOf(old);
    if (old !== from && (!permanent || m <= month || !originalDay || old !== visitOnDay(m, originalDay))) continue;
    const target = old === from ? date : visitOnDay(m, day);
    if (old === target) continue;
    if (visits.some(x => x.visitDate === target)) throw new ScheduleError("This route already runs on " + target + ".");
    if (visit.vehicleId && (await vehicleBusyDates(tx, visit.vehicleId, [target], id)).size)
      throw new ScheduleError("The booked vehicle is on another route on " + target + ". Change its booking first.");
    moves.set(old, target);
  }

  if (moves.size) {
    // A completed trip stays on its actual visit date.
    const [closed] = await tx.select({ id: d.id }).from(d).innerJoin(o, eq(o.id, d.orderId))
      .innerJoin(c, eq(c.id, o.customerId)).where(and(inArray(d.deliveryDate, [...moves.keys()]),
        sql`coalesce(${o.planRouteId}, ${c.routeId}) = ${id}`,
        inArray(d.status, ["delivered", "partially_delivered", "failed"]))).limit(1);
    if (closed) throw new ScheduleError("A delivery on this visit has already finished. Add a new visit instead.");
    const orders = await tx.select({ id: o.id, date: o.deliveryDate, status: o.status })
      .from(o).innerJoin(c, eq(c.id, o.customerId))
      .where(and(inArray(o.deliveryDate, [...moves.keys()]), sql`coalesce(${o.planRouteId}, ${c.routeId}) = ${id}`,
        inArray(o.status, ["draft", "confirmed", "assigned", "out_for_delivery"]))).for("update", { of: o });
    for (const order of orders) {
      const deliveryDate = moves.get(order.date)!;
      if (order.status === "out_for_delivery") throw new ScheduleError("A delivery is already on the road.");
      if (order.status === "assigned") {
        const [trip] = await tx.select().from(d).where(and(eq(d.orderId, order.id), eq(d.status, "assigned"))).for("update");
        if (!trip || trip.onVehicle || trip.dispatchedAt || trip.deliveryDate !== order.date ||
            (trip.vehicleId && !visits.some(x => x.visitDate === order.date && x.vehicleId === trip.vehicleId)))
          throw new ScheduleError("Check the assigned vehicle and loaded deliveries for " + order.date + " before moving this visit.");
        await tx.update(d).set({ deliveryDate, updatedAt: new Date() }).where(eq(d.id, trip.id));
      }
      await tx.update(o).set({ deliveryDate, planStart: sql`case when ${o.peopleCount} > 1 then coalesce(${o.planStart}, ${o.deliveryDate}) else ${o.planStart} end`, updatedAt: new Date() }).where(eq(o.id, order.id));
    }
    for (const [old, target] of moves)
      await tx.update(v).set({ visitDate: target }).where(and(eq(v.routeId, id), eq(v.visitDate, old)));
  }

  if (permanent) {
    const through = shiftMonth(month, 11) + "-01";
    await tx.update(s).set({ generatedThrough: null }).where(and(eq(s.routeId, id), ne(s.month, first)));
    await tx.delete(s).where(and(eq(s.routeId, id), eq(s.permanent, true), sql`${s.month} > ${first}`));
    if (exception) await tx.delete(s).where(and(eq(s.routeId, id), eq(s.month, source), eq(s.permanent, false)));
    await tx.insert(s).values({ routeId: id, month: first, day, permanent: true, originalDay, generatedThrough: through })
      .onConflictDoUpdate({ target: [s.routeId, s.month, s.permanent], set: { day, originalDay, generatedThrough: through } });
  }
  // Keep the original billing month even if the vehicle goes a month earlier or later.
  if (from && (!permanent || source !== first)) {
    await tx.insert(s).values({ routeId: id, month: source, day, permanent: false, originalDay, visitDate: date })
      .onConflictDoUpdate({ target: [s.routeId, s.month, s.permanent], set: { day, originalDay, visitDate: date } });
  }
  const dates = Array.from({ length: permanent ? 12 : 1 }, (_, i) => visitOnDay(shiftMonth(month, i), day));
  await addVisits(tx, route, dates);
  await tx.update(schema.routes).set({ updatedAt: new Date() }).where(eq(schema.routes.id, id));
  return { name: route.name, moves: Object.fromEntries(moves) };
}
