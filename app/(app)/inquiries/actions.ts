"use server";

import { and, asc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { authorizeAction } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { customerSearch } from "@/lib/data/customers";
import { getDb } from "@/lib/db";
import { customers as c } from "@/lib/db/schema";
import { recordInquiry, setResolved } from "@/lib/inquiries";

async function manager() {
  const auth = await authorizeAction("customers.manage");
  return auth.ok && can(auth.user.role, "customers.view") ? auth.user : null;
}

export async function findRegistered(query: string) {
  if (!(await manager()) || typeof query !== "string" || query.trim().length < 2) return [];
  const db = await getDb();
  return db.select({ id:c.id, code:c.code, name:c.name, shop:c.businessName, phone:c.phone })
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
  revalidatePath("/inquiries");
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
  revalidatePath("/inquiries");
  return changed ? null : "Inquiry already changed. Check the latest status.";
}
