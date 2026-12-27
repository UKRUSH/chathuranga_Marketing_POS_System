import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { sql } from "drizzle-orm";
import type { Database } from "../lib/db";
import * as s from "../lib/db/schema";
import { todayIso } from "../lib/format";

// Day crew: set from the route's day sheet for one date; the regular crew stays; the person works as that vehicle's team.
async function main() {
  const client = new PGlite();
  try {
    const local = drizzle(client, { schema: s });
    await migrate(local, { migrationsFolder: "drizzle" });
    const db = local as unknown as Database;
    Object.assign(globalThis, { __cmsDb: Promise.resolve(db) });
    const { dayCrew, dayCrews, addDayCrew, removeDayCrew, resetDayCrew, dayTeamOf, dayCandidates } = await import("../lib/day-crew");
    const { getMyTeam, myTeamIdSql } = await import("../lib/data/delivery");
    const D = todayIso();

    const person = async (name: string, designation: string) => (await db.insert(s.employees).values({ fullName: name, code: name, phone: "07" + name.padEnd(8, "0").slice(0, 8).replace(/\D/g, "1"), designation }).returning())[0];
    const l1 = await person("Lead1", "Team Leader");
    const h1 = await person("Help1", "Helper");
    const l2 = await person("Lead2", "Team Leader");
    const d2 = await person("Driv2", "Driver");
    const office = await person("Offic", "Office Staff");
    const [v1] = await db.insert(s.vehicles).values({ registrationNo: "V-1", type: "van" }).returning();
    const [v2] = await db.insert(s.vehicles).values({ registrationNo: "V-2", type: "van" }).returning();
    const [t1] = await db.insert(s.teams).values({ name: "V-1", vehicleId: v1.id }).returning();
    const [t2] = await db.insert(s.teams).values({ name: "V-2", vehicleId: v2.id }).returning();
    await db.insert(s.teamMembers).values([{ teamId: t1.id, employeeId: l1.id, role: "leader" }, { teamId: t1.id, employeeId: h1.id, role: "helper" }, { teamId: t2.id, employeeId: l2.id, role: "leader" }]);
    const tx = <T,>(fn: Parameters<typeof db.transaction<T>>[0]) => db.transaction(fn);

    // Regular crew until a day crew is set.
    let crew = await dayCrew(v1.id, D);
    assert.equal(crew.custom, false);
    assert.deepEqual(crew.members.map((m) => m.fullName), ["Lead1", "Help1"]);

    await assert.rejects(tx((t) => addDayCrew(t, v1.id, D, l2.id, "leader", "Office")), /already has a team leader/);
    // That failed add rolled back, so the day is still on the regular crew.
    assert.equal((await dayCrew(v1.id, D)).custom, false);
    await tx((t) => removeDayCrew(t, v1.id, D, l1.id, "Office"));
    await tx((t) => addDayCrew(t, v1.id, D, l2.id, "leader", "Office"));
    await tx((t) => addDayCrew(t, v1.id, D, d2.id, "driver", "Office"));
    crew = await dayCrew(v1.id, D);
    assert.equal(crew.custom, true);
    assert.deepEqual(crew.members.map((m) => [m.fullName, m.role]), [["Lead2", "leader"], ["Driv2", "driver"], ["Help1", "helper"]]);
    // The regular crew is untouched.
    assert.deepEqual((await db.select().from(s.teamMembers)).length, 3);

    await assert.rejects(tx((t) => addDayCrew(t, v2.id, D, l2.id, "leader", "Office")), /already works on V-1/);
    await assert.rejects(tx((t) => addDayCrew(t, v1.id, D, office.id, "helper", "Office")), /not a helper/);
    await assert.rejects(tx((t) => addDayCrew(t, v1.id, D, d2.id, "driver", "Office")), /already in this day's crew/);

    // On that day Lead2 works as V-1's team, everywhere the team is looked up.
    assert.equal((await dayTeamOf(db, l2.id, D))?.teamId, t1.id);
    const user = { employeeId: l2.id, role: "team_leader" } as Parameters<typeof getMyTeam>[0];
    assert.equal((await getMyTeam(user))?.teamId, t1.id);
    const [{ team }] = (await db.execute(sql`select ${myTeamIdSql(user)} as team`)).rows as { team: string }[];
    assert.equal(team, t1.id);
    // Lead1 (removed for the day) still has the regular team.
    assert.equal((await getMyTeam({ ...user, employeeId: l1.id }))?.teamId, t1.id);

    const candidates = await dayCandidates(D);
    assert.equal(candidates.find((c) => c.id === l2.id)?.busyOn, "V-1");
    assert.equal(candidates.find((c) => c.id === l1.id)?.regularOn, "V-1");
    assert.ok(!candidates.some((c) => c.id === office.id), "office staff are not crew");
    assert.deepEqual([...(await dayCrews(v1.id, [D, "2099-01-01"])).keys()], [D]);

    // Coming days: Lead2 is on V-1 today (day crew); Lead1, off V-1 today, is not.
    const { mySheets } = await import("../lib/day-crew");
    const [route] = await db.insert(s.routes).values({ name: "R", code: "RT-1" }).returning();
    const next = new Date(Date.parse(D + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
    await db.insert(s.routeVisits).values([{ routeId: route.id, vehicleId: v1.id, visitDate: D }, { routeId: route.id, vehicleId: v1.id, visitDate: next }]);
    assert.deepEqual((await mySheets(l2.id, D)).map((x) => [x.date, x.plate, x.custom]), [[D, "V-1", true]]);
    assert.deepEqual((await mySheets(l1.id, D)).map((x) => [x.date, x.custom]), [[next, false]], "regular days only where V-1 has no day crew");
    // Expenses: that day's leader (Lead2, via the day crew) may add them; the regular leader (Lead1) may not.
    const { canRecordTripExpenses, tripMoney } = await import("../lib/data/trips");
    assert.equal(await canRecordTripExpenses({ role: "team_leader", employeeId: l2.id }, v1.id, D, D), true);
    assert.equal(await canRecordTripExpenses({ role: "team_leader", employeeId: l1.id }, v1.id, D, D), false);
    assert.equal(await canRecordTripExpenses({ role: "team_leader", employeeId: l1.id }, v1.id, next, D), false, "not ahead of the day");
    // The day's money: delivered + POS = income; payments collected; expenses; net.
    const [u] = await db.insert(s.users).values({ employeeId: l2.id, username: "lead2", passwordHash: "x", role: "team_leader" }).returning();
    const [cust] = await db.insert(s.customers).values({ name: "C", code: "C1", phone: "0779999999" }).returning();
    const [ord] = await db.insert(s.orders).values({ customerId: cust.id, number: "O-1", deliveryDate: D, deliveryAddress: "x", contactPhone: cust.phone, status: "delivered", total: 1000, subtotal: 1000 }).returning();
    await db.insert(s.deliveries).values({ number: "DL-1", orderId: ord.id, teamId: t1.id, vehicleId: v1.id, deliveryDate: D, status: "delivered", deliveredValue: 1000, collectedAmount: 600, assignedByName: "T", completedAt: new Date(D + "T06:00:00Z") });
    await db.insert(s.payments).values({ number: "PAY-1", customerId: cust.id, method: "cash", status: "confirmed", amount: 600, source: "delivery", collectedByName: "Lead2", vehicleId: v1.id });
    await db.insert(s.tripExpenses).values([{ vehicleId: v1.id, expenseDate: D, category: "fuel", amount: 250, createdById: u.id, createdByName: "Lead2" }, { vehicleId: v1.id, expenseDate: D, category: "food", amount: 50, createdById: u.id, createdByName: "Lead2" }]);
    const money = await tripMoney(v1.id, D);
    assert.deepEqual([money?.delivered, money?.income, money?.collected, money?.expenses, money?.net, money?.cashLeft], [1000, 1000, 600, 300, 700, 300]);
    // The admin trips report uses the vehicle's full trip (as its daily report).
    const { fullTripReport } = await import("../lib/data/trip-report");
    const full = await fullTripReport(v1.id, D);
    assert.deepEqual([full?.deliveredValue, full?.paid, full?.remaining, full?.expenseTotal, full?.expenseBy.fuel, full?.expenseBy.food, full?.net],
      [1000, 600, 400, 300, 250, 50, 700]);
    assert.deepEqual(full?.crew.map((c) => c.name).sort(), ["Driv2", "Help1", "Lead2"], "the day's crew");
    // Team leaders see routes by default (their own permission, without the customer list).
    const { can } = await import("../lib/auth/permissions");
    assert.equal(can("team_leader", "routes.view"), true);
    await tx((t) => resetDayCrew(t, v1.id, D));
    crew = await dayCrew(v1.id, D);
    assert.equal(crew.custom, false);
    assert.equal((await getMyTeam(user))?.teamId, t2.id, "back on the regular vehicle");
    console.log("Day crew: regular by default, set for one day, guards, works as that vehicle's team, reset passed.");
  } finally {
    await client.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
