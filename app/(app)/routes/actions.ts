"use server";

import { and, count, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit, diff } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { invalidate } from "@/lib/cache";
import { assignableCustomers, type AssignableCustomer } from "@/lib/data/routes";
import { getDb, schema, type Transaction } from "@/lib/db";
import { changeRouteSchedule, ScheduleError } from "@/lib/route-schedule";
import { todayIso } from "@/lib/format";
import { formatVisitDate, isIsoDate, MAX_VISIT_DATES, sortDates } from "@/lib/route-labels";
import { applyRouteVehicle, lockRoute, nextStop, renumberStops, vehicleForNewDays } from "@/lib/routes";
import { formValues, routeSchema, validationError, type FormState } from "@/lib/validation";

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ASSIGN = 500;

function refresh() {
  invalidate("customers");
  revalidatePath("/routes", "layout");
  revalidatePath("/customers", "layout");
}

const customerLabel = (x: { name: string; businessName: string | null; code: string }) => `${x.businessName ?? x.name} (${x.code})`;

async function nameTaken(name: string, selfId?: string | null) {
  const db = await getDb();
  const [row] = await db
    .select({ id: schema.routes.id })
    .from(schema.routes)
    .where(and(sql`lower(${schema.routes.name}) = lower(${name})`, selfId ? ne(schema.routes.id, selfId) : undefined));
  return !!row;
}

async function codeTaken(code: string, selfId?: string | null) {
  const db = await getDb();
  const [row] = await db
    .select({ id: schema.routes.id })
    .from(schema.routes)
    .where(and(sql`lower(${schema.routes.code}) = lower(${code})`, selfId ? ne(schema.routes.id, selfId) : undefined));
  return !!row;
}

/* ---------------- Routes ---------------- */

export async function saveRoute(id: string | null, _prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("routes.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const values = formValues(formData, ["visitDates"]);
  const picked = formData.getAll("visitDates").map(String);
  const echo = { ...values, visitDates: picked.join(",") };
  const parsed = routeSchema.safeParse({
    code: values.code ?? "",
    name: values.name ?? "",
    description: values.description ?? "",
    visitDates: picked,
  });
  if (!parsed.success) return validationError(parsed.error, echo);
  const today = todayIso();
  // The form edits today and later; past visits are history and stay as they were.
  const dates = sortDates(parsed.data.visitDates).filter((d) => d >= today);
  if (parsed.data.visitDates.some((d) => !isIsoDate(d))) {
    return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: { visitDates: ["Choose valid dates"] }, values: echo };
  }
  const data = { code: parsed.data.code, name: parsed.data.name, description: parsed.data.description };

  const clash: Record<string, string[]> = {};
  if (await codeTaken(data.code, id)) clash.code = ["This route number is already used"];
  if (await nameTaken(data.name, id)) clash.name = ["A route with this name already exists"];
  if (Object.keys(clash).length) return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: clash, values: echo };
  const db = await getDb();

  let routeId = id;
  if (id) {
    const [before] = await db.select().from(schema.routes).where(eq(schema.routes.id, id));
    if (!before) return { status: "error", message: "This route no longer exists." };
    const changes = diff(before, data);
    await db.transaction(async (tx) => {
      const locked = await lockRoute(tx, id);
      if (!locked) return;
      const visits = await replaceUpcomingVisits(tx, locked, dates, today);
      if (visits.added.length || visits.removed.length) {
        changes.visitDates = { from: `${visits.before} upcoming`, to: `${dates.length} upcoming` };
      }
      if (!Object.keys(changes).length) return;
      await tx.update(schema.routes).set({ ...data, updatedAt: new Date() }).where(eq(schema.routes.id, id));
      await audit(
        {
          actor: actorOf(auth.user),
          action: "route.update",
          entityType: "route",
          entityId: id,
          summary: `Updated route ${data.code} "${data.name}": ${Object.keys(changes).join(", ")}`,
          metadata: { changes, visitsAdded: visits.added, visitsRemoved: visits.removed },
        },
        tx,
      );
    });
  } else {
    routeId = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(schema.routes)
        .values({ ...data, createdById: auth.user.id })
        .returning({ id: schema.routes.id });
      if (dates.length) await tx.insert(schema.routeVisits).values(dates.map((visitDate) => ({ routeId: created.id, visitDate })));
      await audit(
        {
          actor: actorOf(auth.user),
          action: "route.create",
          entityType: "route",
          entityId: created.id,
          summary: `Created route ${data.code} "${data.name}" with ${dates.length} visit date${dates.length === 1 ? "" : "s"}${dates.length ? ` from ${formatVisitDate(dates[0])}` : ""}`,
          metadata: { visitDates: dates },
        },
        tx,
      );
      return created.id;
    });
  }
  refresh();
  return {
    status: "success",
    message: id ? "Route saved." : `Route "${data.name}" created. Now add its customers.`,
    data: { id: routeId! },
  };
}

