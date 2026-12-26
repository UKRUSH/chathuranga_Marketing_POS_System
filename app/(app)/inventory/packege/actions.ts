"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorizeAction } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { invalidate } from "@/lib/cache";
import { searchCustomersQuick } from "@/lib/data/customers";
import { getDb, schema } from "@/lib/db";
import { StockError } from "@/lib/inventory";
import { parseLines, readLines } from "@/lib/inventory-lines";
import { pickerProductsByIds } from "@/lib/data/inventory";
import { markPackagePending, revisePackage } from "@/lib/inventory-packages";

export async function findCustomers(query:string) {
  const auth = await authorizeAction("inventory.manage");
  if (!auth.ok || !can(auth.user.role,"inventory.view") || query.trim().length<2) return [];
  return (await searchCustomersQuick(query.trim().slice(0,80))).filter(c=>c.isActive)
    .map(({id,code,name,businessName})=>({id,label:[code,name,businessName].filter(Boolean).join(" · ")}));
}

const uuid = z.string().uuid();
export async function editProducts(ids:string[]) {
  const auth = await authorizeAction("inventory.manage");
  if (!auth.ok || !can(auth.user.role,"inventory.view") || !z.array(uuid).max(200).safeParse(ids).success) return [];
  return (await pickerProductsByIds(ids)).map(p=>({...p,costPrice:0}));
}

export async function saveDraft(form:FormData, existing?:{id:string;version:string}) {
  const auth = await authorizeAction("inventory.manage");
  if (!auth.ok || !can(auth.user.role,"inventory.view")) return {error:"Inventory management access required."};
  const name = String(form.get("name")??"").trim();
  const customer = uuid.safeParse(form.get("customer"));
  if (!customer.success || !name || name.length>100) return {error:"Enter a package name and select a customer."};
  const raw = readLines(form);
  if (!raw || raw.some(l=>!l || !uuid.safeParse(l.productId).success)) return {error:"Check the product list."};
  const parsed = await parseLines(raw,{mode:"in"});
  if (!parsed.ok) return {error:parsed.errors.join(" ")};
  const db = await getDb();
  const actor = auth.user;
  if (existing && !uuid.safeParse(existing.id).success) return {error:"Invalid package."};
  try {
  const result = await db.transaction(async tx=>{
    const c = schema.customers;
    const [active] = await tx.select({id:c.id}).from(c).where(and(eq(c.id,customer.data),eq(c.isActive,true))).for("share");
    if (!active) return {error:"Select an active customer."};
    const lines = parsed.lines.map(({productId,name,unit,quantity})=>({productId,name,unit,quantity}));
    if (existing) {
      const pkg = await revisePackage(tx,existing.id,existing.version,actor,{name,customerId:active.id,lines});
      await audit({actor,action:"package.edit",entityType:"package",entityId:pkg.id,
        summary:"Edited PKG-"+pkg.number,metadata:{before:pkg,after:{name,customerId:active.id,lines}}},tx);
      return {message:"PKG-"+pkg.number+" updated."};
    }
    const [pkg] = await tx.insert(schema.inventoryPackages).values({name,customerId:active.id,lines,createdBy:actor.id}).returning();
    await audit({actor,action:"package.create",entityType:"package",entityId:pkg.id,summary:"Created draft PKG-"+pkg.number},tx);
    return {message:"PKG-"+pkg.number+" saved as a draft. Stock has not changed."};
  });
  if (existing) invalidate("stock","catalog");
  revalidatePath("/inventory","layout");
  return result;
  } catch(error) {
    if (error instanceof StockError) return {error:error.message};
    throw error;
  }
}

export async function deletePackage(id:string,version:string) {
  const auth = await authorizeAction("inventory.manage");
  if (!auth.ok || !can(auth.user.role,"inventory.view") || !uuid.safeParse(id).success) return {error:"Cannot delete this package."};
  const db = await getDb();
  try {
    const pkg = await db.transaction(async tx=>{
      const removed = await revisePackage(tx,id,version,auth.user,null);
      await audit({actor:auth.user,action:"package.delete",entityType:"package",entityId:id,
        summary:"Deleted PKG-"+removed.number,metadata:{before:removed}},tx);
      return removed;
    });
    if (pkg.pendingAt) invalidate("stock","catalog");
    revalidatePath("/inventory","layout");
    return {message:"PKG-"+pkg.number+" deleted."+(pkg.pendingAt?" Stock restored.":"")};
  } catch(error) {
    if (error instanceof StockError) return {error:error.message};
    throw error;
  }
}

export async function makePending(id:string,version:string) {
  const auth = await authorizeAction("inventory.manage");
  if (!auth.ok || !can(auth.user.role,"inventory.view") || !uuid.safeParse(id).success) return {error:"Cannot update this package."};
  const db = await getDb();
  try {
    const number = await db.transaction(async tx=>{
      const pkg = await markPackagePending(tx,id,auth.user,version);
      await audit({actor:auth.user,action:"package.pending",entityType:"package",entityId:id,
        summary:"Marked PKG-"+pkg.number+" pending and deducted warehouse stock"},tx);
      return pkg.number;
    });
    invalidate("stock","catalog");
    revalidatePath("/inventory","layout");
    return {message:"PKG-"+number+" is pending. Stock deducted."};
  } catch (error) {
    if (error instanceof StockError) return {error:error.message};
    throw error;
  }
}
