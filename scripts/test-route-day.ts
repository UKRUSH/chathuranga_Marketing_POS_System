import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq, sql } from "drizzle-orm";
import type { Database } from "../lib/db";
import * as s from "../lib/db/schema";

// A route's day sheet: vehicle + crew, load list (deliveries + samples issued that day), orders waiting.
async function main() {
  const client = new PGlite();
  try {
    const local = drizzle(client, { schema: s });
    await migrate(local, { migrationsFolder: "drizzle" });
    const db = local as unknown as Database;
    Object.assign(globalThis, { __cmsDb: Promise.resolve(db) });
    const { routeDay } = await import("../lib/data/route-day");
    const D = "2099-03-10";

    const [employee] = await db.insert(s.employees).values({ fullName: "Kamal", code: "E1", phone: "0771112222", designation: "Team Leader" }).returning();
    const [user] = await db.insert(s.users).values({ employeeId: employee.id, username: "kamal", passwordHash: "x", role: "team_leader" }).returning();
    const [category] = await db.insert(s.categories).values({ name: "Test" }).returning();
    const [rice] = await db.insert(s.products).values({ sku: "RICE", name: "Rice", sellingPrice: 10, categoryId: category.id, unit: "kg" }).returning();
    const [soap] = await db.insert(s.products).values({ sku: "SOAP", name: "Soap", sellingPrice: 5, categoryId: category.id }).returning();
    const [vehicle] = await db.insert(s.vehicles).values({ registrationNo: "WP-1", type: "van" }).returning();
    const [team] = await db.insert(s.teams).values({ name: "WP-1", vehicleId: vehicle.id }).returning();
    await db.insert(s.teamMembers).values({ teamId: team.id, employeeId: employee.id, role: "leader" });
    const [route] = await db.insert(s.routes).values({ name: "Malabe", code: "RT-1" }).returning();
    const [other] = await db.insert(s.routes).values({ name: "Other", code: "RT-9" }).returning();
    await db.insert(s.routeVisits).values({ routeId: route.id, vehicleId: vehicle.id, visitDate: D });
    const customer = async (name: string, routeId: string | null, stop: number) =>
      (await db.insert(s.customers).values({ name, code: name, phone: "0770000" + String(name.length * 100 + stop).padStart(3, "0"), routeId, routeStop: stop }).returning())[0];
    const a = await customer("A", route.id, 2);
    const b = await customer("B", route.id, 1);
    const far = await customer("Far", other.id, 1);

    const order = async (c: typeof a, status: "assigned" | "confirmed", lines: [typeof rice, number][], planRouteId: string | null = null) => {
      const [o] = await db.insert(s.orders).values({ customerId: c.id, number: "ORD-" + c.code + status, deliveryDate: D, deliveryAddress: "Addr " + c.code, contactPhone: c.phone, status, planRouteId, total: 100, subtotal: 100 }).returning();
      const items = await db.insert(s.orderItems).values(lines.map(([p, q]) => ({ orderId: o.id, productId: p.id, sku: p.sku, productName: p.name, unit: p.unit, quantity: q, unitPrice: 1, lineTotal: q }))).returning();
      if (status === "assigned") {
        const [d] = await db.insert(s.deliveries).values({ number: "DEL-" + c.code, orderId: o.id, teamId: team.id, vehicleId: vehicle.id, deliveryDate: D, assignedByName: "T" }).returning();
        await db.insert(s.deliveryItems).values(items.map((i) => ({ deliveryId: d.id, orderItemId: i.id, productId: i.productId, productName: i.productName, unit: i.unit, quantity: i.quantity })));
      }
      return o;
    };
    await order(a, "assigned", [[rice, 2.5], [soap, 3]]);
    await order(b, "assigned", [[rice, 1]]);
    await order(far, "assigned", [[soap, 99]]); // other route's customer: delivery is on our vehicle+day → counts
    await order(b, "confirmed", [[soap, 4]]); // not on a delivery yet
    const cust = { id: a.id, code: "A", name: "A", shop: null, phone: a.phone, phone2: null, nic: null, address: null, area: null, route: "Malabe", routeCode: "RT-1", stop: 2, type: "retail" };
    await db.insert(s.samples).values({ id: crypto.randomUUID(), customerId: a.id, customer: cust, packageName: "PKG-1 / Trial", lines: [{ productId: soap.id, name: "Soap", unit: soap.unit, quantity: 2 }], issuedBy: user.id, issuer: "Kamal", issuedAt: new Date(D + "T06:00:00Z") });
    await db.insert(s.samples).values({ id: crypto.randomUUID(), customerId: a.id, customer: cust, packageName: "Other day", lines: [{ productId: soap.id, name: "Soap", unit: soap.unit, quantity: 50 }], issuedBy: user.id, issuer: "Kamal", issuedAt: new Date("2099-03-11T06:00:00Z") });

    const day = await routeDay(route.id, D);
    assert.ok(day);
    assert.equal(day.vehicle?.registrationNo, "WP-1");
    assert.deepEqual(day.crew.map((m) => [m.fullName, m.role]), [["Kamal", "leader"]]);
    assert.deepEqual(day.deliveries.map((x) => x.customer).sort(), ["A", "B", "Far"]);
    assert.equal(day.deliveries.length, 3, "two route customers + one delivery riding on the route's visit");
    assert.deepEqual(day.products.map((x) => [x.name, x.quantity, x.drops]), [["Rice", 3.5, 2], ["Soap", 102, 2]]);
    assert.deepEqual(day.samples.map((x) => x.packageName), ["PKG-1 / Trial"], "only samples issued that day");
    assert.deepEqual(day.combined.map((x) => [x.name, x.orders, x.samples, x.quantity]), [["Rice", 3.5, 0, 3.5], ["Soap", 102, 2, 104]]);
    assert.deepEqual(day.waiting.map((w) => [w.customer, w.items.map((i) => i.quantity)]), [["B", [4]]]);
    // Payment per drop: what is left on the order (orders above are 100 each, nothing paid yet).
    const dropA = day.deliveries.find((x) => x.customer === "A")!;
    assert.deepEqual([dropA.payment.monthly, dropA.payment.toCollect, dropA.payment.remaining], [false, 100, 100]);
    assert.equal(day.toCollect, 300);
    // A monthly sub-order collects one month's share of its plan (900 over 3 months = 300).
    const [plan] = await db.insert(s.orders).values({ customerId: b.id, number: "PLAN", peopleCount: 3, deliveryDate: "2099-01-10", deliveryAddress: "B", contactPhone: b.phone, status: "delivered", total: 900, subtotal: 900 }).returning();
    const [child] = await db.insert(s.orders).values({ customerId: b.id, number: "PLAN-02", deliveryDate: D, deliveryAddress: "B home", contactPhone: b.phone, status: "assigned", total: 0, shipmentPackage: "Family pack" }).returning();
    await db.insert(s.monthlyOrders).values({ parentId: plan.id, childId: child.id, month: "2099-03-01", calledBy: "T" });
    const [ci] = await db.insert(s.orderItems).values({ orderId: child.id, productId: rice.id, sku: "RICE", productName: "Rice", unit: "kg", quantity: 5, unitPrice: 0, lineTotal: 0 }).returning();
    const [cd] = await db.insert(s.deliveries).values({ number: "DEL-PLAN", orderId: child.id, teamId: team.id, vehicleId: vehicle.id, deliveryDate: D, assignedByName: "T" }).returning();
    await db.insert(s.deliveryItems).values({ deliveryId: cd.id, orderItemId: ci.id, productId: rice.id, productName: "Rice", unit: "kg", quantity: 5 });
    const withPlan = await routeDay(route.id, D);
    const monthly = withPlan!.deliveries.find((x) => x.orderNumber === "PLAN-02")!;
    assert.equal(monthly.packageLabel, "Family pack");
    assert.deepEqual([monthly.payment.monthly, monthly.payment.planNumber, monthly.payment.toCollect, monthly.payment.remaining], [true, "PLAN", 300, 900]);
    assert.equal(withPlan!.toCollect, 600);

    // A day the route does not run, and the other route.
    const empty = await routeDay(route.id, "2099-03-12");
    assert.equal(empty?.visit, false);
    assert.equal(empty?.combined.length, 0);
    const farDay = await routeDay(other.id, D);
    assert.deepEqual(farDay?.products.map((x) => [x.name, x.quantity]), [["Soap", 99]], "its own customer's delivery");
    // Route filters on the Orders and samples pages.
    const { listOrders } = await import("../lib/data/orders");
    const { listSamples, sampleStatusCounts } = await import("../lib/samples");
    const office = { id: user.id, role: "office", employeeId: employee.id } as Parameters<typeof listOrders>[1];
    const onRoute = await listOrders({ routeId: route.id, page: 1 }, office);
    assert.deepEqual(onRoute.rows.map((x) => x.number).sort(), ["ORD-Aassigned", "ORD-Bassigned", "ORD-Bconfirmed", "PLAN", "PLAN-02"]);
    assert.deepEqual((await listOrders({ routeId: other.id, page: 1 }, office)).rows.map((x) => x.number), ["ORD-Farassigned"]);
    assert.equal((await listSamples({ route: route.id }, 1, { includeFirst: true })).length, 2);
    assert.equal((await listSamples({ route: other.id }, 1, { includeFirst: true })).length, 0);
    assert.deepEqual(await sampleStatusCounts({ route: route.id }, true), { issued: 2 });
    // A crew's samples: issued on a day its vehicle ran the route (the other-day sample is not theirs).
    assert.deepEqual((await listSamples({ vehicleId: vehicle.id }, 1, { includeFirst: true })).map((x) => x.sample.packageName), ["PKG-1 / Trial"]);
    // Delivering a sample: marked once, shows on the lists and the customer's page, undo by the office.
    const { markSampleDelivered, undoSampleDelivered } = await import("../lib/samples");
    const [mine] = await listSamples({ vehicleId: vehicle.id }, 1, { includeFirst: true });
    const crewActor = { id: user.id, fullName: "Kamal" };
    await db.transaction((tx) => markSampleDelivered(tx, mine.sample.id, "Mr A", crewActor));
    await assert.rejects(db.transaction((tx) => markSampleDelivered(tx, mine.sample.id, "Mr A", crewActor)), /already marked delivered/);
    assert.equal((await listSamples({ delivered: "yes" }, 1, { includeFirst: true })).length, 1);
    assert.equal((await listSamples({ delivered: "no" }, 1, { includeFirst: true })).length, 1);
    const { customerPackageStates } = await import("../lib/sample-rewards");
    const [state] = await customerPackageStates([a.id]);
    const shown = state.samples.find((x) => x.id === mine.sample.id)!;
    assert.deepEqual([shown.receiverName, shown.deliveredBy, shown.lines[0].name], ["Mr A", "Kamal", "Soap"]);
    assert.equal(state.samples.length, 2, "every sample of the customer, delivered or not");
    await db.transaction((tx) => undoSampleDelivered(tx, mine.sample.id));
    assert.equal((await listSamples({ delivered: "yes" }, 1, { includeFirst: true })).length, 0);

    // Unload check: what was loaded but not handed over comes back.
    const { routeDayReturns } = await import("../lib/data/route-day");
    const [dA] = await db.select().from(s.deliveries).where(eq(s.deliveries.number, "DEL-A"));
    await db.update(s.deliveryItems).set({ deliveredQuantity: sql`quantity` }).where(eq(s.deliveryItems.deliveryId, dA.id));
    await db.update(s.deliveries).set({ status: "delivered" }).where(eq(s.deliveries.id, dA.id));
    const [dB] = await db.select().from(s.deliveries).where(eq(s.deliveries.number, "DEL-B"));
    await db.update(s.deliveries).set({ status: "failed", failureReason: "shop_closed" }).where(eq(s.deliveries.id, dB.id));
    const back = routeDayReturns((await routeDay(route.id, D))!);
    // Rice: 2.5 (A, delivered) + 1 (B, failed) + 5 (PLAN-02, not finished) loaded → 6 back. Soap: 3 (A) + 99 (Far, open) → 99 back.
    // Samples are checked on their own, so the sample's 2 soap are not in the product list.
    assert.deepEqual(back.toReturn.map((x) => [x.name, x.loaded, x.delivered, x.back]), [["Rice", 8.5, 2.5, 6], ["Soap", 102, 3, 99]]);
    assert.deepEqual(back.drops.map((x) => x.number).sort(), ["DEL-B", "DEL-Far", "DEL-PLAN"]);
    assert.equal(back.samples.length, 1);
    assert.equal(back.open, 2);

    // Unload check: products counted (short → missing), samples returned to inventory or missing.
    const { unloadChecks, unloadResult } = await import("../lib/data/route-day");
    const { saveProductCounts, checkSample } = await import("../lib/unload-check");
    const unloadDay = (await routeDay(route.id, D))!;
    const store = { id: user.id, fullName: "Store" };
    await db.transaction((tx) => saveProductCounts(tx, unloadDay, back, [{ productId: rice.id, unit: rice.unit, counted: 6 }, { productId: soap.id, unit: soap.unit, counted: 97 }], store));
    let check = unloadResult(back, await unloadChecks(route.id, D));
    assert.deepEqual(check.products.map((x) => [x.name, x.check?.counted, x.missing]), [["Rice", 6, 0], ["Soap", 97, 2]]);
    assert.deepEqual(check.missing.map((m) => [m.name, m.quantity, m.from]), [["Soap", 2, "Deliveries"]]);
    assert.equal(check.productsChecked, true);
    assert.equal(check.samplesChecked, false);
    // A recount replaces the first count.
    await db.transaction((tx) => saveProductCounts(tx, unloadDay, back, [{ productId: soap.id, unit: soap.unit, counted: 99 }], store));
    check = unloadResult(back, await unloadChecks(route.id, D));
    assert.equal(check.missing.length, 0);
    await assert.rejects(db.transaction((tx) => saveProductCounts(tx, unloadDay, back, [{ productId: crypto.randomUUID(), unit: "pcs", counted: 1 }], store)), /not on this trip/);
    await assert.rejects(db.transaction((tx) => saveProductCounts(tx, unloadDay, back, [{ productId: rice.id, unit: rice.unit, counted: -1 }], store)), /counted quantity/);
    // The sample: first not found (missing), then found and returned to inventory.
    const smp = back.samples[0];
    await db.transaction((tx) => checkSample(tx, unloadDay, back, smp.id, "missing", store));
    check = unloadResult(back, await unloadChecks(route.id, D));
    assert.deepEqual(check.missing.map((m) => [m.name, m.quantity, m.from]), [["Soap", 2, `Sample SMP-${smp.number}`]]);
    const stockOf = async () => Number((await db.select().from(s.warehouseStock).where(eq(s.warehouseStock.productId, soap.id)))[0]?.onHand ?? 0);
    const soapBefore = await stockOf();
    await db.transaction((tx) => checkSample(tx, unloadDay, back, smp.id, "returned", store));
    const [returned] = await db.select().from(s.samples).where(eq(s.samples.id, smp.id));
    assert.equal(returned.status, "returned", "the Samples page shows it as returned");
    assert.equal(await stockOf(), soapBefore + 2, "its products are back in stock");
    const back2 = routeDayReturns((await routeDay(route.id, D))!);
    check = unloadResult(back2, await unloadChecks(route.id, D));
    assert.equal(check.samples.find((x) => x.id === smp.id)?.state, "returned");
    assert.equal(check.missing.length, 0);
    assert.equal(check.samplesChecked, true);
    await assert.rejects(db.transaction((tx) => checkSample(tx, unloadDay, back2, smp.id, "returned", store)), /already back in inventory/);

    // A sample of a customer with no route counts on the route of their monthly plan.
    const [noRoute] = await db.insert(s.customers).values({ name: "NoRoute", code: "NR", phone: "0775550001" }).returning();
    await db.insert(s.orders).values({ customerId: noRoute.id, number: "PLAN-NR", peopleCount: 3, planRouteId: route.id, deliveryDate: D, deliveryAddress: "x", contactPhone: noRoute.phone, status: "draft", total: 300, subtotal: 300 });
    await db.insert(s.samples).values({ id: crypto.randomUUID(), customerId: noRoute.id, customer: { ...cust, id: noRoute.id, routeCode: null }, packageName: "Plan sample", lines: [{ productId: soap.id, name: "Soap", unit: soap.unit, quantity: 1 }], issuedBy: user.id, issuer: "Kamal", issuedAt: new Date(D + "T07:00:00Z") });
    assert.ok((await routeDay(route.id, D))!.samples.some((x) => x.packageName === "Plan sample"));
    assert.ok(!(await routeDay(other.id, D))!.samples.some((x) => x.packageName === "Plan sample"));

    // Team leaders never get the customer list, even if the roles page grants it.
    const { applyRolePermissionOverrides, can } = await import("../lib/auth/permissions");
    applyRolePermissionOverrides({ team_leader: ["customers.view", "customers.manage", "routes.view"] });
    assert.deepEqual([can("team_leader", "customers.view"), can("team_leader", "customers.manage"), can("team_leader", "routes.view"), can("office", "customers.view")], [false, false, true, true]);
    applyRolePermissionOverrides(null);
    console.log("Route day: vehicle, crew, load list with samples, drops, waiting orders passed.");
  } finally {
    await client.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
