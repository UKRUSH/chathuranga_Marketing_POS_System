import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import type { Database } from "../lib/db";
import * as s from "../lib/db/schema";

// A monthly plan paid for a month before its first delivery is completed.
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
    const actor = { id: user.id, fullName: "Tester", role: "office" as const, sessionId: "test", username: "tester", mustChangePassword: false, employeeId: employee.id, outletOnly: false, outletId: null, employeeCode: "1", designation: "Office" };
    stub("../lib/auth/dal", { authorizeAction: async () => ({ ok: true, user: actor }) });

    const [customer] = await db.insert(s.customers).values({ name: "Buyer", code: "1", phone: "0770000000" }).returning();
    const [category] = await db.insert(s.categories).values({ name: "Test" }).returning();
    const [product] = await db.insert(s.products).values({ sku: "A", name: "A", sellingPrice: 100, categoryId: category.id }).returning();
    await db.insert(s.warehouseStock).values({ productId: product.id, onHand: 10, reserved: 1 });
    const [vehicle] = await db.insert(s.vehicles).values({ registrationNo: "T-1", type: "van" }).returning();
    const [route] = await db.insert(s.routes).values({ name: "R", code: "RT-1" }).returning();
    await db.insert(s.teams).values({ name: "Team", vehicleId: vehicle.id });
    await db.update(s.customers).set({ routeId: route.id });
    const [root] = await db.insert(s.orders).values({ customerId: customer.id, number: "PLAN", peopleCount: 3, deliveryDate: "2099-12-29", deliveryAddress: "Here", contactPhone: customer.phone, status: "confirmed", subtotal: 300, total: 300 }).returning();
    await db.insert(s.orderItems).values({ orderId: root.id, productId: product.id, sku: "A", productName: "A", unit: product.unit, quantity: 1, reservedQuantity: 1, unitPrice: 300, lineTotal: 300 });
    await db.insert(s.routeVisits).values({ routeId: route.id, vehicleId: vehicle.id, visitDate: root.deliveryDate });
    const { recordMonthlyCall } = await import("../lib/monthly-orders");
    await db.transaction((tx) => recordMonthlyCall(tx, root.id, root.deliveryDate, "included", actor));

    const { recordMonthPayment } = await import("../app/(app)/payments/actions");
    const { planMonths } = await import("../lib/data/plan-months");
    // The screenshot case: first month not delivered yet, nothing billed — paying ahead must work.
    const ahead = await recordMonthPayment(root.id, "2099-12", { method: "cash", amount: "60" });
    assert.equal(ahead.status, "success", ahead.message);
    assert.match((await recordMonthPayment(root.id, "2100-01", { method: "cash", amount: "300" })).message ?? "", /left to pay/);
    let plan = await planMonths(root.id);
    assert.equal(plan?.rows[0].paid, 60);
    assert.equal(plan?.remaining, 240);

    // The delivery page asks for less: the advance comes off what the rep collects.
    const { getDelivery } = await import("../lib/data/delivery");
    const [delivery] = await db.select().from(s.deliveries).where(eq(s.deliveries.orderId, root.id));
    assert.equal((await getDelivery(delivery.id, actor))?.paidAhead, 60);
    const [item] = await db.select().from(s.deliveryItems).where(eq(s.deliveryItems.deliveryId, delivery.id));
    const { completeDelivery } = await import("../app/(app)/deliveries/actions");
    await db.update(s.customers).set({ creditLimit: 1000 });
    const tooMuch = await completeDelivery(delivery.id, { lines: [{ itemId: item.id, delivered: "1" }], receiverName: "Buyer", note: "", payment: { method: "cash", amount: "300" } });
    assert.match(tooMuch.message ?? "", /at most/);
    const done = await completeDelivery(delivery.id, { lines: [{ itemId: item.id, delivered: "1" }], receiverName: "Buyer", note: "", payment: { method: "cash", amount: "40" } });
    assert.equal(done.status, "success", done.message);
    plan = await planMonths(root.id);
    assert.equal(plan?.rows[0].paid, 100);
    assert.equal(plan?.remaining, 200);
    const later = await recordMonthPayment(root.id, "2100-01", { method: "cash", amount: "100" });
    assert.equal(later.status, "success", later.message);
    assert.equal((await planMonths(root.id))?.remaining, 100);
    console.log("Plan payments: paid ahead of delivery, door collection reduced, over-payment blocked passed.");
  } finally {
    await client.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
