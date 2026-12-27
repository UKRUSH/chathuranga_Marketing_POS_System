import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import type { Database } from "../lib/db";
import * as s from "../lib/db/schema";

// End-of-plan free package: keep the sample, or a new package worth at least the sample (pay the difference).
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
    const { freePackageState, keepSampleFree, sendFreePackage } = await import("../lib/free-package");
    const { createPayment } = await import("../lib/payments");
    const { createPackage } = await import("../lib/inventory-packages");

    const [employee] = await db.insert(s.employees).values({ fullName: "Tester", code: "1", phone: "123", designation: "Office" }).returning();
    const [user] = await db.insert(s.users).values({ employeeId: employee.id, username: "tester", passwordHash: "test", role: "office" }).returning();
    const actor = { id: user.id, fullName: "Tester" };
    const [category] = await db.insert(s.categories).values({ name: "Test" }).returning();
    const [a] = await db.insert(s.products).values({ sku: "A", name: "A", sellingPrice: 100, categoryId: category.id }).returning();
    const [b] = await db.insert(s.products).values({ sku: "B", name: "B", sellingPrice: 30, categoryId: category.id }).returning();
    await db.insert(s.warehouseStock).values([{ productId: a.id, onHand: 20 }, { productId: b.id, onHand: 20 }]);
    const line = (p: typeof a, quantity: number) => ({ productId: p.id, quantity, unit: p.unit, name: p.name });
    await db.transaction(async (tx) => {
      await createPackage(tx, "Cheap", [line(b, 1)], user.id); // 30
      await createPackage(tx, "Same", [line(a, 1)], user.id); // 100
      await createPackage(tx, "Big", [line(a, 1), line(b, 2)], user.id); // 160
    });

    let n = 0;
    async function plan(months: number) {
      n++;
      const [customer] = await db.insert(s.customers).values({ name: "Buyer " + n, code: "C" + n, phone: "07700000" + String(n).padStart(2, "0") }).returning();
      const [order] = await db.insert(s.orders).values({ customerId: customer.id, number: "ORD-" + n, peopleCount: months, deliveryDate: "2099-01-01", deliveryAddress: "Here", contactPhone: customer.phone, status: "delivered", subtotal: 500, total: 500 }).returning();
      const [team] = await db.insert(s.teams).values({ name: "Team " + n }).returning();
      await db.insert(s.deliveries).values({ number: "DEL-" + n, orderId: order.id, teamId: team.id, deliveryDate: "2099-01-01", status: "delivered", deliveredValue: 500, assignedByName: "T" });
      const [sample] = await db.insert(s.samples).values({ id: crypto.randomUUID(), customerId: customer.id, orderId: order.id, packageName: "PKG / Trial", lines: [line(a, 1)], issuedBy: user.id, issuer: "Tester",
        customer: { id: customer.id, code: customer.code, name: customer.name, shop: null, phone: customer.phone, phone2: null, nic: null, address: null, area: null, route: null, routeCode: null, stop: null, type: "retail" } }).returning();
      const pay = (amount: number) => db.transaction((tx) => createPayment(tx, { customerId: customer.id, method: "cash", amount, source: "office", collector: actor, allocations: [{ orderId: order.id, amount }] }));
      return { customer, order, sample, pay };
    }
    const stock = async (p: typeof a) => (await db.select().from(s.warehouseStock).where(eq(s.warehouseStock.productId, p.id)))[0];

    // 1) Sample still held, single-month order: waits for payment, then can be kept free.
    const one = await plan(1);
    let st = await freePackageState(one.order.id);
    assert.equal(st?.stage, "waiting");
    assert.ok(st?.stage === "waiting" && st.outstanding === 500);
    await assert.rejects(db.transaction((tx) => keepSampleFree(tx, one.order.id, actor)), /outstanding/);
    await one.pay(500);
    st = await freePackageState(one.order.id);
    assert.equal(st?.stage, "ready");
    if (st?.stage !== "ready") throw new Error();
    assert.equal(st.sampleValue, 100);
    assert.deepEqual(st.packages.map((p) => [p.total, p.difference]), [[30, 0], [100, 0], [160, 60]]);
    await db.transaction((tx) => keepSampleFree(tx, one.order.id, actor));
    assert.equal((await db.select().from(s.samples).where(eq(s.samples.id, one.sample.id)))[0].status, "free");
    assert.equal((await freePackageState(one.order.id))?.stage, "done");
    await assert.rejects(db.transaction((tx) => keepSampleFree(tx, one.order.id, actor)), /already given/);

    // 2) Sample held, return it and send a bigger package: stock comes back, customer pays the difference.
    const two = await plan(1);
    await two.pay(500);
    st = await freePackageState(two.order.id);
    if (st?.stage !== "ready") throw new Error("not ready");
    const [cheap, same, big] = st.packages;
    await assert.rejects(db.transaction((tx) => sendFreePackage(tx, two.order.id, { id: cheap.id, version: cheap.version, difference: 0 }, actor)), /at least the sample/);
    await assert.rejects(db.transaction((tx) => sendFreePackage(tx, two.order.id, { id: big.id, version: big.version, difference: 0 }, actor)), /Prices changed/);
    const before = await stock(a);
    const sent = await db.transaction((tx) => sendFreePackage(tx, two.order.id, { id: big.id, version: big.version, difference: 60 }, actor));
    assert.equal(sent.order.total, 60);
    assert.equal(sent.order.subtotal, 160);
    assert.equal(sent.order.orderDiscount, 100);
    assert.equal(sent.order.status, "confirmed");
    assert.equal(sent.shortages.length, 0);
    const after = await stock(a);
    assert.equal(after.onHand, before.onHand + 1, "sample returned to stock");
    assert.equal(after.reserved, before.reserved + 1, "new package reserved");
    const [returned] = await db.select().from(s.samples).where(eq(s.samples.id, two.sample.id));
    assert.equal(returned.status, "returned");
    assert.equal(returned.freeOrderId, sent.order.id);
    const done = await freePackageState(two.order.id);
    assert.ok(done?.stage === "done" && done.freeOrder?.total === 60);
    await assert.rejects(db.transaction((tx) => sendFreePackage(tx, two.order.id, { id: same.id, version: same.version, difference: 0 }, actor)), /already given/);
    // Stock: the returned sample is a "Sample returned" movement in; the new package leaves stock when delivered.
    const back = await db.select().from(s.stockMovements).where(eq(s.stockMovements.referenceId, two.sample.id));
    assert.deepEqual(back.map((x) => [x.productId, x.quantity, x.type]), [[a.id, 1, "transfer_in"]]);
    assert.match(back[0].note ?? "", /Sample returned/);
    const full = { ...actor, role: "office" as const, sessionId: "t", username: "tester", mustChangePassword: false, employeeId: employee.id, outletOnly: false, outletId: null, employeeCode: "1", designation: "Office" };
    stub("../lib/auth/dal", { authorizeAction: async () => ({ ok: true, user: full }) });
    stub("next/navigation", { redirect: () => { throw new Error("NEXT_REDIRECT"); } });
    const { assignInTransaction } = await import("../lib/assign-delivery");
    const [crew] = await db.insert(s.teams).values({ name: "Free crew" }).returning();
    await db.transaction((tx) => assignInTransaction(tx, [sent.order.id], crew.id, sent.order.deliveryDate, full));
    const [trip] = await db.select().from(s.deliveries).where(eq(s.deliveries.orderId, sent.order.id));
    const tripItems = await db.select().from(s.deliveryItems).where(eq(s.deliveryItems.deliveryId, trip.id));
    await db.update(s.customers).set({ creditLimit: 1000 }).where(eq(s.customers.id, two.customer.id));
    const { completeDelivery } = await import("../app/(app)/deliveries/actions");
    const preA = await stock(a), preB = await stock(b);
    const handed = await completeDelivery(trip.id, { lines: tripItems.map((x) => ({ itemId: x.id, delivered: String(x.quantity) })), receiverName: "Buyer", note: "", payment: { method: "cash", amount: "60" } });
    assert.equal(handed.status, "success", handed.message);
    const postA = await stock(a), postB = await stock(b);
    assert.equal(postA.onHand, preA.onHand - 1, "package product A left stock");
    assert.equal(postB.onHand, preB.onHand - 2, "package product B left stock");
    assert.equal(postA.reserved, preA.reserved - 1);

    // 3) Two-month plan where the sample covered month 2: available as soon as it is paid; same price = no charge.
    const three = await plan(2);
    assert.equal((await freePackageState(three.order.id))?.stage, "waiting");
    await three.pay(500);
    await db.update(s.samples).set({ status: "used" }).where(eq(s.samples.id, three.sample.id));
    await db.insert(s.monthlyOrders).values({ parentId: three.order.id, month: "2099-02-01", calledBy: "T", sampleId: three.sample.id });
    st = await freePackageState(three.order.id);
    if (st?.stage !== "ready") throw new Error("not ready after sample month");
    await assert.rejects(db.transaction((tx) => keepSampleFree(tx, three.order.id, actor)), /used for a month/);
    const free = await db.transaction((tx) => sendFreePackage(tx, three.order.id, { id: same.id, version: same.version, difference: 0 }, actor));
    assert.equal(free.order.total, 0);
    const [used] = await db.select().from(s.samples).where(eq(s.samples.id, three.sample.id));
    assert.equal(used.status, "used");
    assert.equal(used.freeOrderId, free.order.id);

    // Sample deliveries list: every status, with the free package order and counts.
    const { listSamples, sampleStatusCounts } = await import("../lib/samples");
    const all = await listSamples({}, 1, { includeFirst: true, size: 50 });
    assert.equal(all.length, 3);
    assert.ok(all.some((r) => r.freeOrder === sent.order.number));
    assert.deepEqual(await sampleStatusCounts({}, true), { free: 1, returned: 1, used: 1 });
    console.log("Free package: waiting, keep sample, return + higher package with difference, lower blocked, sample-month plans passed.");
  } finally {
    await client.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
