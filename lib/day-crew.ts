import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema, type Database, type Transaction } from "@/lib/db";
import type { TeamMemberRole } from "@/lib/db/schema";
import { crewRoleOf, isCrewRole, TEAM_ROLES } from "@/lib/delivery-labels";
import { todayIso } from "@/lib/format";
import { StockError } from "@/lib/inventory";

const { vehicleDayCrew: dc, employees: e, teamMembers: tm, teams: t, vehicles: v } = schema;
const ROLE_ORDER = sql`case ${dc.role} when 'leader' then 0 when 'sales_rep' then 1 when 'driver' then 2 else 3 end`;
const TM_ORDER = sql`case ${tm.role} when 'leader' then 0 when 'sales_rep' then 1 when 'driver' then 2 else 3 end`;

export type DayCrewMember = { id: string; employeeId: string; fullName: string; code: string; phone: string | null; role: TeamMemberRole };

/** The vehicle's regular crew (its team). */
async function regular(db: Database | Transaction, vehicleId: string): Promise<DayCrewMember[]> {
  return db
    .select({ id: tm.id, employeeId: e.id, fullName: e.fullName, code: e.code, phone: e.phone, role: tm.role })
    .from(tm)
    .innerJoin(t, eq(t.id, tm.teamId))
    .innerJoin(e, eq(e.id, tm.employeeId))
    .where(eq(t.vehicleId, vehicleId))
    .orderBy(TM_ORDER, asc(e.fullName));
}

/** Who works on the vehicle that day: the day crew if one was set, else the regular crew. */
export async function dayCrew(vehicleId: string, date: string, conn?: Database | Transaction) {
  const db = conn ?? (await getDb());
  const rows = await db
    .select({ id: dc.id, employeeId: e.id, fullName: e.fullName, code: e.code, phone: e.phone, role: dc.role })
    .from(dc)
    .innerJoin(e, eq(e.id, dc.employeeId))
    .where(and(eq(dc.vehicleId, vehicleId), eq(dc.workDate, date)))
    .orderBy(ROLE_ORDER, asc(e.fullName));
  const members = rows.length ? rows : await regular(db, vehicleId);
  return { custom: rows.length > 0, members: date < todayIso() ? members : members.filter((m) => isCrewRole(m.role)) };
}

/** Day crews of a vehicle for many days (only the days that have one). */
export async function dayCrews(vehicleId: string, dates: string[]) {
  if (!dates.length) return new Map<string, DayCrewMember[]>();
  const db = await getDb();
  const rows = await db
    .select({ date: sql<string>`to_char(${dc.workDate},'YYYY-MM-DD')`, id: dc.id, employeeId: e.id, fullName: e.fullName, code: e.code, phone: e.phone, role: dc.role })
    .from(dc)
    .innerJoin(e, eq(e.id, dc.employeeId))
    .where(and(eq(dc.vehicleId, vehicleId), inArray(dc.workDate, dates)))
    .orderBy(ROLE_ORDER, asc(e.fullName));
  const out = new Map<string, DayCrewMember[]>();
  for (const { date, ...m } of rows) out.set(date, [...(out.get(date) ?? []), m]);
  return out;
}

/** A day's own crew starts as a copy of the regular crew (people already on another vehicle that day are left out). */
async function ensureCustom(tx: Transaction, vehicleId: string, date: string, by: string) {
  const [any] = await tx.select({ id: dc.id }).from(dc).where(and(eq(dc.vehicleId, vehicleId), eq(dc.workDate, date))).limit(1);
  if (any) return;
  const members = await regular(tx, vehicleId);
  for (const m of members.filter((member) => isCrewRole(member.role)))
    await tx.insert(dc).values({ vehicleId, workDate: date, employeeId: m.employeeId, role: m.role, addedByName: by }).onConflictDoNothing();
}

async function lockVehicle(tx: Transaction, vehicleId: string) {
  const [vehicle] = await tx.select().from(v).where(eq(v.id, vehicleId)).for("update");
  if (!vehicle) throw new StockError("This vehicle no longer exists.");
  if (!vehicle.isActive) throw new StockError(`${vehicle.registrationNo} is deactivated.`);
  return vehicle;
}

export async function addDayCrew(tx: Transaction, vehicleId: string, date: string, employeeId: string, role: TeamMemberRole, by: string) {
  const vehicle = await lockVehicle(tx, vehicleId);
  await ensureCustom(tx, vehicleId, date, by);
  const [person] = await tx.select().from(e).where(eq(e.id, employeeId));
  if (!person || person.status !== "active") throw new StockError("Choose an active employee.");
  if (crewRoleOf(person.designation) !== role) throw new StockError(`${person.fullName} is a ${person.designation}, not a ${TEAM_ROLES[role].toLowerCase()}.`);
  const [busy] = await tx
    .select({ plate: v.registrationNo, vehicleId: dc.vehicleId })
    .from(dc).innerJoin(v, eq(v.id, dc.vehicleId))
    .where(and(eq(dc.workDate, date), eq(dc.employeeId, employeeId)));
  if (busy) throw new StockError(busy.vehicleId === vehicleId ? `${person.fullName} is already in this day's crew.` : `${person.fullName} already works on ${busy.plate} that day.`);
  if (role === "leader") {
    const [leader] = await tx.select({ id: dc.id }).from(dc).where(and(eq(dc.vehicleId, vehicleId), eq(dc.workDate, date), eq(dc.role, "leader")));
    if (leader) throw new StockError("This day already has a team leader. Remove them first.");
  }
  await tx.insert(dc).values({ vehicleId, workDate: date, employeeId, role, addedByName: by });
  return `${person.fullName} added to ${vehicle.registrationNo} for ${date} as ${TEAM_ROLES[role].toLowerCase()}`;
}

