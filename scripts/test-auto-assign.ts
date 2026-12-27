import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import type { Database } from "../lib/db";
import * as s from "../lib/db/schema";
import { todayIso } from "../lib/format";

// Confirmed orders go onto the route's delivery by themselves (or wait, without undoing the confirmation).
async function main() {
  const client = new PGlite();
  try {
    const local = drizzle(client, { schema: s });
    await migrate(local, { migrationsFolder: "drizzle" });
    const db = local as unknown as Database;
    Object.assign(globalThis, { __cmsDb: Promise.resolve(db) });
    const cache = require.cache;
    const stub = (name: string, exports: object) => { const key = require.resolve(name); cache[key] = { ...cache[key], exports } as NodeModule; };
    stub("next/headers", { headers: async () => new Headers() });
    stub("next/cache", { revalidatePath: () => {}, updateTag: () => {}, revalidateTag: () => {} });
    const { autoAssignConfirmed } = await import("../lib/auto-assign");
    const { reserveOrderLines, postMovement, fillBackorders } = await import("../lib/inventory");
    const D = todayIso();

    const [employee] = await db.insert(s.employees).values({ fullName: "Office", code: "E1", phone: "0771110000", designation: "Office Staff" }).returning();
    const [user] = await db.insert(s.users).values({ employeeId: employee.id, username: "office", passwordHash: "x", role: "office" }).returning();
    const actor = { id: user.id, fullName: "Office", role: "office" as const, sessionId: "t", username: "office", mustChangePassword: false, employeeId: employee.id, outletOnly: false, outletId: null, employeeCode: "E1", designation: "Office Staff" };
    const [category] = await db.insert(s.categories).values({ name: "T" }).returning();
    const [p] = await db.insert(s.products).values({ sku: "P", name: "P", sellingPrice: 10, categoryId: category.id }).returning();
    await db.insert(s.warehouseStock).values({ productId: p.id, onHand: 3 });
    const [vehicle] = await db.insert(s.vehicles).values({ registrationNo: "V-1", type: "van" }).returning();
    const [team] = await db.insert(s.teams).values({ name: "V-1", vehicleId: vehicle.id }).returning();
    const [route] = await db.insert(s.routes).values({ name: "R", code: "RT-1" }).returning();
    await db.insert(s.routeVisits).values({ routeId: route.id, vehicleId: vehicle.id, visitDate: D });
    let n = 0;
    const confirmed = async (qty: number, opts: { routeId?: string | null; months?: number; plan?: boolean } = {}) => {
      n++;
      const [c] = await db.insert(s.customers).values({ name: "C" + n, code: "C" + n, phone: "07720000" + String(n).padStart(2, "0"), routeId: opts.routeId === undefined ? route.id : opts.routeId }).returning();
      const [o] = await db.insert(s.orders).values({ customerId: c.id, number: "O-" + n, deliveryDate: D, deliveryAddress: "x", contactPhone: c.phone, status: "confirmed", total: qty * 10, subtotal: qty * 10, peopleCount: opts.months ?? 1, planRouteId: opts.plan ? route.id : null }).returning();
      await db.insert(s.orderItems).values({ orderId: o.id, productId: p.id, sku: "P", productName: "P", unit: p.unit, quantity: qty, unitPrice: 10, lineTotal: qty * 10 });
      await db.transaction((tx) => reserveOrderLines(tx, o.id));
      return o;
    };
    const status = async (id: string) => (await db.select({ s: s.orders.status }).from(s.orders).where(eq(s.orders.id, id)))[0].s;

    // 1) In stock, route runs today with a crew vehicle → on the delivery.
    const one = await confirmed(1);
    let r = await db.transaction((tx) => autoAssignConfirmed(tx, one.id, actor));
    assert.equal(r.assigned, true, r.note);
    assert.equal(await status(one.id), "assigned");
    const [trip] = await db.select().from(s.deliveries).where(eq(s.deliveries.orderId, one.id));
    assert.equal(trip.teamId, team.id);
    assert.equal(trip.deliveryDate, D);

    // 2) Not enough stock → stays confirmed; when stock arrives the backorder goes onto the delivery by itself.
    const two = await confirmed(5);
    r = await db.transaction((tx) => autoAssignConfirmed(tx, two.id, actor));
    assert.equal(r.assigned, false);
    assert.match(r.note, /missing stock/);
    assert.equal(await status(two.id), "confirmed");
    await db.transaction(async (tx) => {
      await postMovement(tx, { productId: p.id, type: "receipt", quantity: 10, unitCost: 5, actor, fillBackorders: false } as never);
      await fillBackorders(tx, [p.id], actor);
    });
    assert.equal(await status(two.id), "assigned", "filled backorder went onto the delivery");

    // 3) No route → stays confirmed, with a reason.
    const three = await confirmed(1, { routeId: null });
    r = await db.transaction((tx) => autoAssignConfirmed(tx, three.id, actor));
    assert.deepEqual([r.assigned, await status(three.id)], [false, "confirmed"]);
    assert.match(r.note, /no route/);

    // 4) A monthly plan: its first month is booked on the plan's route.
    const four = await confirmed(1, { months: 3, plan: true });
    r = await db.transaction((tx) => autoAssignConfirmed(tx, four.id, actor));
    assert.equal(r.assigned, true, r.note);
    assert.equal(await status(four.id), "assigned");

    // 5) A failure inside the booking (vehicle in maintenance) never undoes the confirmation.
    await db.update(s.vehicles).set({ status: "maintenance" });
    const five = await confirmed(1);
    r = await db.transaction((tx) => autoAssignConfirmed(tx, five.id, actor));
    assert.deepEqual([r.assigned, await status(five.id)], [false, "confirmed"]);
    console.log("Auto-assign: confirmed → delivery, backorder fills then assigns, no route / no visit waits, monthly first month passed.");
  } finally {
    await client.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
