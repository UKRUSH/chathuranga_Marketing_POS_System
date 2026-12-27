"use server";

import { and, asc, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { authorizeAction } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { customerSearch } from "@/lib/data/customers";
import { getDb } from "@/lib/db";
import { customers as c } from "@/lib/db/schema";
import { customerServiceContext, recordInquiry, recordServiceInquiry, repairStep, setResolved } from "@/lib/inquiries";
import { invalidate } from "@/lib/cache";
import { getMyTeam } from "@/lib/data/delivery";
import { StockError } from "@/lib/inventory";
import { todayIso } from "@/lib/format";
import { schema } from "@/lib/db";

async function manager() {
  const auth = await authorizeAction("customers.manage");
  return auth.ok && can(auth.user.role, "customers.view") ? auth.user : null;
}

export async function findRegistered(query: string) {
  if (!(await manager()) || typeof query !== "string" || query.trim().length < 2) return [];
  const db = await getDb();
  return db.select({ id:c.id, code:c.code, name:c.name, shop:c.businessName, phone:c.phone, routeId:c.routeId })
    .from(c).where(and(eq(c.isActive,true),customerSearch(query.trim().slice(0,80))))
    .orderBy(asc(c.name)).limit(10);
}

export async function saveInquiry(form: FormData) {
  const actor = await manager();
  if (!actor) return "Customer management access required.";
  const db = await getDb();
  const saved = await db.transaction(async tx => {
    const row = await recordInquiry(tx, Object.fromEntries(form), actor.id);
    if (!row) return false;
    await audit({actor,action:"inquiry.create",entityType:"inquiry",entityId:row.id,
      summary:"Recorded customer inquiry",metadata:{customerId:row.customerId}},tx);
    return true;
  });
  if (!saved) return "Choose an active registered customer and complete the subject and details.";
  revalidatePath("/inquiries", "layout");
  return null;
}

export async function changeStatus(id: string, resolved: boolean) {
  const actor = await manager();
  if (!actor) return "Customer management access required.";
  const db = await getDb();
  const changed = await db.transaction(async tx => {
    if (!await setResolved(tx,id,resolved)) return false;
    await audit({actor,action:resolved?"inquiry.resolve":"inquiry.reopen",entityType:"inquiry",entityId:id,
      summary:resolved?"Resolved inquiry":"Reopened inquiry"},tx);
    return true;
  });
  revalidatePath("/inquiries", "layout");
  return changed ? null : "Inquiry already changed. Check the latest status.";
}

/* ---------------- Damaged products: replace or repair ---------------- */

function refreshService() {
  invalidate("orders", "deliveries", "stock", "notifications");
  revalidatePath("/inquiries", "layout");
  revalidatePath("/deliveries", "layout");
  revalidatePath("/orders", "layout");
  revalidatePath("/inventory", "layout");
}

export async function loadServiceContext(customerId: string) {
  if (!(await manager())) return null;
  return customerServiceContext(customerId);
}

export type ServiceInput = { customerId: string; orderId: string; action: "replace" | "repair"; details: string; lines: { orderItemId: string; quantity: number }[] };

export async function saveServiceInquiry(input: ServiceInput): Promise<{ error: string } | { note: string }> {
  const auth = await authorizeAction("customers.manage");
  if (!auth.ok) return { error: auth.error };
  const db = await getDb();
  try {
    const note = await db.transaction(async (tx) => {
      const { row, note } = await recordServiceInquiry(tx, input, auth.user);
      await audit({ actor: auth.user, action: "inquiry.create", entityType: "inquiry", entityId: row.id, summary: row.subject, metadata: { customerId: row.customerId, orderId: row.orderId, action: row.action, replacementOrderId: row.replacementOrderId } }, tx);
      return note;
    });
    refreshService();
    return { note };
  } catch (error) {
    if (error instanceof StockError) return { error: error.message };
    throw error;
  }
}

/**
 * One step of a repair. Collected / returned: the office, or the crew whose vehicle visits the customer's
 * route today. Repaired: the office.
 */
export async function serviceStep(id: string, step: "collected" | "repaired" | "returned" | "warehouse") {
  const auth = await authorizeAction();
  if (!auth.ok) return auth.error;
  const user = auth.user;
  if (!["collected", "repaired", "returned", "warehouse"].includes(step)) return "Choose a step.";
  const office = can(user.role, "customers.manage");
  if (step === "repaired" && !office) return "The office marks repairs as done.";
  const db = await getDb();
  if (!office && step === "warehouse") {
    // The crew that delivered the replacement brings the old product back.
    if (!can(user.role, "delivery.update")) return "You don't have permission to do this.";
    const mine = await getMyTeam(user);
    const [trip] = mine ? await db.select({ id: schema.deliveries.id }).from(schema.deliveries)
      .innerJoin(schema.inquiries, eq(schema.inquiries.replacementOrderId, schema.deliveries.orderId))
      .where(and(eq(schema.inquiries.id, id), eq(schema.deliveries.teamId, mine.teamId), inArray(schema.deliveries.status, ["delivered", "partially_delivered"]))) : [];
    if (!trip) return "Only the office or the crew that delivered the replacement can record this.";
  } else if (!office) {
    if (!can(user.role, "delivery.update")) return "You don't have permission to do this.";
    const mine = await getMyTeam(user);
    const [row] = await db.select({ routeId: schema.inquiries.routeId }).from(schema.inquiries).where(eq(schema.inquiries.id, id));
    const [team] = mine ? await db.select({ vehicleId: schema.teams.vehicleId }).from(schema.teams).where(eq(schema.teams.id, mine.teamId)) : [];
    const [visit] = row?.routeId && team?.vehicleId
      ? await db.select({ routeId: schema.routeVisits.routeId }).from(schema.routeVisits)
          .where(and(eq(schema.routeVisits.routeId, row.routeId), eq(schema.routeVisits.vehicleId, team.vehicleId), eq(schema.routeVisits.visitDate, todayIso())))
      : [];
    if (!visit) return "Only the crew visiting this customer's route today can record this.";
  }
  try {
    await db.transaction(async (tx) => {
      const row = await repairStep(tx, id, step, user);
      await audit({ actor: user, action: "inquiry." + step, entityType: "inquiry", entityId: id, summary: `${step === "warehouse" ? "Old product returned to warehouse" : "Repair " + step}: ${row.subject}`, metadata: { customerId: row.customerId } }, tx);
    });
  } catch (error) {
    if (error instanceof StockError) return error.message;
    throw error;
  }
  refreshService();
  return null;
}
