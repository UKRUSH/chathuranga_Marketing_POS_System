"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth/dal";
import { invalidate } from "@/lib/cache";
import { getDb } from "@/lib/db";
import { outletAssignments, users, sessions } from "@/lib/db/schema";
import { StockError } from "@/lib/inventory";
import { recordOutlet } from "@/lib/outlets";

export async function saveOutlet(input: unknown) {
  const user = await requireUser({outlet:true});
  const db = await getDb();
  try {
    const result = await db.transaction(async tx => {
      const saved = await recordOutlet(tx,user,input);
      await audit({actor:user,action:"outlet."+saved.kind,entityType:"outlet",entityId:saved.outletId,
        summary:"Outlet " + saved.kind, metadata:saved},tx);
      return saved;
    });
    if (result.kind === "dispatch") invalidate("stock","catalog");
    revalidatePath("/outlat");
    return {ok:true as const,...result};
  } catch (error) {
    if (error instanceof StockError) return {ok:false as const,error:error.message};
    throw error;
  }
}

export async function assignOutlet(employeeId: string, form: FormData) {
  const actor = await requireUser();
  if (actor.role !== "admin") throw new Error("Admin access required.");
  const outletId = String(form.get("outlet") ?? "");
  const db = await getDb();
  await db.transaction(async tx=>{
    const [account] = await tx.select().from(users).where(eq(users.employeeId,employeeId)).for("update");
    if (!account || (outletId && account.role === "admin")) throw new Error("Choose a non-admin login.");
    if (outletId) {
      await tx.insert(outletAssignments).values({employeeId,outletId})
        .onConflictDoUpdate({target:outletAssignments.employeeId,set:{outletId}});
    } else {
      await tx.delete(outletAssignments).where(eq(outletAssignments.employeeId,employeeId));
    }
    await tx.delete(sessions).where(eq(sessions.userId,account.id));
    await audit({actor,action:"outlet.assign",entityType:"employee",entityId:employeeId,
      summary:outletId?"Assigned outlet access":"Restored normal role access",metadata:{outletId}},tx);
  });
  revalidatePath("/employees/"+employeeId);
  revalidatePath("/outlat");
}
