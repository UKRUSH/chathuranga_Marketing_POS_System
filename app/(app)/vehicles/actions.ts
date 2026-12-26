"use server";

import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { redirect } from "next/navigation";
import { audit, diff } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { vehicleHasStock } from "@/lib/data/vehicle-stock";
import { ensureVehicleTeam } from "@/lib/crew";
import { getDb, schema, type Transaction } from "@/lib/db";
import type { TeamMemberRole } from "@/lib/db/schema";
import { TEAM_ROLES, VEHICLE_STATUS } from "@/lib/delivery-labels";
import { formValues, validationError, vehicleSchema, type FormState, type VehicleInput } from "@/lib/validation";

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });

function refresh(id?: string) {
  invalidate("fleet");
  revalidatePath("/vehicles", "layout");
  revalidatePath("/deliveries", "layout");
  revalidatePath("/dashboard");
  if (id) revalidatePath(`/vehicles/${id}`);
}

function readVehicle(values: Record<string, string>) {
  return vehicleSchema.safeParse({
    registrationNo: values.registrationNo ?? "",
    type: values.type ?? "",
    makeModel: values.makeModel ?? "",
    capacityKg: values.capacityKg ?? "",
    insuranceExpiry: values.insuranceExpiry ?? "",
    licenceExpiry: values.licenceExpiry ?? "",
    notes: values.notes ?? "",
  });
}

async function registrationTaken(data: VehicleInput, selfId?: string) {
  const db = await getDb();
  const [row] = await db
    .select({ id: schema.vehicles.id })
    .from(schema.vehicles)
    .where(
      and(
        sql`regexp_replace(upper(${schema.vehicles.registrationNo}), '[^A-Z0-9]', '', 'g') = regexp_replace(upper(${data.registrationNo}), '[^A-Z0-9]', '', 'g')`,
        selfId ? ne(schema.vehicles.id, selfId) : undefined,
      ),
    );
  return !!row;
}

export async function createVehicle(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("delivery.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const values = formValues(formData);
  const parsed = readVehicle(values);
  if (!parsed.success) return validationError(parsed.error, values);
  if (await registrationTaken(parsed.data)) {
    return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: { registrationNo: ["This vehicle is already registered"] }, values };
  }
  const db = await getDb();
  const id = await db.transaction(async (tx) => {
    const [created] = await tx.insert(schema.vehicles).values(parsed.data).returning({ id: schema.vehicles.id });
    // Its crew (delivery team) comes with it; people are added on the vehicle page.
    await ensureVehicleTeam(tx, { id: created.id, registrationNo: parsed.data.registrationNo });
    await audit(
      {
        actor: actorOf(auth.user),
        action: "vehicle.create",
        entityType: "vehicle",
        entityId: created.id,
        summary: `Added vehicle ${parsed.data.registrationNo}`,
      },
      tx,
    );
    return created.id;
  });
  refresh();
  redirect(`/vehicles/${id}?created=1`);
}

export async function updateVehicle(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("delivery.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const values = formValues(formData);
  const parsed = readVehicle(values);
  if (!parsed.success) return validationError(parsed.error, values);
  if (await registrationTaken(parsed.data, id)) {
    return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: { registrationNo: ["Another vehicle has this number"] }, values };
  }
  const db = await getDb();
  const [before] = await db.select().from(schema.vehicles).where(eq(schema.vehicles.id, id));
  if (!before) return { status: "error", message: "This vehicle no longer exists." };
  const changes = diff(before, parsed.data);
  if (Object.keys(changes).length) {
    await db.transaction(async (tx) => {
      await tx.update(schema.vehicles).set({ ...parsed.data, updatedAt: new Date() }).where(eq(schema.vehicles.id, id));
      // A crew still named after the old plate follows the new one.
      if (before.registrationNo !== parsed.data.registrationNo) {
        await tx
          .update(schema.teams)
          .set({ name: parsed.data.registrationNo, updatedAt: new Date() })
          .where(and(eq(schema.teams.vehicleId, id), sql`lower(${schema.teams.name}) = lower(${before.registrationNo})`));
      }
      await audit(
        {
          actor: actorOf(auth.user),
          action: "vehicle.update",
          entityType: "vehicle",
          entityId: id,
          summary: `Updated vehicle ${parsed.data.registrationNo}: ${Object.keys(changes).join(", ")}`,
          metadata: { changes },
        },
        tx,
      );
    });
  }
  refresh(id);
  redirect(`/vehicles/${id}?updated=1`);
}

