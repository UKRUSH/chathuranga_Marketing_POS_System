import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import type { Database } from "../lib/db";
import * as s from "../lib/db/schema";

// Free package after 6 months of the plan: keep the sample, or a new package worth at least the sample
// (pay the difference), sent in a chosen month from the 7th plan month on.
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
    const { todayIso } = await import("../lib/format");
    const { scheduleDate } = await import("../lib/order-month");
    const today = todayIso();
    const sevenMonthsAgo = scheduleDate(today, -7);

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
    async function plan(months: number, start = sevenMonthsAgo) {
      n++;
      const [customer] = await db.insert(s.customers).values({ name: "Buyer " + n, code: "C" + n, phone: "07700000" + String(n).padStart(2, "0") }).returning();
      const [order] = await db.insert(s.orders).values({ customerId: customer.id, number: "ORD-" + n, peopleCount: months, deliveryDate: start, deliveryAddress: "Here", contactPhone: customer.phone, status: "delivered", subtotal: 500, total: 500 }).returning();
      const [team] = await db.insert(s.teams).values({ name: "Team " + n }).returning();
      await db.insert(s.deliveries).values({ number: "DEL-" + n, orderId: order.id, teamId: team.id, deliveryDate: start, status: "delivered", deliveredValue: 500, assignedByName: "T" });
      const [sample] = await db.insert(s.samples).values({ id: crypto.randomUUID(), customerId: customer.id, orderId: order.id, packageName: "PKG / Trial", lines: [line(a, 1)], issuedBy: user.id, issuer: "Tester",
        customer: { id: customer.id, code: customer.code, name: customer.name, shop: null, phone: customer.phone, phone2: null, nic: null, address: null, area: null, route: null, routeCode: null, stop: null, type: "retail" } }).returning();
      const pay = (amount: number) => db.transaction((tx) => createPayment(tx, { customerId: customer.id, method: "cash", amount, source: "office", collector: actor, allocations: [{ orderId: order.id, amount }] }));
      return { customer, order, sample, pay };
    }
    const stock = async (p: typeof a) => (await db.select().from(s.warehouseStock).where(eq(s.warehouseStock.productId, p.id)))[0];

    // 0) A plan that started recently shows no free package until the 7th month.
    const young = await plan(12, scheduleDate(today, -2));
    let st = await freePackageState(young.order.id);
    assert.ok(st?.stage === "waiting" && !st.conditions.sixMonths && st.conditions.unlockMonth === scheduleDate(today, 4).slice(0, 7), "shown before 6 months, locked");
    await assert.rejects(db.transaction((tx) => keepSampleFree(tx, young.order.id, actor)), /after 6 months/);

    // 1) Sample still held, 6 months passed: shown, waits for full payment, then can be kept free.
    const one = await plan(1);
    st = await freePackageState(one.order.id);
    assert.ok(st?.stage === "waiting" && st.conditions.sixMonths && !st.conditions.paid && st.conditions.outstanding === 500, "waits for payment after 6 months");
    await assert.rejects(db.transaction((tx) => keepSampleFree(tx, one.order.id, actor)), /fully paid/);
    await one.pay(500);
    st = await freePackageState(one.order.id);
    assert.equal(st?.stage, "ready");
    if (st?.stage !== "ready") throw new Error();
    assert.ok(st.conditions.paid && st.conditions.outstanding === 0);
    assert.ok(st.dates.length === 12 && st.dates.every((d) => d >= today), "12 upcoming months to send in");
    assert.equal(st.baseValue, 100);
    assert.deepEqual(st.packages.map((p) => [p.total, p.difference]), [[30, 0], [100, 0], [160, 60]]);
    await db.transaction((tx) => keepSampleFree(tx, one.order.id, actor));
    assert.equal((await db.select().from(s.samples).where(eq(s.samples.id, one.sample.id)))[0].status, "free");
    assert.equal((await freePackageState(one.order.id))?.stage, "done");
    await assert.rejects(db.transaction((tx) => keepSampleFree(tx, one.order.id, actor)), /already given/);

    // 2) Sample held, return it and send a bigger package in a later month: stock comes back, customer pays the difference.
    const two = await plan(1);
    await two.pay(500);
    st = await freePackageState(two.order.id);
    if (st?.stage !== "ready") throw new Error("not ready");
    const [cheap, same, big] = st.packages;
    const later = st.dates[2];
    await assert.rejects(db.transaction((tx) => sendFreePackage(tx, two.order.id, { id: cheap.id, version: cheap.version, difference: 0, date: later }, actor)), /at least the sample/);
    await assert.rejects(db.transaction((tx) => sendFreePackage(tx, two.order.id, { id: big.id, version: big.version, difference: 0, date: later }, actor)), /Prices changed/);
    await assert.rejects(db.transaction((tx) => sendFreePackage(tx, two.order.id, { id: big.id, version: big.version, difference: 60, date: "2000-01-01" }, actor)), /route date/);
    const before = await stock(a);
    const sent = await db.transaction((tx) => sendFreePackage(tx, two.order.id, { id: big.id, version: big.version, difference: 60, date: later }, actor));
    assert.equal(sent.order.deliveryDate, later, "sent in the chosen month");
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
    await assert.rejects(db.transaction((tx) => sendFreePackage(tx, two.order.id, { id: same.id, version: same.version, difference: 0, date: later }, actor)), /already given/);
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

    // 3) Two-month plan where the sample covered month 2: available after 6 months; same price = no charge.
    const three = await plan(2);
    await three.pay(500);
    await db.update(s.samples).set({ status: "used" }).where(eq(s.samples.id, three.sample.id));
    await db.insert(s.monthlyOrders).values({ parentId: three.order.id, month: scheduleDate(sevenMonthsAgo, 1).slice(0, 8) + "01", calledBy: "T", sampleId: three.sample.id });
    st = await freePackageState(three.order.id);
    if (st?.stage !== "ready") throw new Error("not ready after sample month");
    await assert.rejects(db.transaction((tx) => keepSampleFree(tx, three.order.id, actor)), /used for a month/);
    const first = st.dates[0];
    const free = await db.transaction((tx) => sendFreePackage(tx, three.order.id, { id: same.id, version: same.version, difference: 0, date: first }, actor));
    assert.equal(free.order.total, 0);
    const [used] = await db.select().from(s.samples).where(eq(s.samples.id, three.sample.id));
    assert.equal(used.status, "used");
    assert.equal(used.freeOrderId, free.order.id);

    // 4) A 10-month plan with no sample: shows "waiting" first, then the order's own package or a higher one.
    const [buyer] = await db.insert(s.customers).values({ name: "No sample", code: "NS", phone: "0779999999" }).returning();
    async function bare(months: number, start: string, no: string) {
      const [order] = await db.insert(s.orders).values({ customerId: buyer.id, number: no, peopleCount: months, deliveryDate: start, deliveryAddress: "Here", contactPhone: buyer.phone, status: "delivered", subtotal: 1000, total: 1000 }).returning();
      await db.insert(s.orderItems).values({ orderId: order.id, productId: a.id, productName: a.name, sku: a.sku, unit: a.unit, quantity: 1, unitPrice: 100, lineTotal: 100 });
      const [team] = await db.insert(s.teams).values({ name: "Team " + no }).returning();
      await db.insert(s.deliveries).values({ number: "DEL-" + no, orderId: order.id, teamId: team.id, deliveryDate: start, status: "delivered", deliveredValue: 1000, assignedByName: "T" });
      return order;
    }
    const fresh = await bare(10, scheduleDate(today, -1), "ORD-NS-1");
    assert.equal((await freePackageState(fresh.id))?.stage, "waiting", "plan without a sample: shown before 6 months");
    assert.equal(await freePackageState((await bare(3, sevenMonthsAgo, "ORD-NS-2")).id), null, "short plans have no free package");
    const plain = await bare(10, sevenMonthsAgo, "ORD-NS-3");
    assert.equal((await freePackageState(plain.id))?.stage, "waiting", "no-sample plan waits for payment");
    await db.transaction((tx) => createPayment(tx, { customerId: buyer.id, method: "cash", amount: 1000, source: "office", collector: actor, allocations: [{ orderId: plain.id, amount: 1000 }] }));
    st = await freePackageState(plain.id);
    if (st?.stage !== "ready") throw new Error("no-sample plan not ready");
    assert.equal(st.sample, null);
    assert.equal(st.baseValue, 100, "measured against the order's own package");
    await assert.rejects(db.transaction((tx) => keepSampleFree(tx, plain.id, actor)), /no sample/);
    const when = st.dates[1];
    await assert.rejects(db.transaction((tx) => sendFreePackage(tx, plain.id, { id: cheap.id, version: cheap.version, difference: 0, date: when }, actor)), /order's package/);
    const gift = await db.transaction((tx) => sendFreePackage(tx, plain.id, { id: big.id, version: big.version, difference: 60, date: when }, actor));
    assert.equal(gift.order.freeForOrderId, plain.id);
    assert.equal(gift.order.total, 60);
    assert.equal(gift.order.deliveryDate, when);
    const given = await freePackageState(plain.id);
    assert.ok(given?.stage === "done" && given.freeOrder?.id === gift.order.id);
    assert.equal(await freePackageState(gift.order.id), null, "a free order earns no free package");
    await assert.rejects(db.transaction((tx) => sendFreePackage(tx, plain.id, { id: big.id, version: big.version, difference: 60, date: when }, actor)), /already given/);
    assert.equal((await db.select().from(s.orders).where(eq(s.orders.id, sent.order.id)))[0].freeForOrderId, two.order.id, "sample free orders link back too");

    // Sample deliveries list: every status, with the free package order and counts.
    const { listSamples, sampleStatusCounts } = await import("../lib/samples");
    const all = await listSamples({}, 1, { includeFirst: true, size: 50 });
    assert.equal(all.length, 4);
    assert.ok(all.some((r) => r.freeOrder === sent.order.number));
    assert.deepEqual(await sampleStatusCounts({}, true), { free: 1, issued: 1, returned: 1, used: 1 });
    console.log("Free package: no-sample plans, locked until 6 months and full payment, chosen send month, return + higher package with difference, lower blocked, sample-month plans passed.");
  } finally {
    await client.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
