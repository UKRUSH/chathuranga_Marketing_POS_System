import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import type { Database } from "../lib/db";
import * as s from "../lib/db/schema";
import { changeRouteSchedule, extendRouteSchedules } from "../lib/route-schedule";
import { listRoutes, routeVisitDates } from "../lib/data/routes";
import { planMonths } from "../lib/data/plan-months";
import { monthlyEvents } from "../lib/data/monthly-calendar";

async function main() {
  const client = new PGlite();
  try {
    const local = drizzle(client, { schema: s });
    await migrate(local, { migrationsFolder: "drizzle" });
    const db = local as unknown as Database;
    Object.assign(globalThis, { __cmsDb: Promise.resolve(db) });
    const [vehicle] = await db.insert(s.vehicles).values({ registrationNo: "WP-1", type: "van" }).returning();
    const [team] = await db.insert(s.teams).values({ name: "T1", vehicleId: vehicle.id }).returning();
    const [route, other] = await db.insert(s.routes).values([
      { name: "A", code: "A", vehicleId: vehicle.id }, { name: "B", code: "B" }
    ]).returning();
    const [customer] = await db.insert(s.customers).values({ name: "C", code: "C", phone: "0770000000", routeId: route.id }).returning();
    const [plan, order] = await db.insert(s.orders).values(["2027-12-15", "2028-01-15"].map((deliveryDate, i) => ({
      customerId: customer.id, number: "ORD" + i, deliveryDate, planStart: deliveryDate, deliveryAddress: "Address",
      planRouteId: route.id, contactPhone: customer.phone, peopleCount: 6, total: 600, subtotal: 600, status: "assigned" as const,
    }))).returning();
    const [trip] = await db.insert(s.deliveries).values({ number: "D", orderId: order.id, teamId: team.id,
      vehicleId: vehicle.id, deliveryDate: order.deliveryDate, assignedByName: "T" }).returning();
    await db.insert(s.routeVisits).values(["2027-12-15","2028-01-06","2028-01-15","2028-02-15"].map(visitDate =>
      ({ routeId: route.id, vehicleId: vehicle.id, visitDate })));
    await db.insert(s.routeVisits).values({routeId: other.id, visitDate: "2028-01-16", vehicleId: vehicle.id});
    const move = (from: string, date: string, repeat = false, today = "2027-12-28") =>
      db.transaction(tx => changeRouteSchedule(tx, route.id, today, from, date, repeat));
    await assert.rejects(move("2028-01-15","2028-01-16"), /another route/);
    await assert.rejects(move("2028-01-15","2028-01-06"), /already runs/);
    await assert.rejects(move("2028-01-15","2027-12-27"), /today or a future date/);
    await move("2028-01-15","2027-12-28");
    const early = await planMonths(order.id);
    assert.equal(early?.rows[0].date, "2027-12-28");
    assert.equal(early?.rows[0].month, "2028-01");
    assert.equal(early?.rows[0].trip?.id, trip.id);
    const current = await planMonths(plan.id);
    assert.equal(current?.rows[1].date, "2027-12-28");
    assert.equal(current?.rows[1].month, "2028-01");
    assert.equal(current?.rows[2].date, "2028-02-15");
    assert.equal((await monthlyEvents("2027-12")).filter(x=>x.date === "2027-12-28").length, 2);
    assert.equal((await monthlyEvents("2028-01")).length, 0);
    await move("2027-12-28","2027-12-30");
    await move("2027-12-30","2028-01-20");
    assert.deepEqual(await routeVisitDates(route.id), ["2027-12-15","2028-01-06","2028-01-20","2028-02-15"]);
    assert.equal((await db.select().from(s.deliveries).where(eq(s.deliveries.id, trip.id)))[0].deliveryDate,"2028-01-20");
    assert.deepEqual((await planMonths(plan.id))?.rows.slice(0,3).map(x=>x.date),["2027-12-15","2028-01-20","2028-02-15"]);
    await move("2028-01-20","2028-01-31",true);
    assert.deepEqual((await routeVisitDates(route.id)).slice(0,5),["2027-12-15","2028-01-06","2028-01-31","2028-02-29","2028-03-31"]);
    await move("2028-02-29","2028-02-11",false,"2028-01-02");
    assert.deepEqual((await planMonths(plan.id))?.rows.slice(1,4).map(x=>x.date),["2028-01-31","2028-02-11","2028-03-31"]);
    assert.equal((await monthlyEvents("2028-02"))[0].date,"2028-02-11");
    const [card] = await listRoutes("2028-01-02");
    assert.equal(card.monthlyDay, 31);
    assert.equal(card.nextMonthOverride, "2028-02-11");
    await extendRouteSchedules(db,"2028-02-01");
    assert.ok((await routeVisitDates(route.id)).includes("2029-02-28"));
    await db.transaction(tx => changeRouteSchedule(tx, other.id, "2028-02-01", null, "2028-02-01", false));
    assert.ok((await routeVisitDates(other.id)).includes("2028-02-01"));
    await db.transaction(tx => changeRouteSchedule(tx, other.id, "2028-02-01", "2028-02-01", "2028-04-20", true));
    assert.ok((await routeVisitDates(other.id)).includes("2028-05-20"));
    console.log("Route changes, vehicle conflicts, orders, leap dates and rolling visits passed.");
  } finally { await client.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