/** Office sets a vehicle available or in maintenance ("on trip" is set by starting a run). */
export async function setVehicleStatus(id: string, status: "available" | "maintenance"): Promise<FormState> {
  const auth = await authorizeAction("delivery.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  if (status !== "available" && status !== "maintenance") return { status: "error", message: "Choose a valid status." };
  const db = await getDb();
  const result = await db.transaction(async (tx): Promise<FormState> => {
    const [vehicle] = await tx.select().from(schema.vehicles).where(eq(schema.vehicles.id, id)).for("update");
    if (!vehicle) return { status: "error", message: "This vehicle no longer exists." };
    if (!vehicle.isActive) return { status: "error", message: "Reactivate the vehicle first." };
    if (vehicle.status === status) return { status: "success", message: "No change needed." };
    if (vehicle.status === "on_trip") {
      const [{ n }] = await tx
        .select({ n: sql<number>`count(*)`.mapWith(Number) })
        .from(schema.deliveries)
        .where(and(eq(schema.deliveries.vehicleId, id), eq(schema.deliveries.status, "out_for_delivery")));
      if (n > 0) return { status: "error", message: `${vehicle.registrationNo} still has ${n} deliver${n === 1 ? "y" : "ies"} out. The team must record them and end the trip first.` };
    }
    await tx.update(schema.vehicles).set({ status, updatedAt: new Date() }).where(eq(schema.vehicles.id, id));
    await audit(
      {
        actor: actorOf(auth.user),
        action: "vehicle.status",
        entityType: "vehicle",
        entityId: id,
        summary: `${vehicle.registrationNo}: ${VEHICLE_STATUS[vehicle.status].label} → ${VEHICLE_STATUS[status].label}`,
        metadata: { changes: { status: { from: vehicle.status, to: status } } },
      },
      tx,
    );
    return {
      status: "success",
      message: status === "maintenance" ? `${vehicle.registrationNo} is in maintenance — its team can't start a run.` : `${vehicle.registrationNo} is available.`,
    };
  });
  if (result.status === "success") refresh(id);
  return result;
}

/** Vehicles are never deleted: a sold or scrapped vehicle is deactivated, its history kept. */
export async function setVehicleActive(id: string, active: boolean): Promise<FormState> {
  const auth = await authorizeAction("delivery.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const db = await getDb();
  const [vehicle] = await db.select().from(schema.vehicles).where(eq(schema.vehicles.id, id));
  if (!vehicle) return { status: "error", message: "This vehicle no longer exists." };
  if (vehicle.isActive === active) return { status: "success", message: "No change needed." };
  if (!active) {
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)`.mapWith(Number) })
      .from(schema.deliveries)
      .where(and(eq(schema.deliveries.vehicleId, id), inArray(schema.deliveries.status, ["assigned", "out_for_delivery"])));
    if (n > 0) return { status: "error", message: `${vehicle.registrationNo} has ${n} open deliver${n === 1 ? "y" : "ies"}.` };
    if (await vehicleHasStock(id)) return { status: "error", message: `${vehicle.registrationNo} still has stock on board. Check its end-of-day return first.` };
  }
  await db.transaction(async (tx) => {
    await tx
      .update(schema.vehicles)
      .set({ isActive: active, ...(active ? {} : { status: "available" as const }), updatedAt: new Date() })
      .where(eq(schema.vehicles.id, id));
    // The crew goes with the vehicle: deactivating frees its people for other vehicles.
    const team = await ensureVehicleTeam(tx, { id, registrationNo: vehicle.registrationNo, isActive: active });
    if (!active) await tx.delete(schema.teamMembers).where(eq(schema.teamMembers.teamId, team.id));
    await tx.update(schema.teams).set({ isActive: active, updatedAt: new Date() }).where(eq(schema.teams.id, team.id));
    await audit(
      {
        actor: actorOf(auth.user),
        action: "vehicle.active",
        entityType: "vehicle",
        entityId: id,
        summary: `${active ? "Reactivated" : "Deactivated"} vehicle ${vehicle.registrationNo}`,
        metadata: { changes: { isActive: { from: !active, to: active } } },
      },
      tx,
    );
  });
  refresh(id);
  return { status: "success", message: active ? `${vehicle.registrationNo} is active again. Add its crew below.` : `${vehicle.registrationNo} deactivated. Its crew is free for other vehicles; its history is kept.` };
}

/* ---------------- Crew (the vehicle's delivery team) ---------------- */

const ROLES = ["leader", "sales_rep", "driver", "helper"] as const;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isRole = (r: string): r is TeamMemberRole => (ROLES as readonly string[]).includes(r);

class CrewError extends Error {}

async function crewChange(vehicleId: string, change: (tx: Transaction, team: typeof schema.teams.$inferSelect, plate: string) => Promise<string>): Promise<FormState> {
  const auth = await authorizeAction("delivery.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  if (!UUID_RE.test(vehicleId)) return { status: "error", message: "This vehicle no longer exists." };
  const db = await getDb();
  try {
    const message = await db.transaction(async (tx) => {
      const [vehicle] = await tx.select().from(schema.vehicles).where(eq(schema.vehicles.id, vehicleId));
      if (!vehicle) throw new CrewError("This vehicle no longer exists.");
      if (!vehicle.isActive) throw new CrewError(`${vehicle.registrationNo} is deactivated. Reactivate it to give it a crew.`);
      const team = await ensureVehicleTeam(tx, vehicle);
      const summary = await change(tx, team, vehicle.registrationNo);
      await audit({ actor: actorOf(auth.user), action: "team.update", entityType: "team", entityId: team.id, summary: `${vehicle.registrationNo} crew: ${summary}`, metadata: { vehicleId } }, tx);
      return summary;
    });
    refresh(vehicleId);
    invalidate("deliveries", "money", "stock");
    return { status: "success", message: message.charAt(0).toUpperCase() + message.slice(1) + "." };
  } catch (error) {
    if (error instanceof CrewError) return { status: "error", message: error.message };
    const code = (error as { code?: string; cause?: { code?: string } })?.code ?? (error as { cause?: { code?: string } })?.cause?.code;
    if (code === "23505") return { status: "error", message: "Someone else just changed this crew. Reload and try again." };
    throw error;
  }
}

/** Only one leader per crew: making someone leader turns the current one into a sales rep. */
async function demoteLeader(tx: Transaction, teamId: string, exceptMemberId?: string) {
  await tx
    .update(schema.teamMembers)
    .set({ role: "sales_rep" })
    .where(and(eq(schema.teamMembers.teamId, teamId), eq(schema.teamMembers.role, "leader"), exceptMemberId ? ne(schema.teamMembers.id, exceptMemberId) : undefined));
}

export async function addCrewMember(vehicleId: string, employeeId: string, role: string): Promise<FormState> {
  if (!UUID_RE.test(employeeId)) return { status: "error", message: "Choose a person." };
  if (!isRole(role)) return { status: "error", message: "Choose their role." };
  return crewChange(vehicleId, async (tx, team) => {
    const [person] = await tx
      .select({ fullName: schema.employees.fullName, status: schema.employees.status, inTeam: schema.teamMembers.teamId, teamName: schema.teams.name, plate: schema.vehicles.registrationNo })
      .from(schema.employees)
      .leftJoin(schema.teamMembers, eq(schema.teamMembers.employeeId, schema.employees.id))
      .leftJoin(schema.teams, eq(schema.teams.id, schema.teamMembers.teamId))
      .leftJoin(schema.vehicles, eq(schema.vehicles.id, schema.teams.vehicleId))
      .where(eq(schema.employees.id, employeeId));
    if (!person) throw new CrewError("This person could not be found.");
    if (person.inTeam === team.id) throw new CrewError(`${person.fullName} is already in this crew.`);
    if (person.inTeam) throw new CrewError(`${person.fullName} is in ${person.plate ?? person.teamName}'s crew. Remove them there first.`);
    if (person.status !== "active") throw new CrewError(`${person.fullName} is not an active employee.`);
    if (role === "leader") await demoteLeader(tx, team.id);
    await tx.insert(schema.teamMembers).values({ teamId: team.id, employeeId, role });
    return `added ${person.fullName} as ${TEAM_ROLES[role].toLowerCase()}`;
  });
}