/** Make the route's visits from `today` on exactly `dates` (past visits untouched). */
async function replaceUpcomingVisits(tx: Transaction, route: { id: string; vehicleId: string | null }, dates: string[], today: string) {
  const routeId = route.id;
  const rv = schema.routeVisits;
  const current = (
    await tx
      .select({ date: sql<string>`to_char(${rv.visitDate}, 'YYYY-MM-DD')` })
      .from(rv)
      .where(and(eq(rv.routeId, routeId), gte(rv.visitDate, today)))
  ).map((x) => x.date);
  const want = new Set(dates);
  const have = new Set(current);
  const added = dates.filter((d) => !have.has(d));
  const removed = current.filter((d) => !want.has(d));
  if (removed.length) await tx.delete(rv).where(and(eq(rv.routeId, routeId), inArray(rv.visitDate, removed)));
  if (added.length) {
    // New days get the route's own vehicle (unless it is on another route that day).
    const vehicles = await vehicleForNewDays(tx, route, added);
    await tx
      .insert(rv)
      .values(added.map((visitDate) => ({ routeId, visitDate, vehicleId: vehicles.get(visitDate) ?? null })))
      .onConflictDoNothing();
  }
  return { before: current.length, added, removed };
}

export async function rescheduleRoute(routeId: string, from: string | null, date: string, permanent: boolean): Promise<FormState> {
  const auth = await authorizeAction("routes.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  if (!UUID_RE.test(routeId) || !isIsoDate(date) || (from !== null && !isIsoDate(from)) || typeof permanent !== "boolean")
    return { status: "error", message: "Choose a valid route and date." };
  const db = await getDb();
  try {
    await db.transaction(async tx => {
      const result = await changeRouteSchedule(tx, routeId, todayIso(), from, date, permanent);
      await audit({
        actor: actorOf(auth.user), action: "route.update", entityType: "route", entityId: routeId,
        summary: result.name + " visit changed to " + date + (permanent ? " and every month after" : " for one month"),
        metadata: { from, date, permanent, moves: result.moves },
      }, tx);
    });
  } catch (error) {
    if (error instanceof ScheduleError) return { status: "error", message: error.message };
    throw error;
  }
  refresh();
  revalidatePath("/orders", "layout");
  revalidatePath("/deliveries", "layout");
  revalidatePath("/vehicles", "layout");
  return { status: "success" };
}

/** Adds or removes one visit date from the route's calendar (today or later). */
export async function setRouteVisit(routeId: string, date: string, on: boolean): Promise<FormState> {
  const auth = await authorizeAction("routes.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  if (!UUID_RE.test(routeId) || !isIsoDate(date)) return { status: "error", message: "Choose a valid date." };
  if (date < todayIso()) return { status: "error", message: "Past visits can't be changed." };
  const db = await getDb();
  const rv = schema.routeVisits;
  const result = await db.transaction(async (tx) => {
    const route = await lockRoute(tx, routeId);
    if (!route) return null;
    const changed = on
      ? (
          await tx
            .insert(rv)
            .values({ routeId, visitDate: date, vehicleId: (await vehicleForNewDays(tx, route, [date])).get(date) ?? null })
            .onConflictDoNothing()
            .returning({ d: rv.visitDate })
        ).length > 0
      : (await tx.delete(rv).where(and(eq(rv.routeId, routeId), eq(rv.visitDate, date))).returning({ d: rv.visitDate })).length > 0;
    if (changed) {
      if (on) {
        const [{ n }] = await tx.select({ n: count() }).from(rv).where(eq(rv.routeId, routeId));
        if (n > MAX_VISIT_DATES) throw new Error("too many visits");
      }
      await audit(
        {
          actor: actorOf(auth.user),
          action: "route.update",
          entityType: "route",
          entityId: routeId,
          summary: `${on ? "Added" : "Removed"} visit on ${formatVisitDate(date)} ${on ? "to" : "from"} route "${route.name}"`,
          metadata: { visitDate: date, on },
        },
        tx,
      );
    }
    return route;
  }).catch((e: unknown) => {
    if (e instanceof Error && e.message === "too many visits") return "limit" as const;
    throw e;
  });
  if (result === "limit") return { status: "error", message: `A route can have up to ${MAX_VISIT_DATES} visit dates.` };
  if (!result) return { status: "error", message: "This route no longer exists." };
  refresh();
  return { status: "success" };
}

/**
 * Deletes the route. Its customers stay — they just aren't on a route any more.
 * From the route's own page (`goToList`), goes back to the list instead of returning.
 */
export async function deleteRoute(id: string, goToList = false): Promise<FormState> {
  const auth = await authorizeAction("routes.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  if (!UUID_RE.test(id)) return { status: "error", message: "This route no longer exists." };
  const db = await getDb();
  const result = await db.transaction(async (tx) => {
    const route = await lockRoute(tx, id);
    if (!route) return null;
    const freed = await tx
      .update(schema.customers)
      .set({ routeId: null, routeStop: null, updatedAt: new Date() })
      .where(eq(schema.customers.routeId, id))
      .returning({ id: schema.customers.id });
    await tx.delete(schema.routes).where(eq(schema.routes.id, id));
    await audit(
      {
        actor: actorOf(auth.user),
        action: "route.delete",
        entityType: "route",
        entityId: id,
        summary: `Deleted route "${route.name}"${freed.length ? ` — ${freed.length} customer${freed.length === 1 ? " is" : "s are"} no longer on a route` : ""}`,
        metadata: { customerIds: freed.map((f) => f.id) },
      },
      tx,
    );
    return { name: route.name, freed: freed.length };
  });
  if (!result) return { status: "error", message: "This route was already deleted." };
  refresh();
  if (goToList) redirect(`/routes?deleted=${encodeURIComponent(result.name)}&kept=${result.freed}`);
  return {
    status: "success",
    message: `Route "${result.name}" deleted.${result.freed ? ` Its ${result.freed} customer${result.freed === 1 ? " was" : "s were"} kept.` : ""}`,
  };
}

/* ---------------- Customers on a route ---------------- */

/** Search for the "Add existing customers" picker. */
export async function findAssignableCustomers(routeId: string, q: string): Promise<AssignableCustomer[]> {
  const auth = await authorizeAction("routes.manage");
  if (!auth.ok) return [];
  return assignableCustomers(routeId, q.trim().slice(0, 60));
}

/**
 * Puts customers on the route, as new stops at the end (in the order given). Customers on another
 * route are moved, and that route's stops close up.
 */
export async function assignCustomersToRoute(routeId: string, customerIds: string[]): Promise<FormState> {
  const auth = await authorizeAction("routes.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const ids = [...new Set(customerIds.filter((x) => typeof x === "string" && UUID_RE.test(x)))].slice(0, MAX_ASSIGN);
  if (!UUID_RE.test(routeId)) return { status: "error", message: "This route no longer exists." };
  if (!ids.length) return { status: "error", message: "Choose at least one customer." };

  const db = await getDb();
  const result = await db.transaction(async (tx) => {
    const route = await lockRoute(tx, routeId);
    if (!route) return { error: "This route no longer exists." } as const;
    const found = await tx
      .select({ id: schema.customers.id, name: schema.customers.name, businessName: schema.customers.businessName, code: schema.customers.code, routeId: schema.customers.routeId })
      .from(schema.customers)
      .where(inArray(schema.customers.id, ids));
    const byId = new Map(found.map((f) => [f.id, f]));
    const toAdd = ids.map((x) => byId.get(x)).filter((f): f is NonNullable<typeof f> => !!f && f.routeId !== routeId);
    if (!toAdd.length) return { error: "Those customers are already on this route." } as const;

    const fromRoutes = new Set(toAdd.map((f) => f.routeId).filter((x): x is string => !!x));
    for (const other of [...fromRoutes].sort()) await lockRoute(tx, other);

    let stop = await nextStop(tx, routeId);
    for (const f of toAdd) {
      await tx.update(schema.customers).set({ routeId, routeStop: stop++, updatedAt: new Date() }).where(eq(schema.customers.id, f.id));
    }
    for (const other of fromRoutes) await renumberStops(tx, other);

    const moved = toAdd.filter((f) => f.routeId).length;
    await audit(
      {
        actor: actorOf(auth.user),
        action: "route.assign",
        entityType: "route",
        entityId: routeId,
        summary: `Added ${toAdd.length === 1 ? customerLabel(toAdd[0]) : `${toAdd.length} customers`} to route "${route.name}"${moved ? ` (${moved} moved from another route)` : ""}`,
        metadata: { customerIds: toAdd.map((f) => f.id), movedFrom: [...fromRoutes] },
      },
      tx,
    );
    return { added: toAdd.length, moved, name: route.name, single: toAdd.length === 1 ? customerLabel(toAdd[0]) : null } as const;
  });
  if ("error" in result) return { status: "error", message: result.error };
  refresh();
  return {
    status: "success",
    message: `${result.single ?? `${result.added} customers`} added to "${result.name}".${result.moved ? ` ${result.moved} moved from another route.` : ""}`,
  };
}

export async function removeCustomerFromRoute(routeId: string, customerId: string): Promise<FormState> {
  const auth = await authorizeAction("routes.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  if (!UUID_RE.test(routeId) || !UUID_RE.test(customerId)) return { status: "error", message: "Not found." };
  const db = await getDb();
  const result = await db.transaction(async (tx) => {
    const route = await lockRoute(tx, routeId);
    if (!route) return null;
    const [customer] = await tx
      .update(schema.customers)
      .set({ routeId: null, routeStop: null, updatedAt: new Date() })
      .where(and(eq(schema.customers.id, customerId), eq(schema.customers.routeId, routeId)))
      .returning({ name: schema.customers.name, businessName: schema.customers.businessName, code: schema.customers.code });
    if (!customer) return null;
    await renumberStops(tx, routeId);
    await audit(
      {
        actor: actorOf(auth.user),
        action: "route.remove",
        entityType: "route",
        entityId: routeId,
        summary: `Removed ${customerLabel(customer)} from route "${route.name}"`,
        metadata: { customerId },
      },
      tx,
    );
    return { customer: customerLabel(customer), route: route.name };
  });
  if (!result) return { status: "error", message: "That customer is no longer on this route." };
  refresh();
  return { status: "success", message: `${result.customer} removed from "${result.route}". The customer is kept.` };
}

/** Moves a stop one place earlier or later in the visiting order. */
export async function moveRouteStop(routeId: string, customerId: string, direction: "up" | "down"): Promise<FormState> {
  const auth = await authorizeAction("routes.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  if (!UUID_RE.test(routeId) || !UUID_RE.test(customerId)) return { status: "error", message: "Not found." };
  const db = await getDb();
  const ok = await db.transaction(async (tx) => {
    if (!(await lockRoute(tx, routeId))) return false;
    await renumberStops(tx, routeId);
    const stops = await tx
      .select({ id: schema.customers.id, stop: schema.customers.routeStop })
      .from(schema.customers)
      .where(eq(schema.customers.routeId, routeId))
      .orderBy(schema.customers.routeStop);
    const i = stops.findIndex((s) => s.id === customerId);
    if (i < 0) return false;
    const j = direction === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= stops.length) return true;
    await tx.update(schema.customers).set({ routeStop: stops[j].stop }).where(eq(schema.customers.id, stops[i].id));
    await tx.update(schema.customers).set({ routeStop: stops[i].stop }).where(eq(schema.customers.id, stops[j].id));
    return true;
  });
  if (!ok) return { status: "error", message: "That customer is no longer on this route." };
  refresh();
  return { status: "success" };
}

/* ---------------- Vehicle for a route day ---------------- */

const isUniqueViolation = (e: unknown) => {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === "23505" || err?.cause?.code === "23505";
};

/**
 * Sets (or clears, with null) the vehicle that runs the route on one visit day, today or later.
 * A vehicle can be on only one route per day.
 */
export async function setVisitVehicle(routeId: string, date: string, vehicleId: string | null): Promise<FormState> {
  const auth = await authorizeAction("routes.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  if (!UUID_RE.test(routeId) || !isIsoDate(date) || (vehicleId !== null && !UUID_RE.test(vehicleId))) return { status: "error", message: "Choose a valid vehicle." };
  if (date < todayIso()) return { status: "error", message: "Past visits can't be changed." };
  const db = await getDb();
  const rv = schema.routeVisits;
  const v = schema.vehicles;

  let vehicle: { registrationNo: string } | null = null;
  if (vehicleId) {
    const [row] = await db.select({ registrationNo: v.registrationNo, isActive: v.isActive }).from(v).where(eq(v.id, vehicleId));
    if (!row) return { status: "error", message: "This vehicle no longer exists." };
    if (!row.isActive) return { status: "error", message: `${row.registrationNo} is no longer in use.` };
    vehicle = row;
  }

  try {
    const result = await db.transaction(async (tx) => {
      const route = await lockRoute(tx, routeId);
      if (!route) return { error: "This route no longer exists." };
      const [visit] = await tx
        .select({ vehicleId: rv.vehicleId })
        .from(rv)
        .where(and(eq(rv.routeId, routeId), eq(rv.visitDate, date)));
      if (!visit) return { error: `This route has no visit on ${formatVisitDate(date)}. Add the day on its calendar first.` };
      if (visit.vehicleId === vehicleId) return { route, unchanged: true };
      if (vehicleId) {
        const [busy] = await tx
          .select({ code: schema.routes.code, name: schema.routes.name })
          .from(rv)
          .innerJoin(schema.routes, eq(schema.routes.id, rv.routeId))
          .where(and(eq(rv.vehicleId, vehicleId), eq(rv.visitDate, date), ne(rv.routeId, routeId)));
        if (busy) return { error: `${vehicle!.registrationNo} is already on ${busy.code} · ${busy.name} on ${formatVisitDate(date)}.` };
      }
      await tx.update(rv).set({ vehicleId }).where(and(eq(rv.routeId, routeId), eq(rv.visitDate, date)));
      await audit(
        {
          actor: actorOf(auth.user),
          action: "route.update",
          entityType: "route",
          entityId: routeId,
          summary: vehicle
            ? `Put ${vehicle.registrationNo} on route ${route.name} for ${formatVisitDate(date)}`
            : `Removed the vehicle from route ${route.name} for ${formatVisitDate(date)}`,
          metadata: { visitDate: date, vehicleId, previousVehicleId: visit.vehicleId },
        },
        tx,
      );
      return { route, unchanged: false };
    });
    if ("error" in result) return { status: "error", message: result.error };
    if (!result.unchanged) {
      refresh();
      invalidate("fleet");
    }
    return {
      status: "success",
      message: result.unchanged ? undefined : vehicle ? `${vehicle.registrationNo} runs ${result.route.name} on ${formatVisitDate(date)}.` : `Vehicle removed for ${formatVisitDate(date)}.`,
    };
  } catch (e) {
    // Two people booking the same vehicle at once: the database's one-route-per-day rule wins.
    if (isUniqueViolation(e)) return { status: "error", message: `${vehicle?.registrationNo ?? "That vehicle"} is already on another route on ${formatVisitDate(date)}.` };
    throw e;
  }
}

/**
 * Sets (or clears) the route's own vehicle and fills it into its visit days from today on — the days
 * with no vehicle or the previous route vehicle. Days where the vehicle is on another route are
 * left without one and listed in the message; days given another vehicle by hand are kept.
 */
export async function setRouteVehicle(routeId: string, vehicleId: string | null): Promise<FormState> {
  const auth = await authorizeAction("routes.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  if (!UUID_RE.test(routeId) || (vehicleId !== null && !UUID_RE.test(vehicleId))) return { status: "error", message: "Choose a valid vehicle." };
  const db = await getDb();
  const v = schema.vehicles;
  let vehicle: { registrationNo: string } | null = null;
  if (vehicleId) {
    const [row] = await db.select({ registrationNo: v.registrationNo, isActive: v.isActive }).from(v).where(eq(v.id, vehicleId));
    if (!row) return { status: "error", message: "This vehicle no longer exists." };
    if (!row.isActive) return { status: "error", message: `${row.registrationNo} is no longer in use.` };
    vehicle = row;
  }
  const today = todayIso();
  try {
    const result = await db.transaction(async (tx) => {
      const route = await lockRoute(tx, routeId);
      if (!route) return { error: "This route no longer exists." };
      if (route.vehicleId === vehicleId) return { route, unchanged: true, filled: 0, skipped: [] as string[] };
      await tx.update(schema.routes).set({ vehicleId, updatedAt: new Date() }).where(eq(schema.routes.id, routeId));
      const { filled, skipped } = await applyRouteVehicle(tx, routeId, route.vehicleId, vehicleId, today);
      await audit(
        {
          actor: actorOf(auth.user),
          action: "route.update",
          entityType: "route",
          entityId: routeId,
          summary: vehicle
            ? `Route ${route.code} "${route.name}" now uses ${vehicle.registrationNo} (${filled} upcoming day${filled === 1 ? "" : "s"}${skipped.length ? `, ${skipped.length} skipped — on another route` : ""})`
            : `Removed the vehicle from route ${route.code} "${route.name}"`,
          metadata: { vehicleId, previousVehicleId: route.vehicleId, filled, skipped },
        },
        tx,
      );
      return { route, unchanged: false, filled, skipped };
    });
    if ("error" in result) return { status: "error", message: result.error };
    if (result.unchanged) return { status: "success" };
    refresh();
    invalidate("fleet");
    if (!vehicle) return { status: "success", message: `${result.route.code} has no vehicle now.` };
    const skippedText = result.skipped.length
      ? ` Not on ${result.skipped.slice(0, 3).map(formatVisitDate).join(", ")}${result.skipped.length > 3 ? ` and ${result.skipped.length - 3} more` : ""} — it's on another route then; pick another vehicle for ${result.skipped.length === 1 ? "that day" : "those days"}.`
      : "";
    return {
      status: "success",
      message: `${vehicle.registrationNo} is ${result.route.code}'s vehicle${result.filled ? ` — set on ${result.filled} upcoming day${result.filled === 1 ? "" : "s"}` : ""}.${skippedText}`,
    };
  } catch (e) {
    if (isUniqueViolation(e)) return { status: "error", message: `${vehicle?.registrationNo ?? "That vehicle"} was just booked on another route. Try again.` };
    throw e;
  }
}

/* ---------------- Route for a vehicle's day (from the Vehicles pages) ---------------- */

/** Planning a vehicle's day is for people who manage routes or deliveries. */
async function authorizePlanning() {
  const auth = await authorizeAction();
  if (!auth.ok) return auth;
  if (!can(auth.user.role, "routes.manage") && !can(auth.user.role, "delivery.manage")) return { ok: false as const, error: "You don't have permission to plan routes." };
  return auth;
}

/**
 * Puts a vehicle on a route for one day (today or later). The day is added to the route if it
 * wasn't planned; a vehicle the route had that day is replaced; if this vehicle was on another
 * route that day, it moves (that route keeps the day, without a vehicle).
 */
export async function assignRouteToVehicle(vehicleId: string, routeId: string, date: string): Promise<FormState> {
  const auth = await authorizePlanning();
  if (!auth.ok) return { status: "error", message: auth.error };
  if (!UUID_RE.test(vehicleId) || !UUID_RE.test(routeId)) return { status: "error", message: "Choose a route." };
  if (!isIsoDate(date)) return { status: "error", message: "Choose a date." };
  if (date < todayIso()) return { status: "error", message: "Choose today or a later day." };
  const db = await getDb();
  const rv = schema.routeVisits;
  const [vehicle] = await db.select({ registrationNo: schema.vehicles.registrationNo, isActive: schema.vehicles.isActive }).from(schema.vehicles).where(eq(schema.vehicles.id, vehicleId));
  if (!vehicle) return { status: "error", message: "This vehicle no longer exists." };
  if (!vehicle.isActive) return { status: "error", message: `${vehicle.registrationNo} is deactivated.` };

  const result = await db.transaction(async (tx) => {
    const route = await lockRoute(tx, routeId);
    if (!route) return { error: "This route no longer exists." } as const;
    const notes: string[] = [];
    // This vehicle on another route that day → move it here.
    const elsewhere = await tx
      .update(rv)
      .set({ vehicleId: null })
      .where(and(eq(rv.vehicleId, vehicleId), eq(rv.visitDate, date), ne(rv.routeId, routeId)))
      .returning({ routeId: rv.routeId });
    if (elsewhere.length) {
      const [o] = await tx.select({ code: schema.routes.code, name: schema.routes.name }).from(schema.routes).where(eq(schema.routes.id, elsewhere[0].routeId));
      notes.push(`moved from ${o.code} ${o.name}`);
    }
    const [visit] = await tx.select({ vehicleId: rv.vehicleId }).from(rv).where(and(eq(rv.routeId, routeId), eq(rv.visitDate, date)));
    if (!visit) {
      await tx.insert(rv).values({ routeId, visitDate: date, vehicleId });
      notes.push(`${formatVisitDate(date)} added to the route`);
    } else if (visit.vehicleId !== vehicleId) {
      if (visit.vehicleId) {
        const [old] = await tx.select({ registrationNo: schema.vehicles.registrationNo }).from(schema.vehicles).where(eq(schema.vehicles.id, visit.vehicleId));
        notes.push(`replaces ${old?.registrationNo ?? "another vehicle"}`);
      }
      await tx.update(rv).set({ vehicleId }).where(and(eq(rv.routeId, routeId), eq(rv.visitDate, date)));
    } else {
      return { route, unchanged: true, notes } as const;
    }
    await audit(
      {
        actor: actorOf(auth.user),
        action: "route.update",
        entityType: "route",
        entityId: routeId,
        summary: `Put ${vehicle.registrationNo} on route ${route.code} "${route.name}" for ${formatVisitDate(date)}${notes.length ? ` (${notes.join("; ")})` : ""}`,
        metadata: { vehicleId, visitDate: date },
      },
      tx,
    );
    return { route, unchanged: false, notes } as const;
  });
  if ("error" in result) return { status: "error", message: result.error };
  if (result.unchanged) return { status: "success", message: `${vehicle.registrationNo} is already on ${result.route.code} that day.` };
  refresh();
  invalidate("fleet");
  revalidatePath("/vehicles", "layout");
  return {
    status: "success",
    message: `${vehicle.registrationNo} runs ${result.route.code} ${result.route.name} on ${formatVisitDate(date)}${result.notes.length ? ` — ${result.notes.join("; ")}` : ""}.`,
  };
}

/** Takes a vehicle off a route for one day (the route keeps the day, without a vehicle). */
export async function removeRouteFromVehicle(vehicleId: string, routeId: string, date: string): Promise<FormState> {
  const auth = await authorizePlanning();
  if (!auth.ok) return { status: "error", message: auth.error };
  if (!UUID_RE.test(vehicleId) || !UUID_RE.test(routeId) || !isIsoDate(date)) return { status: "error", message: "Not found." };
  if (date < todayIso()) return { status: "error", message: "Past days can't be changed." };
  const db = await getDb();
  const rv = schema.routeVisits;
  const done = await db.transaction(async (tx) => {
    const route = await lockRoute(tx, routeId);
    if (!route) return null;
    const freed = await tx
      .update(rv)
      .set({ vehicleId: null })
      .where(and(eq(rv.routeId, routeId), eq(rv.visitDate, date), eq(rv.vehicleId, vehicleId)))
      .returning({ d: rv.visitDate });
    if (!freed.length) return null;
    await audit(
      { actor: actorOf(auth.user), action: "route.update", entityType: "route", entityId: routeId, summary: `Took the vehicle off route ${route.code} "${route.name}" for ${formatVisitDate(date)}`, metadata: { vehicleId, visitDate: date } },
      tx,
    );
    return route;
  });
  if (!done) return { status: "error", message: "That route day no longer has this vehicle." };
  refresh();
  invalidate("fleet");
  revalidatePath("/vehicles", "layout");
  return { status: "success", message: `Off ${done.code} for ${formatVisitDate(date)}.` };
}
