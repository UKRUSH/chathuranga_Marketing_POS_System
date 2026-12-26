import "server-only";
import { eq, sql } from "drizzle-orm";
import { schema, type Database, type Transaction } from "@/lib/db";

/**
 * Crews: a vehicle's crew is its delivery team (teams.vehicle_id). The Teams page is gone, so every
 * vehicle has exactly one team, created with the vehicle and named after its number plate.
 * Everything that works per team (POS, stock requests, returns, logins' scope) keeps working.
 */
export async function ensureVehicleTeam(tx: Database | Transaction, vehicle: { id: string; registrationNo: string; isActive?: boolean }) {
  const [existing] = await tx.select().from(schema.teams).where(eq(schema.teams.vehicleId, vehicle.id)).for("update");
  if (existing) return existing;
  // Team names are unique (any case): fall back to "<plate> crew" if a team already has the plate.
  const [clash] = await tx.select({ id: schema.teams.id }).from(schema.teams).where(sql`lower(${schema.teams.name}) = lower(${vehicle.registrationNo})`);
  const [created] = await tx
    .insert(schema.teams)
    .values({ name: clash ? `${vehicle.registrationNo} crew` : vehicle.registrationNo, vehicleId: vehicle.id, isActive: vehicle.isActive ?? true })
    .returning();
  return created;
}