export async function setCrewRole(vehicleId: string, memberId: string, role: string): Promise<FormState> {
  if (!UUID_RE.test(memberId) || !isRole(role)) return { status: "error", message: "Choose their role." };
  return crewChange(vehicleId, async (tx, team) => {
    const [m] = await tx
      .select({ role: schema.teamMembers.role, fullName: schema.employees.fullName })
      .from(schema.teamMembers)
      .innerJoin(schema.employees, eq(schema.employees.id, schema.teamMembers.employeeId))
      .where(and(eq(schema.teamMembers.id, memberId), eq(schema.teamMembers.teamId, team.id)));
    if (!m) throw new CrewError("That person is no longer in this crew.");
    if (m.role === role) return `${m.fullName} is already ${TEAM_ROLES[role].toLowerCase()}`;
    if (role === "leader") await demoteLeader(tx, team.id, memberId);
    await tx.update(schema.teamMembers).set({ role }).where(eq(schema.teamMembers.id, memberId));
    return `${m.fullName} is now ${TEAM_ROLES[role].toLowerCase()}`;
  });
}

export async function removeCrewMember(vehicleId: string, memberId: string): Promise<FormState> {
  if (!UUID_RE.test(memberId)) return { status: "error", message: "That person is no longer in this crew." };
  return crewChange(vehicleId, async (tx, team) => {
    const [m] = await tx
      .delete(schema.teamMembers)
      .where(and(eq(schema.teamMembers.id, memberId), eq(schema.teamMembers.teamId, team.id)))
      .returning({ employeeId: schema.teamMembers.employeeId });
    if (!m) throw new CrewError("That person is no longer in this crew.");
    const [p] = await tx.select({ fullName: schema.employees.fullName }).from(schema.employees).where(eq(schema.employees.id, m.employeeId));
    return `removed ${p?.fullName ?? "a member"}`;
  });
}
