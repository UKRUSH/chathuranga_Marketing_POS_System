"use server";

import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { audit } from "@/lib/audit";
import { authorizeAction } from "@/lib/auth/dal";
import { addDayCrew, removeDayCrew, resetDayCrew } from "@/lib/day-crew";
import { getDb, type Transaction } from "@/lib/db";
import type { TeamMemberRole } from "@/lib/db/schema";
import { todayIso } from "@/lib/format";
import { StockError } from "@/lib/inventory";
import type { FormState } from "@/lib/validation";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLES = ["leader", "sales_rep", "driver", "helper"];

async function change(vehicleId: string, date: string, run: (tx: Transaction, by: string) => Promise<string>): Promise<FormState> {
  const auth = await authorizeAction("delivery.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  if (!UUID_RE.test(vehicleId) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { status: "error", message: "Choose a vehicle and a day." };
  if (date < todayIso()) return { status: "error", message: "Past days can't be changed." };
  const db = await getDb();
  try {
    const message = await db.transaction(async (tx) => {
      const summary = await run(tx, auth.user.fullName);
      await audit({ actor: { id: auth.user.id, fullName: auth.user.fullName, role: auth.user.role }, action: "team.day_crew", entityType: "vehicle", entityId: vehicleId, summary, metadata: { date } }, tx);
      return summary;
    });
    invalidate("fleet", "deliveries");
    revalidatePath("/routes", "layout");
    revalidatePath("/vehicles", "layout");
    revalidatePath("/deliveries", "layout");
    return { status: "success", message: message + "." };
  } catch (error) {
    if (error instanceof StockError) return { status: "error", message: error.message };
    const code = (error as { code?: string; cause?: { code?: string } })?.code ?? (error as { cause?: { code?: string } })?.cause?.code;
    if (code === "23505") return { status: "error", message: "Someone else just changed this crew. Reload and try again." };
    throw error;
  }
}

export async function addDayCrewMember(vehicleId: string, date: string, employeeId: string, role: string) {
  if (!UUID_RE.test(employeeId) || !ROLES.includes(role)) return { status: "error", message: "Choose a person." } as FormState;
  return change(vehicleId, date, (tx, by) => addDayCrew(tx, vehicleId, date, employeeId, role as TeamMemberRole, by));
}

export async function removeDayCrewMember(vehicleId: string, date: string, employeeId: string) {
  if (!UUID_RE.test(employeeId)) return { status: "error", message: "Choose a person." } as FormState;
  return change(vehicleId, date, (tx, by) => removeDayCrew(tx, vehicleId, date, employeeId, by));
}

export async function restoreRegularCrew(vehicleId: string, date: string) {
  return change(vehicleId, date, (tx) => resetDayCrew(tx, vehicleId, date));
}
