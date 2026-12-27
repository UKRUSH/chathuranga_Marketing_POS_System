import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import type { Database } from "../lib/db";
import * as s from "../lib/db/schema";
import { todayIso } from "../lib/format";

// Damaged products from an inquiry: replace on the next visit (old one back to damaged stock) or repair.
async function main() {
  const client = new PGlite();
  try {
    const local = drizzle(client, { schema: s });
    await migrate(local, { migrationsFolder: "drizzle" });
    const db = local as unknown as Database;
    Object.assign(globalThis, { __cmsDb: Promise.resolve(db) });
    const cache = require.cache;
    function stub(name: string, exports: object) {
      const key = require.resolve(name);
      cache[key] = { ...cache[key], exports } as NodeModule;
    }
    stub("next/headers", { headers: async () => new Headers() });
    stub("next/cache", { revalidatePath: () => {}, updateTag: () => {}, revalidateTag: () => {} });
    stub("next/navigation", { redirect: () => { throw new Error("NEXT_REDIRECT"); } });
    const [employee] = await db.insert(s.employees).values({ fullName: "Tester", code: "1", phone: "123", designation: "Office" }).returning();
    const [user] = await db.insert(s.users).values({ employeeId: employee.id, username: "tester", passwordHash: "test", role: "office" }).returning();
    const actor = { id: user.id, fullName: "Tester", role: "office" as const, sessionId: "t", username: "tester", mustChangePassword: false, employeeId: employee.id, outletOnly: false, outletId: null, employeeCode: "1", designation: "Office" };
    stub("../lib/auth/dal", { authorizeAction: async () => ({ ok: true, user: actor }) });
    const { recordServiceInquiry, repairStep, serviceTasks, customerServiceContext } = await import("../lib/inquiries");

    const today = todayIso();
    const [category] = await db.insert(s.categories).values({ name: "Test" }).returning();
    const [kettle] = await db.insert(s.products).values({ sku: "K", name: "Kettle", sellingPrice: 100, categoryId: category.id }).returning();
    await db.insert(s.warehouseStock).values({ productId: kettle.id, onHand: 10 });
    const [vehicle] = await db.insert(s.vehicles).values({ registrationNo: "T-1", type: "van" }).returning();
    const [route] = await db.insert(s.routes).values({ name: "Route", code: "RT-1" }).returning();
    const [team] = await db.insert(s.teams).values({ name: "Crew", vehicleId: vehicle.id }).returning();
    await db.insert(s.routeVisits).values({ routeId: route.id, vehicleId: vehicle.id, visitDate: today });
    const [customer] = await db.insert(s.customers).values({ name: "Buyer", code: "1", phone: "0770000000", routeId: route.id, creditLimit: 1000 }).returning();
    const [order] = await db.insert(s.orders).values({ customerId: customer.id, number: "ORD-1", deliveryDate: "2026-01-01", deliveryAddress: "Here", contactPhone: customer.phone, status: "delivered", subtotal: 200, total: 200 }).returning();
    const [item] = await db.insert(s.orderItems).values({ orderId: order.id, productId: kettle.id, sku: "K", productName: "Kettle", unit: kettle.unit, quantity: 2, deliveredQuantity: 2, unitPrice: 100, lineTotal: 200 }).returning();

    // The form: route fills in, orders with their delivered products.
    const context = await customerServiceContext(customer.id);
    assert.equal(context?.route?.code, "RT-1");
    assert.equal(context?.route?.next, today);
    assert.deepEqual(context?.orders.map((x) => [x.number, x.items.map((i) => i.delivered)]), [["ORD-1", [2]]]);

    const record = (values: object) => db.transaction((tx) => recordServiceInquiry(tx, { customerId: customer.id, orderId: order.id, details: "", ...values }, actor));
    await assert.rejects(record({ action: "replace", lines: [{ orderItemId: item.id, quantity: 3 }] }), /only 2/);

    // 1) Replace: a no-charge order on the next route visit; delivering it brings the old one back.
    const replace = await record({ action: "replace", lines: [{ orderItemId: item.id, quantity: 1 }] });
    assert.equal(replace.row.stage, "deliver_new");
    const [saved] = await db.select().from(s.inquiries).where(eq(s.inquiries.id, replace.row.id));
    const [replacement] = await db.select().from(s.orders).where(eq(s.orders.id, saved.replacementOrderId!));
    assert.equal(replacement.total, 0);
    assert.equal(replacement.status, "assigned");
    const [trip] = await db.select().from(s.deliveries).where(eq(s.deliveries.orderId, replacement.id));
    assert.equal(trip.teamId, team.id);
    assert.equal(trip.deliveryDate, today);
    let tasks = await serviceTasks(vehicle.id, today);
    assert.deepEqual(tasks.map((t) => [t.inquiry.stage, t.trip?.id, t.dueNow]), [["deliver_new", trip.id, true]]);
    const { completeDelivery } = await import("../app/(app)/deliveries/actions");
    const [tripItem] = await db.select().from(s.deliveryItems).where(eq(s.deliveryItems.deliveryId, trip.id));
    const done = await completeDelivery(trip.id, { lines: [{ itemId: tripItem.id, delivered: "1" }], receiverName: "Buyer", note: "", payment: { method: "none", amount: "" } });
    assert.equal(done.status, "success", done.message);
    let [after] = await db.select().from(s.inquiries).where(eq(s.inquiries.id, replace.row.id));
    assert.equal(after.stage, "return_old", "team has the old kettle");
    assert.ok(after.collectedAt && !after.resolvedAt);
    let [stock] = await db.select().from(s.warehouseStock).where(eq(s.warehouseStock.productId, kettle.id));
    assert.equal(stock.onHand, 9, "new kettle left stock");
    assert.equal(stock.damaged, 0, "old kettle not in the warehouse yet");
    assert.equal(stock.reserved, 0);
    // It stays on the delivering vehicle's list (even on a day without that route) until handed in.
    assert.deepEqual((await serviceTasks(vehicle.id, "2099-01-01")).map((t) => t.inquiry.stage), ["return_old"]);
    await assert.rejects(db.transaction((tx) => repairStep(tx, replace.row.id, "collected", actor)), /not a repair/);
    await db.transaction((tx) => repairStep(tx, replace.row.id, "warehouse", actor));
    [after] = await db.select().from(s.inquiries).where(eq(s.inquiries.id, replace.row.id));
    assert.equal(after.stage, "done");
    assert.ok(after.resolvedAt && after.returnedAt);
    [stock] = await db.select().from(s.warehouseStock).where(eq(s.warehouseStock.productId, kettle.id));
    assert.equal(stock.damaged, 1, "old kettle returned to the warehouse as damaged");
    await assert.rejects(db.transaction((tx) => repairStep(tx, replace.row.id, "warehouse", actor)), /already moved on/);

    // 2) Repair: brought back on the visit → fixed at the office → given back on the next visit.
    const repair = await record({ action: "repair", lines: [{ orderItemId: item.id, quantity: 1 }] });
    assert.equal(repair.row.stage, "collect");
    assert.equal(repair.row.replacementOrderId, null);
    await assert.rejects(db.transaction((tx) => repairStep(tx, repair.row.id, "repaired", actor)), /already moved on/);
    await db.transaction((tx) => repairStep(tx, repair.row.id, "collected", actor));
    let [r] = await db.select().from(s.inquiries).where(eq(s.inquiries.id, repair.row.id));
    assert.equal(r.stage, "repairing");
    tasks = await serviceTasks(vehicle.id, today);
    assert.deepEqual(tasks.map((t) => [t.inquiry.stage, t.dueNow]), [["repairing", false]], "nothing to do while it is being fixed");
    await db.transaction((tx) => repairStep(tx, repair.row.id, "repaired", actor));
    tasks = await serviceTasks(vehicle.id, today);
    assert.deepEqual(tasks.map((t) => [t.inquiry.stage, t.dueNow]), [["return", true]], "fixed: give back on the next visit");
    await db.transaction((tx) => repairStep(tx, repair.row.id, "returned", actor));
    [r] = await db.select().from(s.inquiries).where(eq(s.inquiries.id, repair.row.id));
    assert.equal(r.stage, "done");
    assert.ok(r.resolvedAt && r.returnedAt);
    assert.equal((await serviceTasks(vehicle.id, today)).length, 0);
    const [stock2] = await db.select().from(s.warehouseStock).where(eq(s.warehouseStock.productId, kettle.id));
    assert.equal(stock2.onHand, 9, "a repair does not touch warehouse stock");

    // 3) No route on the customer: found from their deliveries' route visit, or their monthly order's route.
    await db.update(s.customers).set({ routeId: null });
    assert.equal((await customerServiceContext(customer.id))?.route?.id, route.id, "from the latest delivery's route visit");
    const [other] = await db.insert(s.routes).values({ name: "Monthly", code: "RT-2" }).returning();
    await db.update(s.orders).set({ planRouteId: other.id }).where(eq(s.orders.id, order.id));
    assert.equal((await customerServiceContext(customer.id))?.route?.code, "RT-2", "from the monthly order's route");
    const viaPlan = await record({ action: "repair", lines: [{ orderItemId: item.id, quantity: 1 }] });
    assert.equal(viaPlan.row.routeId, other.id);
    // A customer with no route anywhere is refused (no team could visit).
    const [lonely] = await db.insert(s.customers).values({ name: "Nobody", code: "2", phone: "0770000009" }).returning();
    assert.equal((await customerServiceContext(lonely.id))?.route, null);
    // The Damage page: rows and stage counts.
    const { listDamage } = await import("../lib/data/damage");
    const listed = await listDamage({});
    assert.equal(listed.rows.length, 3);
    assert.deepEqual(listed.counts, { "": 3, open: 1, deliver_new: 0, return_old: 0, collect: 1, repairing: 0, return: 0, done: 2 });
    assert.ok(listed.rows.every((x) => x.lines?.[0]?.name === "Kettle"));
    assert.equal((await listDamage({ stage: "done", action: "repair" })).rows.length, 1);
    assert.equal((await listDamage({ q: "ORD-1" })).rows.length, 3);
    // Every filter, alone and combined.
    const ids = async (f: Parameters<typeof listDamage>[0]) => (await listDamage(f)).rows.length;
    for (const [f, n] of [
      [{ stage: "open" }, 1], [{ stage: "collect" }, 1], [{ stage: "done" }, 2], [{ stage: "deliver_new" }, 0], [{ stage: "bogus" }, 3],
      [{ action: "replace" }, 1], [{ action: "repair" }, 2], [{ action: "repair", stage: "open" }, 1], [{ action: "replace", stage: "open" }, 0],
      [{ q: "Buyer" }, 3], [{ q: "0770000000" }, 3], [{ q: "kettle" }, 3], [{ q: "RT-2" }, 1], [{ q: "nothing-like-this" }, 0],
      [{ q: "kettle", action: "replace", stage: "done" }, 1],
    ] as const) assert.equal(await ids(f as never), n, JSON.stringify(f));
    assert.deepEqual((await listDamage({ action: "repair" })).counts, { "": 2, open: 1, deliver_new: 0, return_old: 0, collect: 1, repairing: 0, return: 0, done: 1 });
    const replaced = (await listDamage({ action: "replace" })).rows[0];
    assert.equal(replaced.trip?.status, "delivered");
    console.log("Inquiry service: context, replace on next visit (stock + damaged), replace → old back to warehouse, repair brought back/fixed/given back, guards passed.");
  } finally {
    await client.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
