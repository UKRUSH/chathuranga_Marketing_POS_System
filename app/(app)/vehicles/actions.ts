"use server";

import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { redirect } from "next/navigation";
import { audit, diff } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { vehicleHasStock } from "@/lib/data/vehicle-stock";
import { getDb, schema } from "@/lib/db";
import { VEHICLE_STATUS } from "@/lib/delivery-labels";
import { formValues, validationError, vehicleSchema, type FormState, type VehicleInput } from "@/lib/validation";

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });

function refresh(id?: string) {
  invalidate("fleet");
  revalidatePath("/vehicles", "layout");
  revalidatePath("/teams", "layout");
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
    const [team] = await db.select({ name: schema.teams.name }).from(schema.teams).where(eq(schema.teams.vehicleId, id));
    if (team) return { status: "error", message: `${vehicle.registrationNo} is ${team.name}'s vehicle. Give the team another vehicle (or none) first.` };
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
  return { status: "success", message: active ? `${vehicle.registrationNo} is active again.` : `${vehicle.registrationNo} deactivated. Its history is kept.` };
}