export async function removeDayCrew(tx: Transaction, vehicleId: string, date: string, employeeId: string, by: string) {
  const vehicle = await lockVehicle(tx, vehicleId);
  await ensureCustom(tx, vehicleId, date, by);
  const [row] = await tx.delete(dc).where(and(eq(dc.vehicleId, vehicleId), eq(dc.workDate, date), eq(dc.employeeId, employeeId))).returning();
  if (!row) throw new StockError("That person is not in this day's crew.");
  const [p] = await tx.select({ fullName: e.fullName }).from(e).where(eq(e.id, employeeId));
  return `${p?.fullName ?? "Member"} removed from ${vehicle.registrationNo} for ${date}`;
}

/** Back to the regular crew for that day. */
export async function resetDayCrew(tx: Transaction, vehicleId: string, date: string) {
  const vehicle = await lockVehicle(tx, vehicleId);
  await tx.delete(dc).where(and(eq(dc.vehicleId, vehicleId), eq(dc.workDate, date)));
  return `${vehicle.registrationNo} uses its regular crew on ${date}`;
}

/** The team a person works with on `date` through a day crew (null when they have none that day). */
export async function dayTeamOf(db: Database | Transaction, employeeId: string, date: string) {
  const [row] = await db
    .select({ teamId: t.id, role: dc.role, teamName: t.name, isActive: t.isActive })
    .from(dc)
    .innerJoin(t, eq(t.vehicleId, dc.vehicleId))
    .where(and(eq(dc.employeeId, employeeId), eq(dc.workDate, date)));
  return row ?? null;
}

/**
 * People who can join a day crew: active staff whose designation is a crew role. `busyOn` = the vehicle they
 * already work on that day (a day crew); `regularOn` = their regular vehicle (they can still be moved for the day).
 */
export async function dayCandidates(date: string) {
  const db = await getDb();
  const rows = await db
    .select({
      id: e.id, fullName: e.fullName, code: e.code, designation: e.designation,
      busyOn: sql<string | null>`(select x.registration_no from vehicle_day_crew d join vehicles x on x.id = d.vehicle_id where d.employee_id = employees.id and d.work_date = ${date}::date limit 1)`,
      regularOn: sql<string | null>`(select x.registration_no from team_members m join teams tt on tt.id = m.team_id join vehicles x on x.id = tt.vehicle_id where m.employee_id = employees.id limit 1)`,
    })
    .from(e)
    .where(eq(e.status, "active"))
    .orderBy(asc(e.fullName));
  return rows.flatMap((r) => {
    const role = crewRoleOf(r.designation);
    return role ? [{ id: r.id, fullName: r.fullName, code: r.code, role, busyOn: r.busyOn, regularOn: r.regularOn }] : [];
  });
}

/**
 * The route days a person works in the next `days` days: days they are in a vehicle's day crew,
 * plus their regular vehicle's route days where that vehicle has no day crew and they are not elsewhere.
 */
export async function mySheets(employeeId: string, from: string, days = 14) {
  const db = await getDb();
  const res = await db.execute<{ date: string; route_id: string; code: string; name: string; plate: string; custom: boolean }>(sql`
    with window_days as (select ${from}::date as a, ${from}::date + ${days}::int as b)
    select to_char(rv.visit_date, 'YYYY-MM-DD') as date, r.id as route_id, r.code, r.name, v.registration_no as plate, true as custom
      from vehicle_day_crew dc
      join route_visits rv on rv.vehicle_id = dc.vehicle_id and rv.visit_date = dc.work_date
      join routes r on r.id = rv.route_id join vehicles v on v.id = rv.vehicle_id, window_days w
     where dc.role <> 'sales_rep' and dc.employee_id = ${employeeId} and dc.work_date between w.a and w.b
    union all
    select to_char(rv.visit_date, 'YYYY-MM-DD'), r.id, r.code, r.name, v.registration_no, false
      from team_members m join teams t on t.id = m.team_id
      join route_visits rv on rv.vehicle_id = t.vehicle_id
      join routes r on r.id = rv.route_id join vehicles v on v.id = rv.vehicle_id, window_days w
     where m.role <> 'sales_rep' and m.employee_id = ${employeeId} and rv.visit_date between w.a and w.b
       and not exists (select 1 from vehicle_day_crew x where x.vehicle_id = t.vehicle_id and x.work_date = rv.visit_date)
       and not exists (select 1 from vehicle_day_crew y where y.employee_id = ${employeeId} and y.work_date = rv.visit_date)
    order by 1, 3`);
  return res.rows.map((x) => ({ date: x.date, routeId: x.route_id, code: x.code, name: x.name, plate: x.plate, custom: x.custom }));
}
