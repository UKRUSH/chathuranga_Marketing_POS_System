"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { audit } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getMyTeam, isTeamScoped } from "@/lib/data/delivery";
import { getDb, schema } from "@/lib/db";
import { StockError } from "@/lib/inventory";
import { listSamples, markSampleDelivered, undoSampleDelivered } from "@/lib/samples";
import type { FormState } from "@/lib/validation";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The office, or the crew whose vehicle carries the sample (issued on its route day). */
async function mayDeliver(user: CurrentUser, id: string) {
  if (can(user.role, "samples.manage")) return true;
  if (!isTeamScoped(user)) return false;
  const mine = await getMyTeam(user);
  const [team] = mine ? await (await getDb()).select({ vehicleId: schema.teams.vehicleId }).from(schema.teams).where(eq(schema.teams.id, mine.teamId)) : [];
  if (!team?.vehicleId) return false;
  return (await listSamples({ id, vehicleId: team.vehicleId })).length > 0;
}

function refresh(customerId: string) {
  invalidate("customers");
  revalidatePath("/orders/samples");
  revalidatePath("/samples");
  revalidatePath(`/customers/${customerId}`);
  revalidatePath("/routes", "layout");
}

export async function sampleDelivered(id: string, receiver: string): Promise<FormState> {
  const auth = await authorizeAction();
  if (!auth.ok) return { status: "error", message: auth.error };
  const name = String(receiver ?? "").trim();
  if (!UUID_RE.test(id)) return { status: "error", message: "This sample no longer exists." };
  if (name.length < 2 || name.length > 80) return { status: "error", message: "Enter the name of the person who received it." };
  if (!(await mayDeliver(auth.user, id))) return { status: "error", message: "Only the office or the crew carrying this sample can record it." };
  const db = await getDb();
  try {
    const row = await db.transaction(async (tx) => {
      const s = await markSampleDelivered(tx, id, name, auth.user);
      await audit({ actor: auth.user, action: "sample.delivered", entityType: "sample", entityId: id, summary: `SMP-${s.number} delivered to ${name}`, metadata: { customerId: s.customerId } }, tx);
      return s;
    });
    refresh(row.customerId);
    return { status: "success", message: `SMP-${row.number} marked delivered to ${name}.` };
  } catch (error) {
    if (error instanceof StockError) return { status: "error", message: error.message };
    throw error;
  }
}

export async function sampleNotDelivered(id: string): Promise<FormState> {
  const auth = await authorizeAction("samples.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  if (!UUID_RE.test(id)) return { status: "error", message: "This sample no longer exists." };
  const db = await getDb();
  try {
    const row = await db.transaction(async (tx) => {
      const s = await undoSampleDelivered(tx, id);
      await audit({ actor: auth.user, action: "sample.undelivered", entityType: "sample", entityId: id, summary: `SMP-${s.number}: delivery taken back`, metadata: { customerId: s.customerId } }, tx);
      return s;
    });
    refresh(row.customerId);
    return { status: "success", message: `SMP-${row.number} is not delivered any more.` };
  } catch (error) {
    if (error instanceof StockError) return { status: "error", message: error.message };
    throw error;
  }
}
