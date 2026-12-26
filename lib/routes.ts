import "server-only";
import { and, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { schema, type Database, type Transaction } from "@/lib/db";

/** Route stop numbering (add-on). Always run inside the caller's transaction. */

type Conn = Database | Transaction;

/** Lock the route so two changes can't hand out the same stop number. Null if it's gone. */
export async function lockRoute(tx: Conn, routeId: string) {
  const [row] = await tx
    .select({ id: schema.routes.id, code: schema.routes.code, name: schema.routes.name, vehicleId: schema.routes.vehicleId })
    .from(schema.routes)
    .where(eq(schema.routes.id, routeId))
    .for("update");
  return row ?? null;
}

/** The stop number after the route's current last stop. */
export async function nextStop(tx: Conn, routeId: string) {
  const res = await tx.execute<{ n: string }>(sql`select coalesce(max(route_stop), 0) + 1 as n from customers where route_id = ${routeId}`);
  return Number(res.rows[0]?.n ?? 1);
}

/** Close gaps: stops become 1, 2, 3 … in their current order. */
export async function renumberStops(tx: Conn, routeId: string) {
  await tx.execute(sql`
    update customers as c set route_stop = s.n
    from (
      select id, row_number() over (order by route_stop asc nulls last, name asc, id asc)::int as n
      from customers where route_id = ${routeId}
    ) as s
    where c.id = s.id and c.route_stop is distinct from s.n
  `);
}

/* ---------------- Route vehicle → visit days ---------------- */

/** Of `dates`, the ones on which `vehicleId` is already booked on a route other than `exceptRouteId`. */
export async function vehicleBusyDates(tx: Conn, vehicleId: string, dates: string[], exceptRouteId: string): Promise<Set<string>> {
  if (!dates.length) return new Set();
  const rv = schema.routeVisits;
  const rows = await tx
    .select({ date: sql<string>`to_char(${rv.visitDate}, 'YYYY-MM-DD')` })
    .from(rv)
    .where(and(eq(rv.vehicleId, vehicleId), inArray(rv.visitDate, dates), ne(rv.routeId, exceptRouteId)));
  return new Set(rows.map((r) => r.date));
}

/**
 * The vehicle new visit days of the route should get: the route's own vehicle, except on days it
 * is already on another route (those days start without one).
 */
export async function vehicleForNewDays(tx: Conn, route: { id: string; vehicleId: string | null }, dates: string[]) {
  const out = new Map<string, string | null>();
  if (!route.vehicleId) return out;
  const busy = await vehicleBusyDates(tx, route.vehicleId, dates, route.id);
  for (const d of dates) out.set(d, busy.has(d) ? null : route.vehicleId);
  return out;
}

/**
 * After the route's own vehicle changes from `from` to `to`: every visit day from `today` on that
 * had no vehicle or the old one gets the new one (or none, when cleared). Days given a different
 * vehicle by hand are left alone. Returns the days skipped because `to` is on another route then.
 */
export async function applyRouteVehicle(tx: Conn, routeId: string, from: string | null, to: string | null, today: string) {
  const rv = schema.routeVisits;
  const candidates = (
    await tx
      .select({ date: sql<string>`to_char(${rv.visitDate}, 'YYYY-MM-DD')` })
      .from(rv)
      .where(and(eq(rv.routeId, routeId), gte(rv.visitDate, today), from ? or(isNull(rv.vehicleId), eq(rv.vehicleId, from)) : isNull(rv.vehicleId)))
  ).map((r) => r.date);
  if (!candidates.length) return { filled: 0, skipped: [] as string[] };
  const busy = to ? await vehicleBusyDates(tx, to, candidates, routeId) : new Set<string>();
  const fill = candidates.filter((d) => !busy.has(d));
  const skipped = candidates.filter((d) => busy.has(d));
  if (fill.length) await tx.update(rv).set({ vehicleId: to }).where(and(eq(rv.routeId, routeId), inArray(rv.visitDate, fill)));
  // A skipped day must not keep the old vehicle — it is no longer the route's.
  if (skipped.length) await tx.update(rv).set({ vehicleId: null }).where(and(eq(rv.routeId, routeId), inArray(rv.visitDate, skipped)));
  return { filled: to ? fill.length : 0, skipped };
}
